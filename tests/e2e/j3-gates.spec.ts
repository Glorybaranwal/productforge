import { expect, test } from "@playwright/test";

import {
  confirmGate,
  createProject,
  discoveryRunFinished,
  resolveAllQuestions,
  throughGate1,
} from "./helpers";

test.describe("J3 · clarify, then Gate 1", () => {
  test("answers feed back into the requirements, and Gate 1 freezes them", async ({ page }) => {
    const projectUrl = await createProject(page);
    await page.goto(`${projectUrl}/discovery`);
    await page.getByRole("button", { name: "Use a sample brief" }).click();
    await page.getByRole("button", { name: "Add notes" }).click();
    await page.getByRole("button", { name: "Run discovery" }).click();
    await discoveryRunFinished(page, projectUrl, 1);
    await expect(page.getByTestId("latest-run")).toBeVisible();

    const projectId = projectUrl.split("/").pop();
    const countRequirements = async () => {
      const res = await page.request.get(`/api/projects/${projectId}/discovery`);
      const body = (await res.json()) as { requirements: unknown[] };
      return body.requirements.length;
    };
    const firstRun = await countRequirements();
    expect(firstRun).toBeGreaterThan(0);

    // Gate 1 will not confirm while a question is open.
    await expect(page.getByRole("button", { name: "Confirm requirements" })).toHaveCount(0);

    await resolveAllQuestions(page);
    await expect(page.getByText(/not applied yet/)).toBeVisible();
    await page.getByRole("button", { name: "Re-run with answers" }).click();
    await discoveryRunFinished(page, projectUrl, 2);
    await expect(page.getByText(/not applied yet/)).toHaveCount(0);

    // The answers were applied without losing what the first run found. Deliberately `>=`: a second
    // run may consolidate two requirements into one, so a higher count is not the promise.
    expect(await countRequirements()).toBeGreaterThanOrEqual(firstRun);

    // A re-run can raise questions of its own, so drain the list again before confirming.
    await resolveAllQuestions(page);
    await page.getByRole("button", { name: "Confirm requirements" }).click();
    await confirmGate(page, "Yes, approve");
    await expect(page.getByText("Confirmed").first()).toBeVisible({ timeout: 30_000 });

    // Approved rows are not editable in place (ADR-006), and the UI has to say so too.
    await expect(page.getByRole("button", { name: "Edit" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Reject" })).toHaveCount(0);
  });

  test("dumb user: discovery cannot be re-run once requirements are confirmed", async ({
    page,
  }) => {
    const projectUrl = await createProject(page);
    await throughGate1(page, projectUrl);
    const projectId = projectUrl.split("/").pop();
    const res = await page.request.post(`/api/projects/${projectId}/discovery`, { data: {} });
    expect(res.status()).toBe(409);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("CONFLICT");
  });
});
