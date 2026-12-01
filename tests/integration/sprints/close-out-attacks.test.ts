/**
 * PF-091: attacks on the sprint close-out, written against the real service layer and the demo
 * seed. These are not happy-path tests of PF-055 — each case is a way the delivery record or the
 * measured velocity could be made to lie, and three of them failed before the fixes in ADR-041.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { readState } from "@/src/db/store";
import { seedDemoProject } from "@/src/modules/projects/demo-seed";
import {
  closeSprint,
  getSprintBoard,
  moveStoryToSprint,
  planProjectSprints,
} from "@/src/modules/sprints/service";
import { makeContext, resetDb } from "@/tests/helpers/context";

beforeEach(() => {
  resetDb();
});

/** A worked project: one sprint, US-001..US-005 at five points each, velocity still a guess. */
async function seeded() {
  const ctx = await makeContext("owner");
  const { projectId } = await seedDemoProject(ctx);
  const board = await getSprintBoard(ctx, projectId);
  return { ctx, projectId, board, sprint1: board.sprints[0]! };
}

const codesAt = async (projectId: string) =>
  (await readState()).sprintItems
    .filter((i) => i.projectId === projectId)
    .map((i) => `${i.storyCode}@${i.sprintNumber}`)
    .sort();

describe("closing a sprint", () => {
  it("records what was finished and carries the rest to the top of the next sprint", async () => {
    const { ctx, projectId, sprint1 } = await seeded();
    const after = await closeSprint(ctx, sprint1.id, { doneStoryCodes: ["US-001", "US-002"] });

    const one = after.sprints.find((s) => s.number === 1)!;
    expect(one.closedAt).not.toBeNull();
    expect(one.completedPoints).toBe(10);
    expect(one.stories.map((s) => s.code)).toEqual(["US-001", "US-002"]);

    const two = after.sprints.find((s) => s.number === 2)!;
    expect(two.stories.map((s) => s.code)).toEqual(["US-003", "US-004", "US-005"]);
    expect(two.stories.every((s) => s.pinned)).toBe(true);
    expect(two.stories[0]!.reason).toBe("Carried over from sprint 1");

    const board = await getSprintBoard(ctx, projectId);
    expect(board.velocity).toEqual({ points: 10, measured: true, fromSprints: 1 });
  });

  it("is refused a second time", async () => {
    const { ctx, sprint1 } = await seeded();
    await closeSprint(ctx, sprint1.id, { doneStoryCodes: [] });
    await expect(closeSprint(ctx, sprint1.id, { doneStoryCodes: [] })).rejects.toThrow(
      /already closed/,
    );
  });

  it("counts a repeated code once", async () => {
    const { ctx, sprint1 } = await seeded();
    const after = await closeSprint(ctx, sprint1.id, {
      doneStoryCodes: ["US-001", "US-001", "US-001"],
    });
    expect(after.sprints.find((s) => s.number === 1)!.completedPoints).toBe(5);
  });

  it("leaves velocity a guess when the sprint finished nothing", async () => {
    const { ctx, projectId, sprint1 } = await seeded();
    await closeSprint(ctx, sprint1.id, { doneStoryCodes: [] });
    const board = await getSprintBoard(ctx, projectId);
    // Zero is what they finished, but it is not a capacity: offering it would plan nothing for ever.
    expect(board.velocity.measured).toBe(false);
    expect(board.velocity.points).toBeGreaterThan(1);
  });
});

describe("a closed sprint is immutable", () => {
  it("survives a re-plan that discards hand placements", async () => {
    const { ctx, projectId, sprint1 } = await seeded();
    await closeSprint(ctx, sprint1.id, { doneStoryCodes: ["US-001", "US-002"] });
    await planProjectSprints(ctx, projectId, { keepPinned: false });

    const after = await getSprintBoard(ctx, projectId);
    const one = after.sprints.find((s) => s.number === 1)!;
    expect(one.stories.map((s) => s.code)).toEqual(["US-001", "US-002"]);
    expect(one.completedPoints).toBe(10);
  });

  it("refuses a story being moved out of it", async () => {
    const { ctx, projectId, sprint1 } = await seeded();
    await closeSprint(ctx, sprint1.id, { doneStoryCodes: ["US-001"] });
    await expect(
      moveStoryToSprint(ctx, projectId, { storyCode: "US-001", sprintNumber: null }),
    ).rejects.toThrow(/closed/);
  });

  it("refuses a story being moved into it", async () => {
    const { ctx, projectId, sprint1 } = await seeded();
    await closeSprint(ctx, sprint1.id, { doneStoryCodes: ["US-001"] });
    await expect(
      moveStoryToSprint(ctx, projectId, { storyCode: "US-003", sprintNumber: 1 }),
    ).rejects.toThrow(/closed/);
  });
});

