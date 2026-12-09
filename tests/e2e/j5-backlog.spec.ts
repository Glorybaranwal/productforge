import { expect, test } from "@playwright/test";

import { createProject, throughGate1, throughGate2, throughGate3 } from "./helpers";

test.describe("J5 · backlog to Gate 3", () => {
  test("three stages produce a linked backlog, and Gate 3 approves it", async ({ page }) => {
    const projectUrl = await createProject(page);
    await throughGate1(page, projectUrl);
    await throughGate2(page, projectUrl);
    await throughGate3(page, projectUrl);

    const projectId = projectUrl.split("/").pop();
    const res = await page.request.get(`/api/projects/${projectId}/backlog`);
    const state = (await res.json()) as {
      stories: { status: string; requirementCodes: string[]; criteria: unknown[] }[];
    };
    expect(state.stories.length).toBeGreaterThan(0);
    // Gate 3 approves the stories that are *ready*; any left behind stay drafts, which is correct.
    const approved = state.stories.filter((s) => s.status === "APPROVED");
    expect(approved.length).toBeGreaterThan(0);
    for (const story of state.stories) {
      // Traceability is mandatory: a story links to at least one requirement (CLAUDE.md §7.5).
      expect(story.requirementCodes.length).toBeGreaterThan(0);
      expect(story.criteria.length).toBeGreaterThan(0);
    }
  });
});
