/**
 * PF-121 — the three branches of the traceability matrix that nothing reached.
 *
 * `matrix.ts` is covered end-to-end by the API suite (the full chain, 80 → 100, a rejected story,
 * stale stories, the CSV) and for shape at size by `scale.test.ts`. What none of them reach is the
 * middle of the status ladder: a story that exists but is not finished, a story pointing at a
 * requirement that was never approved, and the matrix's choice to judge coverage per requirement
 * rather than per story — which is a deliberate reading worth pinning, because it is the one that
 * could be "tidied" into something else by accident.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { setLLMClient } from "@/src/ai/llm-client";
import { transact } from "@/src/db/store";
import { approvePrd, generatePrd, getPrdState } from "@/src/modules/prd/service";
import { createProject } from "@/src/modules/projects/service";
import {
  confirmRequirements,
  getDiscoveryState,
  runDiscovery,
} from "@/src/modules/requirements/discovery-service";
import { resolveQuestion } from "@/src/modules/requirements/service";
import { addSource } from "@/src/modules/sources/service";
import { generateBacklog } from "@/src/modules/stories/service";
import { getTraceability } from "@/src/modules/traceability/service";
import type { WorkspaceContext } from "@/src/modules/workspaces/schema";
import { makeContext, resetDb, validProject } from "@/tests/helpers/context";
import { BRIEF } from "@/tests/helpers/discovery";

let ctx: WorkspaceContext;
let projectId: string;

const trace = () => getTraceability(ctx, projectId);
/** A requirement carried by exactly one draft story: the clean case to break. */
const soleStory = async () => {
  const t = await trace();
  const r = t.requirements.find((x) => x.status === "in_review" && x.stories.length === 1)!;
  return { code: r.code, story: r.stories[0]! };
};

beforeEach(async () => {
  resetDb();
  setLLMClient(undefined); // demo engine: deterministic, no network
  ctx = await makeContext("owner");
  projectId = (await createProject(ctx, validProject)).id;
  await addSource(ctx, projectId, { name: "Kickoff notes", text: BRIEF });
  await runDiscovery(ctx, projectId, null);
  for (const q of (await getDiscoveryState(ctx, projectId)).questions)
    await resolveQuestion(ctx, q.id, { state: "skipped" });
  await confirmRequirements(ctx, projectId);
  await generatePrd(ctx, projectId, null);
  await approvePrd(ctx, (await getPrdState(ctx, projectId)).versions[0]!.id);
  await generateBacklog(ctx, projectId, null); // stories, criteria and tasks, all DRAFT
});

describe("PF-121: the traceability matrix's middle ground", () => {
  it("a requirement whose only story lost its criteria reads incomplete, not in review", async () => {
    const { code, story } = await soleStory();
    const before = await trace();
    await transact((state) => {
      state.criteria = state.criteria.filter((c) => c.storyId !== story.id);
    });

    const t = await trace();
    const r = t.requirements.find((x) => x.code === code)!;
    expect(r.status).toBe("incomplete");
    expect(r.steps).toMatchObject({ story: true, criteria: false, tasks: true });
    expect(r.score).toBe(0.6); // three of five: in the PRD, has a story, has tasks
    expect(t.coverage.testable).toBe(before.coverage.testable - 1);
    expect(t.score).toBeLessThan(before.score!);

    const gap = t.gaps.find((g) => g.codes.includes(story.code) && g.kind === "no_criteria")!;
    expect(gap.severity).toBe("warning");
    expect(gap.message).toContain("needs testable criteria");
  });

  it("a story pointing at a requirement that was never approved is a blocker", async () => {
    const { story } = await soleStory();
    await transact((state) => {
      const s = state.stories.find((x) => x.id === story.id)!;
      s.requirementCodes = [...s.requirementCodes, "FR-999"];
    });

    const t = await trace();
    expect(t.stories.find((s) => s.code === story.code)!.unknownCodes).toEqual(["FR-999"]);
    const gap = t.gaps.find((g) => g.kind === "orphan_story")!;
    expect(gap.severity).toBe("blocker");
    expect(gap.codes).toEqual(expect.arrayContaining([story.code, "FR-999"]));
    expect(gap.message).toContain("FR-999");
  });

  it("a story awaiting review is still unfinished work, whatever status it is parked in", async () => {
    // PF-122: `ARTIFACT_STATUS` allows REVIEW and NEEDS_REVIEW as well as DRAFT. Nothing writes
    // either today, so this is the day-one test for the day something does: the gaps have to follow
    // "not approved and not rejected", because a story parked in review with no criteria is exactly
    // the work a reader needs the matrix to name.
    const { code, story } = await soleStory();
    await transact((state) => {
      const s = state.stories.find((x) => x.id === story.id)!;
      s.status = "REVIEW";
      state.criteria = state.criteria.filter((c) => c.storyId !== story.id);
    });

    const t = await trace();
    // Not rejected, so it still carries its requirement.
    const r = t.requirements.find((x) => x.code === code)!;
    expect(r.steps).toMatchObject({ story: true, criteria: false });
    expect(r.stories.map((x) => x.code)).toContain(story.code);

    const mine = t.gaps.filter((g) => g.codes.includes(story.code));
    expect(mine.map((g) => g.kind)).toEqual(
      expect.arrayContaining(["no_criteria", "not_approved"]),
    );
    expect(mine.find((g) => g.kind === "not_approved")!.message).toContain("not approved yet");
  });

  it("counts coverage per requirement, and still names every unfinished story", async () => {
    // Deliberate reading: a step is met if ANY live story carrying the requirement meets it, so a
    // requirement can read testable and estimated while no single story is both. What keeps that
    // honest is that each unfinished story is listed as its own gap — assert both halves, because
    // the second is what a reader relies on.
    const { code, story } = await soleStory();
    await transact((state) => {
      const original = state.stories.find((x) => x.id === story.id)!;
      const cloneId = `${original.id}-clone`;
      // B carries the same requirement with tasks but no criteria; A keeps criteria, loses tasks.
      state.stories.push({ ...original, id: cloneId, code: "US-900" });
      for (const t of state.tasks.filter((t) => t.storyId === original.id))
        state.tasks.push({ ...t, id: `${t.id}-clone`, storyId: cloneId });
      state.tasks = state.tasks.filter((t) => t.storyId !== original.id);
    });

    const t = await trace();
    const r = t.requirements.find((x) => x.code === code)!;
    const a = r.stories.find((s) => s.code === story.code)!;
    const b = r.stories.find((s) => s.code === "US-900")!;
    expect(a.tasks).toBe(0);
    expect(a.criteria.positive + a.criteria.negative + a.criteria.edge).toBeGreaterThan(1);
    expect(b.tasks).toBeGreaterThan(0);
    expect(b.criteria.positive + b.criteria.negative + b.criteria.edge).toBe(0);

    expect(r.steps).toMatchObject({ criteria: true, tasks: true });
    expect(r.status).toBe("in_review");

    const named = t.gaps.filter((g) => g.codes.includes(a.code) || g.codes.includes(b.code));
    expect(named.map((g) => g.kind)).toEqual(
      expect.arrayContaining(["no_tasks", "no_criteria", "not_approved"]),
    );
  });
});
