/**
 * PF-093: attacks on the Jira export, the one place this app's data leaves for someone else's
 * spreadsheet or issue tracker. Each case is a way a story's own text could change the shape or
 * the meaning of the exported file rather than appearing in it as text.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { transact } from "@/src/db/store";
import { exportJira, exportJiraFromQuery } from "@/src/modules/exports/service";
import { seedDemoProject } from "@/src/modules/projects/demo-seed";
import { makeContext, resetDb } from "@/tests/helpers/context";

beforeEach(() => {
  resetDb();
});

/** RFC 4180 reader, so a row is a row because the format says so and not because a split worked. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\r" && text[i + 1] === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      i++;
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

async function seededWithTitle(title: string) {
  const ctx = await makeContext("owner");
  const { projectId } = await seedDemoProject(ctx);
  let code = "";
  await transact((state) => {
    const story = state.stories.find((s) => s.projectId === projectId && s.status === "APPROVED")!;
    story.title = title;
    code = story.code;
  });
  return { ctx, projectId, code };
}

const csvOf = async (ctx: unknown, projectId: string) =>
  parseCsv((await exportJira(ctx as never, projectId, { format: "csv" })).body);

describe("a story's text cannot reshape the export", () => {
  it("neutralises a formula so a spreadsheet shows it instead of running it", async () => {
    const { ctx, projectId } = await seededWithTitle(`=cmd|'/C calc'!A0`);
    const cells = (await csvOf(ctx, projectId)).flat();
    const cell = cells.find((c) => c.includes("calc"))!;
    expect(cell.startsWith("'")).toBe(true);
    expect(cells.some((c) => c.startsWith("="))).toBe(false);
  });

  it("neutralises the other formula leaders too", async () => {
    for (const lead of ["+", "-", "@"]) {
      resetDb();
      const { ctx, projectId } = await seededWithTitle(`${lead}HYPERLINK("http://x")`);
      const cell = (await csvOf(ctx, projectId)).flat().find((c) => c.includes("HYPERLINK"))!;
      expect(cell.startsWith("'")).toBe(true);
    }
  });

  it("cannot inject a row with quotes and a line break", async () => {
    const clean = await seededWithTitle("An ordinary title");
    const rowsBefore = (await csvOf(clean.ctx, clean.projectId)).length;

    resetDb();
    const hostile = 'Pay me","Story","Epic\r\nSMUGGLED,row,injected';
    const { ctx, projectId } = await seededWithTitle(hostile);
    const rows = await csvOf(ctx, projectId);

    expect(rows).toHaveLength(rowsBefore);
    expect(rows.some((r) => r.includes("SMUGGLED"))).toBe(false);
    // The text survives intact in one cell: neutralised, not mangled.
    expect(rows.flat().some((c) => c.includes("SMUGGLED,row,injected"))).toBe(true);
  });

  it("keeps every row the same width, whatever the text contains", async () => {
    const { ctx, projectId } = await seededWithTitle('a,b"c\r\nd,e');
    const rows = await csvOf(ctx, projectId);
    const widths = new Set(rows.map((r) => r.length));
    expect(widths.size).toBe(1);
  });
});

describe("the export's edges", () => {
  it("does not reach another workspace's project", async () => {
    const theirs = await makeContext("owner");
    const { projectId } = await seedDemoProject(theirs);
    const mine = await makeContext("owner");
    await expect(exportJira(mine, projectId, { format: "csv" })).rejects.toThrow(/not found/i);
  });

  it("gives the GET form exactly the same file as the POST form (PF-087)", async () => {
    const { ctx, projectId } = await seededWithTitle("An ordinary title");
    const post = await exportJira(ctx, projectId, {});
    const get = await exportJiraFromQuery(ctx, projectId, new URLSearchParams(""));
    expect(get.body).toBe(post.body);
    expect(get.filename).toBe(post.filename);
  });

  it("refuses to export a project with nothing approved", async () => {
    const ctx = await makeContext("owner");
    const { projectId } = await seedDemoProject(ctx);
    await transact((state) => {
      for (const s of state.stories) if (s.projectId === projectId) s.status = "DRAFT";
    });
    await expect(exportJira(ctx, projectId, { format: "csv" })).rejects.toThrow(
      /approve at least/i,
    );
  });

  it("carries a hostile epic key into one cell, not into the file's shape (PF-054)", async () => {
    const { ctx, projectId } = await seededWithTitle("An ordinary title");
    const hostile = 'ABC-1","x\r\nSMUGGLED';
    const rows = await exportJira(ctx, projectId, {
      format: "csv",
      step: "children",
      epicKeys: { "EP-01": hostile },
    }).then((r) => parseCsv(r.body));
    // Without this the two claims below hold whenever the key never reaches a cell at all, which is
    // how this test passed while it asked for a step that does not exist.
    expect(rows.some((r) => r.includes(hostile))).toBe(true);
    expect(rows.some((r) => r.includes("SMUGGLED"))).toBe(false);
    expect(new Set(rows.map((r) => r.length)).size).toBe(1);
  });
});