describe("attacks on the delivery record", () => {
  it("refuses a code that is only in another workspace's sprint", async () => {
    const mine = await seeded();
    const theirs = await makeContext("owner");
    await seedDemoProject(theirs);
    // Both workspaces seed US-001..005. Out of my plan, US-005 is still in theirs.
    await moveStoryToSprint(mine.ctx, mine.projectId, { storyCode: "US-005", sprintNumber: null });
    const board = await getSprintBoard(mine.ctx, mine.projectId);

    await expect(
      closeSprint(mine.ctx, board.sprints[0]!.id, { doneStoryCodes: ["US-005"] }),
    ).rejects.toThrow(/Not in sprint 1/);
  });

  it("does not reach another workspace's sprint by id", async () => {
    await seeded();
    const theirs = await makeContext("owner");
    const { projectId } = await seedDemoProject(theirs);
    const mine = await makeContext("owner");
    const board = await getSprintBoard(theirs, projectId);

    await expect(closeSprint(mine, board.sprints[0]!.id, { doneStoryCodes: [] })).rejects.toThrow(
      /not found/i,
    );
  });

  it("lets only one of two closes of the same sprint win", async () => {
    const { ctx, projectId, sprint1 } = await seeded();
    const both = await Promise.allSettled([
      closeSprint(ctx, sprint1.id, { doneStoryCodes: ["US-001"] }),
      closeSprint(ctx, sprint1.id, { doneStoryCodes: ["US-002"] }),
    ]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(both.filter((r) => r.status === "rejected")).toHaveLength(1);

    // Whichever won, the record is coherent: the story it recorded stayed, the rest carried over,
    // and the points match the stories left behind. Both succeeding used to leave US-001 recorded
    // as delivered and simultaneously carried out of the sprint.
    const state = await readState();
    const one = state.sprints.find((s) => s.projectId === projectId && s.number === 1)!;
    const left = state.sprintItems.filter((i) => i.projectId === projectId && i.sprintNumber === 1);
    expect(left).toHaveLength(1);
    expect(one.completedPoints).toBe(5);
    expect(await codesAt(projectId)).toHaveLength(5);
  });

  it("lets only one of two different sprints close at once", async () => {
    const { ctx, projectId } = await seeded();
    await moveStoryToSprint(ctx, projectId, { storyCode: "US-005", sprintNumber: 2 });
    const board = await getSprintBoard(ctx, projectId);
    const [one, two] = board.sprints;

    const both = await Promise.allSettled([
      closeSprint(ctx, one!.id, { doneStoryCodes: ["US-001"] }),
      closeSprint(ctx, two!.id, { doneStoryCodes: ["US-005"] }),
    ]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);

    // The loser must not have discarded the winner's close: each close rewrites the whole plan.
    const state = await readState();
    const closed = state.sprints.filter((s) => s.projectId === projectId && s.closedAt !== null);
    expect(closed).toHaveLength(1);
    expect(await codesAt(projectId)).toHaveLength(5);
  });

  it("does not echo ten thousand unknown codes back in the error", async () => {
    const { ctx, sprint1 } = await seeded();
    const codes = Array.from(
      { length: 10_000 },
      (_, i) => `US-${String(i + 100).padStart(3, "0")}`,
    );
    const error = await closeSprint(ctx, sprint1.id, { doneStoryCodes: codes }).catch(
      (e: Error) => e,
    );
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message.length).toBeLessThan(200);
  });

  it("names only the first few codes that were never in the sprint", async () => {
    const { ctx, sprint1 } = await seeded();
    const codes = Array.from({ length: 30 }, (_, i) => `US-${String(i + 100).padStart(3, "0")}`);
    const error = await closeSprint(ctx, sprint1.id, { doneStoryCodes: codes }).catch(
      (e: Error) => e,
    );
    expect((error as Error).message).toMatch(/and 20 more$/);
  });
});
