/**
 * PF-118 — the QA stage under attack.
 *
 * Every other stage has a suite of its own; `qa.stage.ts` had none. It was reached only through
 * `prompt-injection.test.ts` (which calls `renderPrompt` and never runs the stage) and through
 * `backlog.eval.ts` (which needs a model key, so CI never runs it). That left the stage's own
 * guard untested — and it is the one guard whose absence is silent: `persist` filters the model's
 * criteria by story code, so a criterion addressed to a story that was never in the input is
 * quietly dropped. Without `qaRules[0]` the run still succeeds, the user is told their criteria
 * were saved, and some of them are simply gone. The rule is what turns that into a failed run.
 */
import { beforeEach, describe, expect, it } from "vitest";

import type { LLMClient } from "@/src/ai/llm-client";
import { setLLMClient } from "@/src/ai/llm-client";
import { runStage } from "@/src/ai/orchestrator/run-stage";
import { qaStage, type ChildStageOptions } from "@/src/ai/stages/qa.stage";
import { storyStage } from "@/src/ai/stages/story.stage";
import { taskStage } from "@/src/ai/stages/task.stage";
import { transact } from "@/src/db/store";
import { createProject } from "@/src/modules/projects/service";
import { approvePrd, generatePrd, getPrdState } from "@/src/modules/prd/service";
import {
  confirmRequirements,
  getDiscoveryState,
  runDiscovery,
} from "@/src/modules/requirements/discovery-service";
import { resolveQuestion } from "@/src/modules/requirements/service";
import { addSource } from "@/src/modules/sources/service";
import { approveStory } from "@/src/modules/stories/review";
import { loadBacklog } from "@/src/modules/stories/state";
import type { WorkspaceContext } from "@/src/modules/workspaces/schema";
import { makeContext, resetDb, validProject } from "@/tests/helpers/context";
import { BRIEF } from "@/tests/helpers/discovery";

let ctx: WorkspaceContext;
let projectId: string;

const sc = () => ({ ctx, projectId });
const criteria = () => transact((state) => state.criteria);

/** A model that answers with the same payload every attempt, so the retry fails the same way. */
function fixedLLM(data: unknown): LLMClient {
  return {
    provider: "fake",
    model: "fake-1",
    async generateStructured() {
      return {
        data,
        usage: { tokensIn: 10, tokensOut: 5 },
        costUsd: 0.001,
        latencyMs: 3,
        provider: "fake",
        model: "fake-1",
      };
    },
  };
}

const runQa = (data: unknown, options: ChildStageOptions = {}) =>
  runStage(qaStage(options), sc(), { llm: fixedLLM(data) });

/** Two criteria per story, one of them negative: the minimum the business rules accept. */
const criteriaFor = (codes: string[]) => ({
  criteria: codes.flatMap((storyCode) => [
    {
      storyCode,
      kind: "positive",
      given: "a signed-in analyst",
      when: "they search by payment reference",
      then: "the matching payment is shown",
      evidence: "EXPLICIT",
    },
    {
      storyCode,
      kind: "negative",
      given: "a signed-in analyst",
      when: "they search a reference that does not exist",
      then: "an empty result and a hint are shown",
      evidence: "INFERRED",
    },
  ]),
});

const drafts = async () => {
  const b = await loadBacklog(ctx, projectId);
  return b.current.filter((s) => s.status === "DRAFT");
};

beforeEach(async () => {
  resetDb();
  setLLMClient(undefined); // demo engine for everything up to the QA stage
  ctx = await makeContext("owner");
  projectId = (await createProject(ctx, validProject)).id;
  await addSource(ctx, projectId, { name: "Kickoff notes", text: BRIEF });
  await runDiscovery(ctx, projectId, null);
  for (const q of (await getDiscoveryState(ctx, projectId)).questions)
    await resolveQuestion(ctx, q.id, { state: "skipped" });
  await confirmRequirements(ctx, projectId);
  await generatePrd(ctx, projectId, null);
  await approvePrd(ctx, (await getPrdState(ctx, projectId)).versions[0]!.id);
  const story = await runStage(storyStage(), sc());
  expect(story.status).toBe("succeeded"); // draft stories, no criteria yet
});

