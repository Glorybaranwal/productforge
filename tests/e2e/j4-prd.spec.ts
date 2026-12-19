import { expect, test } from "@playwright/test";

import { confirmGate, createProject, throughGate1, throughGate2 } from "./helpers";

test.describe("J4 · PRD to Gate 2", () => {
  test("every approved requirement is covered, and approving freezes the version", async ({
    page,
  }) => {
    const projectUrl = await createProject(page);
    await throughGate1(page, projectUrl);

    await page.goto(`${projectUrl}/prd`);
    await page.getByRole("button", { name: "Generate PRD" }).click();
    await expect(page.getByText(/Version 1 · Draft/)).toBeVisible({ timeout: 60_000 });

    // The gate states its own precondition: nothing approved is left out of the PRD.
    await expect(page.getByText(/approved requirements covered/)).toBeVisible();

    await page.getByRole("button", { name: "Approve PRD" }).click();
    await confirmGate(page, "Yes, approve version");
    await expect(page.getByText(/Version 1 · Approved/)).toBeVisible({ timeout: 30_000 });

    // An approved version is never edited in place: editing starts version 2 (ADR-006).
    await expect(page.getByRole("button", { name: "Edit as version 2" })).toBeVisible();
  });

  test("dumb user: a second approval of the same version is refused", async ({ page }) => {
    const projectUrl = await createProject(page);
    await throughGate1(page, projectUrl);
    await throughGate2(page, projectUrl);

    const projectId = projectUrl.split("/").pop();
    const state = await page.request.get(`/api/projects/${projectId}/prd`);
    const { versions } = (await state.json()) as { versions: { id: string }[] };
    const again = await page.request.post(`/api/prds/${versions[0]!.id}/approve`, { data: {} });
    // 409 and the reason, not merely ">= 400": that also passes on a 404 from a wrong path or a 500
    // from a crash, so a broken route reads as a correct refusal (same point as J8's export case).
    expect(again.status()).toBe(409);
    const body = (await again.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("CONFLICT");
    expect(body.error.message).toMatch(/start a new version/i);
  });
});
