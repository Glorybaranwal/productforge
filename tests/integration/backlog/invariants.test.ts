/**
 * PF-094: the three rules in CLAUDE.md §7 that the product's promise rests on, attacked through the
 * service layer rather than asserted from the code:
 *   - an approved row is never updated in place (rule 6, ADR-006);
 *   - a story must link to a requirement that is approved in its own project (rule 5);
 *   - nothing an AI write path produces arrives APPROVED (rule 7).
 *
 * Each case tries to break the rule by a route a user or a caller actually has.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { transact } from "@/src/db/store";
import { seedDemoProject } from "@/src/modules/projects/demo-seed";
import { addStory, updateStorySection } from "@/src/modules/stories/edit";
import { startStoryVersion } from "@/src/modules/stories/review";
import { getBacklogState, regenerateStory } from "@/src/modules/stories/service";
import { makeContext, resetDb } from "@/tests/helpers/context";

beforeEach(() => {
  resetDb();
});

async function seeded() {
  const ctx = await makeContext("owner");
  const { projectId } = await seedDemoProject(ctx);
  const backlog = await getBacklogState(ctx, projectId);
  const approved = backlog.stories.find((s) => s.status === "APPROVED")!;
  return { ctx, projectId, backlog, approved };
}

const versionsOf = async (code: string) =>
  (await transact((state) => state.stories.filter((s) => s.code === code)))
    .map((s) => `v${s.version}/${s.status}`)
    .sort();

describe("an approved row is never updated in place (rule 6)", () => {
  it("refuses an in-place edit of an approved story", async () => {
    const { ctx, approved } = await seeded();
    await expect(
      updateStorySection(ctx, approved.id, {
        section: "story",
        value: { ...approved, title: "Rewritten in place" },
      }),
    ).rejects.toThrow(/approved and frozen/i);
  });

  it("adds a draft version and leaves the approved one as it was", async () => {
    const { ctx, approved } = await seeded();
    const next = await startStoryVersion(ctx, approved.id);

    expect(next.status).toBe("DRAFT");
    expect(next.version).toBe(approved.version + 1);
    expect(next.id).not.toBe(approved.id);
    expect(await versionsOf(approved.code)).toEqual(["v1/APPROVED", "v2/DRAFT"]);
  });

  it("refuses a second new version while a draft of it is already open", async () => {
    const { ctx, approved } = await seeded();
    await startStoryVersion(ctx, approved.id);
    // Otherwise one code would carry two competing drafts, and approving either would silently
    // discard the other's edits.
    await expect(startStoryVersion(ctx, approved.id)).rejects.toThrow(/newer version/i);
    expect(await versionsOf(approved.code)).toEqual(["v1/APPROVED", "v2/DRAFT"]);
  });
});

describe("a story must link to a requirement of its own project (rule 5)", () => {
  const fields = (epicId: string) => ({
    epicId,
    title: "Hand-made story",
    asA: "PM",
    iWant: "to add a story by hand",
    soThat: "traceability can be tested",
    priority: "must" as const,
  });

  it("refuses a requirement code that does not exist", async () => {
    const { ctx, projectId, backlog } = await seeded();
    await expect(
      addStory(ctx, projectId, { ...fields(backlog.epics[0]!.id), requirementCodes: ["FR-99"] }),
    ).rejects.toThrow(/FR-99/);
  });

  it("refuses a story that links to nothing at all", async () => {
    const { ctx, projectId, backlog } = await seeded();
    await expect(
      addStory(ctx, projectId, { ...fields(backlog.epics[0]!.id), requirementCodes: [] }),
    ).rejects.toThrow();
  });

  it("refuses a code that is real, but only in another workspace", async () => {
    const mine = await seeded();
    const theirs = await makeContext("owner");
    const { projectId: theirProject } = await seedDemoProject(theirs);

    // The demo seed gives both workspaces the same codes, so a borrowed code would be valid here
    // by coincidence and prove nothing. Rename one of theirs to something mine cannot have.
    const unique = "FR-77";
    await transact((state) => {
      const row = state.requirements.find(
        (r) => r.projectId === theirProject && r.status === "APPROVED",
      )!;
      row.code = unique;
    });
    const here = await transact((state) =>
      state.requirements.filter((r) => r.projectId === mine.projectId).map((r) => r.code),
    );
    expect(here).not.toContain(unique);

    await expect(
      addStory(mine.ctx, mine.projectId, {
        ...fields(mine.backlog.epics[0]!.id),
        requirementCodes: [unique],
      }),
    ).rejects.toThrow(new RegExp(unique));
  });
});

describe("an AI write path never produces an approved row (rule 7)", () => {
  it("refuses to regenerate an approved story", async () => {
    const { ctx, approved } = await seeded();
    await expect(
      regenerateStory(ctx, approved.id, { note: "Make it clearer" }, null),
    ).rejects.toThrow(/current draft or rejected/i);
  });

  it("regenerates into the draft, leaving the approved version untouched", async () => {
    const { ctx, approved } = await seeded();
    const draft = await startStoryVersion(ctx, approved.id);
    await regenerateStory(ctx, draft.id, { note: "Make it clearer" }, null);

    const versions = await versionsOf(approved.code);
    expect(versions).toEqual(["v1/APPROVED", "v2/DRAFT"]);
    expect(versions.filter((v) => v.endsWith("APPROVED"))).toHaveLength(1);
  });
});