describe("PF-118: the QA stage", () => {
  it("control — criteria for the selected stories are saved as drafts linked to the run", async () => {
    const codes = (await drafts()).map((s) => s.code);
    expect(codes.length).toBeGreaterThan(1);

    const run = await runQa(criteriaFor(codes));
    expect(run.status).toBe("succeeded");

    const saved = await criteria();
    expect(saved).toHaveLength(codes.length * 2);
    expect(new Set(saved.map((c) => c.status))).toEqual(new Set(["DRAFT"]));
    expect(new Set(saved.map((c) => c.origin))).toEqual(new Set(["ai"]));
    expect(new Set(saved.map((c) => c.agentRunId))).toEqual(new Set([run.id]));
  });

  it("ATTACK — a criterion addressed to a story that was never in the input fails the run", async () => {
    const codes = (await drafts()).map((s) => s.code);
    const output = criteriaFor(codes);
    output.criteria.push({ ...output.criteria[0]!, storyCode: "US-999" });

    const run = await runQa(output);
    expect(run.status).toBe("failed");
    expect(run.error).toMatch(/Criterion for unknown story US-999/);
    expect(await criteria()).toHaveLength(0); // the good criteria are not written either
  });

  it("ATTACK — a story left with a single criterion fails the run", async () => {
    const codes = (await drafts()).map((s) => s.code);
    const output = criteriaFor(codes);
    const first = output.criteria.filter((c) => c.storyCode === codes[0]);
    output.criteria = output.criteria.filter((c) => c.storyCode !== codes[0]).concat(first[0]!);

    const run = await runQa(output);
    expect(run.status).toBe("failed");
    expect(run.error).toMatch(/needs at least 2 acceptance criteria/);
    expect(await criteria()).toHaveLength(0);
  });

  it("ATTACK — criteria that only ever describe the happy path fail the run", async () => {
    const codes = (await drafts()).map((s) => s.code);
    const output = criteriaFor(codes);
    output.criteria = output.criteria.map((c) => ({ ...c, kind: "positive" }));

    const run = await runQa(output);
    expect(run.status).toBe("failed");
    expect(run.error).toMatch(/needs a negative or edge-case criterion/);
    expect(await criteria()).toHaveLength(0);
  });

  it("refuses with CONFLICT once every draft story already has criteria", async () => {
    const codes = (await drafts()).map((s) => s.code);
    expect((await runQa(criteriaFor(codes))).status).toBe("succeeded");

    await expect(runQa(criteriaFor(codes))).rejects.toThrow(/No draft stories need criteria/);
  });

  it("ATTACK — an approved story cannot be handed back to the stage, even by id", async () => {
    // Everything a story needs before Gate 3 will take it: criteria, then tasks.
    const codes = (await drafts()).map((s) => s.code);
    expect((await runQa(criteriaFor(codes))).status).toBe("succeeded");
    expect((await runStage(taskStage(), sc())).status).toBe("succeeded");

    const approved = await approveStory(ctx, (await drafts())[0]!.id);
    expect(approved.status).toBe("APPROVED");
    const before = (await criteria()).filter((c) => c.storyId === approved.id).length;

    // Naming it explicitly is the strongest form of the request, and it is still refused:
    // `selectStories` filters to drafts before it looks at `storyIds` (CLAUDE.md §7.6).
    await expect(runQa(criteriaFor([approved.code]), { storyIds: [approved.id] })).rejects.toThrow(
      /No draft stories need criteria/,
    );
    expect((await criteria()).filter((c) => c.storyId === approved.id)).toHaveLength(before);
  });

  it("storyIds narrows the run to the stories asked for", async () => {
    const picked = (await drafts())[0]!;
    const run = await runQa(criteriaFor([picked.code]), { storyIds: [picked.id] });

    expect(run.status).toBe("succeeded");
    const saved = await criteria();
    expect(saved).toHaveLength(2);
    expect(new Set(saved.map((c) => c.storyId))).toEqual(new Set([picked.id]));
  });
});
