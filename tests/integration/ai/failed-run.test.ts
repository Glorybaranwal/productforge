/**
 * PF-106 — CLAUDE.md §7.2 against a real stage: "every AI output is Zod-validated and passes
 * business-rule checks before it is written. On failure: retry once with the validation errors in
 * the prompt, then mark the agent_run failed."
 *
 * Three separate promises hide in that sentence — nothing is written, the retry is *told what was
 * wrong*, and the run is marked failed — and the business-rule half is the one that matters most
 * here. A requirement labelled EXPLICIT whose quote appears nowhere in the sources is perfectly
 * valid JSON; it is a lie about evidence, and evidence is the product's whole claim.
 */
import { beforeEach, describe, expect, it } from "vitest";

import type { LLMClient, StructuredRequest } from "@/src/ai/llm-client";
import { transact } from "@/src/db/store";
import { createProject } from "@/src/modules/projects/service";
import { getDiscoveryState, runDiscovery } from "@/src/modules/requirements/discovery-service";
import { addSource } from "@/src/modules/sources/service";
import type { WorkspaceContext } from "@/src/modules/workspaces/schema";
import { BRIEF } from "@/tests/helpers/discovery";
import { makeContext, resetDb, validProject } from "@/tests/helpers/context";

let ctx: WorkspaceContext;
let projectId: string;
let sourceId: string;

const requirementCount = () => transact((state) => state.requirements.length);
const questionCount = () => transact((state) => state.questions.length);

/** A model that answers with whatever it is handed, in order, and keeps every request. */
function fakeLLM(responses: unknown[]) {
  const requests: StructuredRequest<never>[] = [];
  const client: LLMClient = {
    provider: "fake",
    model: "fake-1",
    async generateStructured(request) {
      requests.push(request as StructuredRequest<never>);
      return {
        data: responses.shift(),
        usage: { tokensIn: 10, tokensOut: 5 },
        costUsd: 0.001,
        latencyMs: 3,
        provider: "fake",
        model: "fake-1",
      };
    },
  };
  return { client, requests };
}

/** Schema-valid output. `sourceQuote` decides whether the business rules accept it. */
const output = (quote: string | null) => ({
  summary: "Analysts cannot find payments.",
  requirements: [
    {
      text: "The dashboard must let an analyst search payments by reference",
      type: "functional",
      evidence: quote === null ? "INFERRED" : "EXPLICIT",
      sourceQuote: quote,
      sourceId: quote === null ? null : sourceId,
      rationale: null,
    },
  ],
  actors: ["analyst"],
  goals: ["Find a payment quickly"],
  constraints: [],
  questions: [{ question: "Which regions are in scope?", reason: "Scope is unstated" }],
  conflicts: [],
  ambiguities: [],
});

beforeEach(async () => {
  resetDb();
  ctx = await makeContext("owner");
  projectId = (await createProject(ctx, validProject)).id;
  sourceId = (await addSource(ctx, projectId, { name: "Kickoff notes", text: BRIEF })).id;
});

describe("PF-106: a run that fails writes nothing (CLAUDE.md §7.2)", () => {
  it("refuses output that is not even the right shape, twice, and saves none of it", async () => {
    const { client, requests } = fakeLLM([{ summary: "" }, { nope: true }]);
    const { run } = await runDiscovery(ctx, projectId, null, { llm: client });
    expect(run.status).toBe("failed");
    expect(run.attempts).toBe(2);
    expect(requests).toHaveLength(2);
    expect(await requirementCount()).toBe(0);
    expect(await questionCount()).toBe(0);
    expect((await getDiscoveryState(ctx, projectId)).requirements).toHaveLength(0);
  });

  it("ATTACK — a quote that appears in no source is valid JSON and a lie about evidence", async () => {
    const invented = "the board agreed to ship without review";
    const { client, requests } = fakeLLM([output(invented), output(invented)]);
    const { run } = await runDiscovery(ctx, projectId, null, { llm: client });
    expect(run.status).toBe("failed");
    expect(await requirementCount()).toBe(0);
    // The retry has to be told what was wrong — that is the whole point of spending it.
    expect(requests[1]?.feedback?.join(" ")).toMatch(/verbatim quote|sourceQuote/i);
  });

  it("control — the same output with a quote really in the source is saved", async () => {
    const real = BRIEF.slice(0, 40).trim();
    const { client } = fakeLLM([output(real)]);
    const { run } = await runDiscovery(ctx, projectId, null, { llm: client });
    expect(run.status).toBe("succeeded");
    expect(await requirementCount()).toBe(1);
  });

  it("writes once, not twice, when the retry is the one that lands", async () => {
    const real = BRIEF.slice(0, 40).trim();
    const { client } = fakeLLM([output("quote from nowhere at all"), output(real)]);
    const { run } = await runDiscovery(ctx, projectId, null, { llm: client });
    expect(run.status).toBe("succeeded");
    expect(run.attempts).toBe(2);
    expect(await requirementCount()).toBe(1);
  });

  it("leaves nothing poisoned: a fresh run after a failed one still works", async () => {
    const real = BRIEF.slice(0, 40).trim();
    await runDiscovery(ctx, projectId, null, { llm: fakeLLM([{}, {}]).client });
    expect(await requirementCount()).toBe(0);
    const { run } = await runDiscovery(ctx, projectId, null, {
      llm: fakeLLM([output(real)]).client,
    });
    expect(run.status).toBe("succeeded");
    expect(await requirementCount()).toBe(1);
  });
});
