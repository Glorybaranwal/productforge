/**
 * PF-107 — "Traceability query (200 stories) ≤ 500 ms" has sat unmeasured on the Performance sheet
 * since it was written.
 *
 * What this measures, and what it does not: the matrix is built by `loadBacklog`, which issues a
 * fixed five reads whatever the backlog's size, and then a pure function over what came back. The
 * risk worth testing is therefore the shape of that function — a per-story scan over every
 * requirement, or over every other story, turns a big project quadratic — and shape is the same
 * on any machine. Absolute milliseconds here come from the in-memory driver in a container and say
 * nothing about production latency; the number that belongs on the Performance sheet still has to
 * come from a real database under PF-064.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { transact } from "@/src/db/store";
import { seedDemoProject } from "@/src/modules/projects/demo-seed";
import { getTraceability } from "@/src/modules/traceability/service";
import type { WorkspaceContext } from "@/src/modules/workspaces/schema";
import { makeContext, resetDb } from "@/tests/helpers/context";

let ctx: WorkspaceContext;
let projectId: string;

/** Clones the seeded backlog until the project holds `target` stories, reusing real row shapes. */
async function growTo(target: number): Promise<void> {
  await transact((state) => {
    const stories = [...state.stories];
    const criteria = [...state.criteria];
    const tasks = [...state.tasks];
    const requirements = [...state.requirements];
    let n = 0;
    while (state.stories.length < target) {
      n += 1;
      for (const s of stories) {
        if (state.stories.length >= target) break;
        const id = `${s.id}-clone-${n}`;
        state.stories.push({ ...s, id, code: `US-${900 + state.stories.length}` });
        for (const c of criteria.filter((c) => c.storyId === s.id))
          state.criteria.push({ ...c, id: `${c.id}-clone-${n}`, storyId: id });
        for (const t of tasks.filter((t) => t.storyId === s.id))
          state.tasks.push({ ...t, id: `${t.id}-clone-${n}`, storyId: id });
      }
      for (const r of requirements)
        state.requirements.push({
          ...r,
          id: `${r.id}-clone-${n}`,
          code: `FR-${900 + state.requirements.length}`,
        });
    }
  });
}

const timeOnce = async (): Promise<number> => {
  const started = performance.now();
  await getTraceability(ctx, projectId);
  return performance.now() - started;
};

/** Best of three: the fastest run is the one least polluted by whatever else the box is doing. */
async function measure(): Promise<number> {
  const runs = [await timeOnce(), await timeOnce(), await timeOnce()];
  return Math.min(...runs);
}

beforeEach(async () => {
  resetDb();
  ctx = await makeContext("owner");
  ({ projectId } = await seedDemoProject(ctx));
});

describe("PF-107: the traceability matrix at size", () => {
  it("builds a 200-story matrix, and grows no worse than linearly", async () => {
    await growTo(50);
    const small = await measure();
    const smallCount = (await getTraceability(ctx, projectId)).stories.length;

    await growTo(200);
    const large = await measure();
    const trace = await getTraceability(ctx, projectId);

    expect(smallCount).toBeGreaterThanOrEqual(50);
    expect(trace.stories.length).toBeGreaterThanOrEqual(200);
    expect(trace.requirements.length).toBeGreaterThan(0);

    const ratio = large / Math.max(small, 0.01);
    console.log(
      `    [PF-107] 50 stories: ${small.toFixed(1)}ms | 200 stories: ${large.toFixed(1)}ms | ratio ${ratio.toFixed(1)}x`,
    );
    // Four times the stories, and four times the requirements with them, so the honest ceiling is
    // generous: anything near 16x is the quadratic this test exists to catch.
    expect(ratio).toBeLessThan(10);
  });

  it("reads the same matrix whoever asks, at size", async () => {
    await growTo(200);
    const asOwner = await getTraceability(ctx, projectId);
    const asQa = await getTraceability({ ...ctx, role: "qa" }, projectId);
    expect(asQa.stories.length).toBe(asOwner.stories.length);
    expect(asQa.score).toBe(asOwner.score);
  });
});
