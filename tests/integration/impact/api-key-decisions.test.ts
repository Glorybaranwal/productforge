/**
 * PF-095: a machine credential may do the work, but it may not make the decisions. The four gates
 * already refused an API key; the impact module's follow-up steps did not, so a `write` key could
 * clear the "Needs review" flags a requirement change raises — the only thing that stops a stale
 * story reaching a sprint — and sign the audit entry with the key's own name.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { approveChange, discardChange, markReviewed } from "@/src/modules/impact/decide";
import { getChangesOverview, proposeChange } from "@/src/modules/impact/service";
import { seedDemoProject } from "@/src/modules/projects/demo-seed";
import { getBacklogState } from "@/src/modules/stories/service";
import type { WorkspaceContext } from "@/src/modules/workspaces/schema";
import { makeContext, resetDb } from "@/tests/helpers/context";

beforeEach(() => {
  resetDb();
});

async function withProposal() {
  const person = await makeContext("owner");
  const { projectId } = await seedDemoProject(person);
  const backlog = await getBacklogState(person, projectId);
  const requirementCode = backlog.stories[0]!.requirementCodes[0]!;
  // The text has to differ from the version in force, so each proposal carries its own.
  const propose = (text: string, reason: string) =>
    proposeChange(person, projectId, { kind: "modify", requirementCode, text, reason }, null);
  const { changeId } = await propose(
    "The dashboard must refresh every 30 seconds instead of every minute.",
    "The client asked for a faster refresh in the review call.",
  );
  // The same workspace and role, reached with a key instead of a person (PF-083).
  const key: WorkspaceContext = { ...person, viaApiKey: true };
  return { person, key, projectId, changeId, propose };
}

const refusal = /can't approve or confirm/;

describe("an API key may propose, but may not decide", () => {
  it("may propose a change, because that only makes work for a person", async () => {
    const { key, projectId } = await withProposal();
    await expect(
      proposeChange(
        key,
        projectId,
        {
          kind: "add",
          text: "The dashboard must show the time of the last refresh.",
          reason: "Raised by support while this was open.",
        },
        null,
      ),
    ).resolves.toBeDefined();
  });

  it("may not approve a change", async () => {
    const { key, changeId } = await withProposal();
    await expect(approveChange(key, changeId)).rejects.toThrow(refusal);
  });

  it("may not discard a change, which decides it by the other route", async () => {
    const { key, changeId } = await withProposal();
    await expect(discardChange(key, changeId)).rejects.toThrow(refusal);
  });

  it("may not clear a review flag a change raised", async () => {
    const { person, key, projectId, changeId } = await withProposal();
    await approveChange(person, changeId);
    const before = await getChangesOverview(person, projectId);
    const ref = before.changes[0]!.affected.stories[0] ?? "PRD";

    await expect(
      markReviewed(key, changeId, { ref, note: "signed off by a script" }),
    ).rejects.toThrow(refusal);

    // The obligation is still outstanding: nothing was quietly ticked off.
    const after = await getChangesOverview(person, projectId);
    expect(after.pending).toBe(before.pending);
  });
});

describe("a person is still able to do all of it", () => {
  it("approves, clears a flag, and discards another proposal", async () => {
    const { person, projectId, changeId, propose } = await withProposal();
    await approveChange(person, changeId);

    const before = await getChangesOverview(person, projectId);
    const ref = before.changes[0]!.affected.stories[0] ?? "PRD";
    await markReviewed(person, changeId, { ref, note: "Checked: the story still holds." });
    const after = await getChangesOverview(person, projectId);
    expect(after.pending).toBe(before.pending - 1);

    const second = await propose(
      "The dashboard must refresh every 15 seconds.",
      "A second thought, raised after the first landed.",
    );
    await expect(discardChange(person, second.changeId)).resolves.toBeDefined();
  });
});
