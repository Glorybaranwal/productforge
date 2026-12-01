import { expect, test } from "@playwright/test";

import { createProject, throughGate1, throughGate2, throughGate3 } from "./helpers";

test.describe("J6 · traceability", () => {
  test("every approved requirement is followed to a story, criteria and tasks", async ({
    page,
  }) => {
    const projectUrl = await createProject(page);
    await throughGate1(page, projectUrl);
    await throughGate2(page, projectUrl);
    await throughGate3(page, projectUrl);

    await page.goto(`${projectUrl}/traceability`);
    await expect(page.getByText("Traceability score")).toBeVisible({ timeout: 30_000 });

    const projectId = projectUrl.split("/").pop();
    const res = await page.request.get(`/api/projects/${projectId}/traceability`);
    const trace = (await res.json()) as {
      score: number | null;
      coverage: { required: number; withStory: number; approved: number };
      requirements: { code: string; evidence: string; score: number | null }[];
    };
    expect(trace.score).not.toBeNull();

    // An open question waits for an answer, so it carries no score and is left out of the mean.
    // Counting it would make a complete project look incomplete.
    const open = trace.requirements.filter((r) => r.evidence === "OPEN_QUESTION");
    for (const r of open) expect(r.score).toBeNull();

    // Everything that does need a story has one, and the score (0-100) says so.
    // `required` is asserted to be a real count first: comparing two undefined fields passes,
    // which would turn this whole case green against a response that carried no coverage at all.
    expect(trace.coverage.required).toBeGreaterThan(0);
    expect(trace.coverage.withStory).toBe(trace.coverage.required);
    expect(trace.coverage.approved).toBe(trace.coverage.required);
    expect(trace.score).toBe(100);
  });
});
