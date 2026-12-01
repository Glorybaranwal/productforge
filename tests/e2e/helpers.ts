import { expect, type Page } from "@playwright/test";

export const BRIEF =
  "Customers can view transactions, filter them, download reports, and receive notifications for failed transactions. " +
  "It must be really fast.\nOpen: not sure yet whether business accounts are in scope.";

/** J1: creates a project through the form and returns its page URL. */
export async function createProject(page: Page, name = `E2E ${Date.now()}`): Promise<string> {
  await page.goto("/dashboard/projects/new");
  await page.getByLabel("Project name").fill(name);
  await page.getByLabel("Domain").fill("Fintech");
  await page.getByLabel("Audience").fill("Retail banking customers");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page).toHaveURL(/\/dashboard\/projects\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name })).toBeVisible();
  return page.url();
}

/** Clicks a confirmation button like "Yes, approve 15" inside an open gate dialog. */
export async function confirmGate(page: Page, startsWith: string): Promise<void> {
  await page.getByRole("button", { name: new RegExp(`^${startsWith}`) }).click();
}

/**
 * Resolves every open clarifying question, whatever the count.
 *
 * Deliberately a loop and not a fixed number: re-running discovery with answers raises *new*
 * questions (seen on 1 Dec — run 2 asked one the first run had not), so a spec that resolved a
 * known count would pass today and fail the moment the model asks one more.
 */
export async function resolveAllQuestions(page: Page): Promise<number> {
  let resolved = 0;
  for (;;) {
    const skip = page.getByRole("button", { name: "Skip" });
    if ((await skip.count()) === 0) return resolved;
    await skip.first().click();
    resolved += 1;
    if (resolved > 50) throw new Error("questions never ran out — the list is not shrinking");
  }
}

/** J3: project → sources → discovery → answers applied → Gate 1 confirmed. */
export async function throughGate1(page: Page, projectUrl: string): Promise<void> {
  await page.goto(`${projectUrl}/discovery`);
  await page.getByRole("button", { name: "Use a sample brief" }).click();
  await page.getByRole("button", { name: "Add notes" }).click();
  await page.getByRole("button", { name: "Run discovery" }).click();
  await expect(page.getByTestId("latest-run")).toBeVisible({ timeout: 60_000 });

  await resolveAllQuestions(page);
  // The product refuses to confirm while answers are unapplied, and says so.
  await page.getByRole("button", { name: "Re-run with answers" }).click();
  await expect(page.getByText(/answers not applied yet/)).toHaveCount(0, { timeout: 60_000 });
  await resolveAllQuestions(page);

  await page.getByRole("button", { name: "Confirm requirements" }).click();
  await confirmGate(page, "Yes, approve");
  await expect(page.getByText("Confirmed").first()).toBeVisible({ timeout: 30_000 });
}

/** J4: Gate 1 → PRD generated → Gate 2 approved. */
export async function throughGate2(page: Page, projectUrl: string): Promise<void> {
  await page.goto(`${projectUrl}/prd`);
  await page.getByRole("button", { name: "Generate PRD" }).click();
  await expect(page.getByText(/Version 1 · draft/)).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Approve PRD" }).click();
  await confirmGate(page, "Yes, approve version");
  await expect(page.getByText(/Version 1 · approved/)).toBeVisible({ timeout: 30_000 });
}

/** J5: Gate 2 → backlog generated → Gate 3 approved. */
export async function throughGate3(page: Page, projectUrl: string): Promise<void> {
  await page.goto(`${projectUrl}/backlog`);
  await page.getByRole("button", { name: "Generate backlog" }).click();
  await expect(page.getByRole("button", { name: /Approve \d+ ready stories/ })).toBeVisible({
    timeout: 120_000,
  });
  await page.getByRole("button", { name: /Approve \d+ ready stories/ }).click();
  await confirmGate(page, "Yes, approve");
  await expect(page.getByText("Gate 3 passed")).toBeVisible({ timeout: 30_000 });
}
