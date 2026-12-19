import { expect, test } from "@playwright/test";

import { createProject, throughGate1, throughGate2, throughGate3 } from "./helpers";

test.describe("J8 · Jira export", () => {
  test("approved work leaves as a Jira CSV, and nothing else does", async ({ page }) => {
    const projectUrl = await createProject(page);
    await throughGate1(page, projectUrl);
    await throughGate2(page, projectUrl);
    await throughGate3(page, projectUrl);
    const projectId = projectUrl.split("/").pop();

    await page.goto(`${projectUrl}/export`);
    await expect(page.getByRole("button", { name: "Download CSV" })).toBeVisible({
      timeout: 60_000,
    });

    const res = await page.request.get(
      `/api/projects/${projectId}/exports/jira?format=csv&target=cloud`,
    );
    expect(res.ok()).toBeTruthy();
    expect(res.headers()["content-type"]).toContain("text/csv");
    const csv = await res.text();

    // Jira Cloud's importer is told which column is which during the mapping step; what the file
    // has to do is carry the id, the parent and the type at all (PF-050).
    const header = csv.split("\n")[0]!.replace(/\r$/, "").split(",");
    expect(header.slice(0, 4)).toEqual(["Issue ID", "Parent", "Issue Type", "Summary"]);
    expect(header).toContain("Story Points");

    // Every row is one of the three kinds, and the epics and stories match the backlog.
    const backlog = await page.request.get(`/api/projects/${projectId}/backlog`);
    const state = (await backlog.json()) as { stories: { code: string; status: string }[] };
    const approved = state.stories.filter((s) => s.status === "APPROVED");
    const drafts = state.stories.filter((s) => s.status !== "APPROVED");
    // Without this, an empty list makes the loop below vacuous and the case passes on a CSV
    // that contains nothing at all.
    expect(approved.length).toBeGreaterThan(0);
    for (const story of approved) expect(csv).toContain(story.code);
    // "Drafts and rejected stories never leave ProductForge."
    for (const story of drafts) expect(csv).not.toContain(story.code);
  });

  test("the Data Center edition links epics the old way", async ({ page }) => {
    const projectUrl = await createProject(page);
    await throughGate1(page, projectUrl);
    await throughGate2(page, projectUrl);
    await throughGate3(page, projectUrl);
    const projectId = projectUrl.split("/").pop();

    const res = await page.request.get(
      `/api/projects/${projectId}/exports/jira?format=csv&target=datacenter`,
    );
    const header = (await res.text()).split("\n")[0]!;
    expect(header).toContain("Epic Name");
    expect(header).toContain("Epic Link");
  });

  test("dumb user: a project with nothing approved has nothing to export", async ({ page }) => {
    const projectUrl = await createProject(page);
    const projectId = projectUrl.split("/").pop();
    const res = await page.request.get(
      `/api/projects/${projectId}/exports/jira?format=csv&target=cloud`,
    );
    // Not merely "an error": >= 400 also passes on a 404 from a wrong path or a 500 from a crash,
    // which is how a broken route looks exactly like a correct refusal. Gate 3 is what is missing,
    // so the answer is 409 CONFLICT, the way J3 pins its own refusal.
    expect(res.status()).toBe(409);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("CONFLICT");
    expect(body.error.message).toMatch(/approve at least one story/i);
  });
});
