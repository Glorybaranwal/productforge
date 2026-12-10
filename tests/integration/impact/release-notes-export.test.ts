/**
 * PF-113's leftover: the two service wrappers around the release-notes builder.
 *
 * The builder itself is pure and covered by unit tests. These two are the parts that cannot be:
 * `getReleaseNotes` assembles the input from four repositories, and `getReleaseNotesMarkdown`
 * names the file and records the export. The export record is the one that matters beyond
 * correctness — SEC-06 asks that every export leaves an audit entry, and a release-notes file
 * carries the project's whole decision history.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { setLLMClient } from "@/src/ai/llm-client";
import { listAudit } from "@/src/modules/audit/service";
import { getReleaseNotes, getReleaseNotesMarkdown } from "@/src/modules/impact/release-notes";
import { approvePrd, generatePrd, getPrdState } from "@/src/modules/prd/service";
import { createProject } from "@/src/modules/projects/service";
import {
  confirmRequirements,
  getDiscoveryState,
  runDiscovery,
} from "@/src/modules/requirements/discovery-service";
import { resolveQuestion } from "@/src/modules/requirements/service";
import { addSource } from "@/src/modules/sources/service";
import type { WorkspaceContext } from "@/src/modules/workspaces/schema";
import { makeContext, resetDb, validProject } from "@/tests/helpers/context";
import { BRIEF } from "@/tests/helpers/discovery";

let ctx: WorkspaceContext;
let projectId: string;

/** Gate 1 then Gate 2, so there is an approved PRD version for a span to end at. */
async function throughGate2(project: Partial<typeof validProject> = {}) {
  projectId = (await createProject(ctx, { ...validProject, ...project })).id;
  await addSource(ctx, projectId, { name: "Kickoff notes", text: BRIEF });
  await runDiscovery(ctx, projectId, null);
  for (const q of (await getDiscoveryState(ctx, projectId)).questions)
    await resolveQuestion(ctx, q.id, { state: "skipped" });
  await confirmRequirements(ctx, projectId);
  await generatePrd(ctx, projectId, null);
  await approvePrd(ctx, (await getPrdState(ctx, projectId)).versions[0]!.id);
}

beforeEach(async () => {
  resetDb();
  setLLMClient(undefined); // demo engine: deterministic, no network
  ctx = await makeContext("owner");
});

describe("PF-113: the release-notes wrappers", () => {
  it("control — assembles the v1 span from what the project actually holds", async () => {
    await throughGate2();
    const { projectName, notes } = await getReleaseNotes(ctx, projectId);

    expect(projectName).toBe(validProject.name);
    const v1 = notes.spans.find((s) => s.prdVersion === 1)!;
    expect(v1).toBeDefined();
    // The requirements confirmed at Gate 1, read back through the repositories rather than built
    // from a fixture: if any of the four reads were wired wrongly this span would be empty.
    expect(v1.agreed.length).toBeGreaterThan(0);
    expect(notes.undated).toBe(0);
  });

  it("names the file after the project and records the export (SEC-06)", async () => {
    await throughGate2();
    const { markdown, filename } = await getReleaseNotesMarkdown(ctx, projectId);

    expect(filename).toBe("transaction-dashboard-release-notes.md");
    expect(markdown).toContain(`# ${validProject.name} — release notes`);

    const audit = await listAudit(ctx, "project", projectId);
    const exported = audit.filter((a) => a.action === "release-notes.exported");
    expect(exported).toHaveLength(1);
    const { notes } = await getReleaseNotes(ctx, projectId);
    expect(exported[0]!.diff).toEqual({
      spans: { from: null, to: notes.spans.length },
      undated: { from: null, to: 0 },
    });
  });

  it("slugs punctuation out of the filename", async () => {
    await throughGate2({ name: "Atlas / Payments v2!" });
    expect((await getReleaseNotesMarkdown(ctx, projectId)).filename).toBe(
      "atlas-payments-v2-release-notes.md",
    );
  });
});
