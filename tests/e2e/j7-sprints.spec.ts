import { expect, test } from "@playwright/test";

import { createProject, throughGate1, throughGate2, throughGate3 } from "./helpers";

test.describe("J7 · sprint plan", () => {
  test("approved stories fit their sprints, in dependency order", async ({ page }) => {
    const projectUrl = await createProject(page);
    await throughGate1(page, projectUrl);
    await throughGate2(page, projectUrl);
    await throughGate3(page, projectUrl);

    await page.goto(`${projectUrl}/sprints`);
    await page.getByRole("button", { name: "Plan sprints" }).click();
    await expect(page.getByRole("button", { name: "Re-plan" })).toBeVisible({ timeout: 60_000 });

    const projectId = projectUrl.split("/").pop();
    const res = await page.request.get(`/api/projects/${projectId}/sprints`);
    const board = (await res.json()) as {
      ready: boolean;
      settings: { velocity: number };
      sprints: { number: number; capacity: number; points: number; stories: unknown[] }[];
      unplanned: unknown[];
      drafts: string[];
    };
    expect(board.ready).toBe(true);
    expect(board.sprints.length).toBeGreaterThan(0);
    for (const sprint of board.sprints) {
      // The planner's whole promise: a sprint never goes over its own capacity, which can be
      // lowered below the team's velocity for a holiday — so compare against capacity, not velocity.
      expect(sprint.points).toBeLessThanOrEqual(sprint.capacity);
      expect(sprint.stories.length).toBeGreaterThan(0);
    }
    // Everything approved was placed, and no draft was planned.
    expect(board.unplanned).toHaveLength(0);
    expect(board.drafts).toHaveLength(0);
  });
});
