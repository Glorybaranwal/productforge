import { describe, expect, it } from "vitest";

import { toJiraCsv } from "@/src/modules/exports/jira-csv";
import { itemsForStep } from "@/src/modules/exports/plan";
import type { JiraItem, JiraPlan } from "@/src/modules/exports/schema";

/**
 * PF-054: some Jira Cloud sites will not link a story to an epic created in the same CSV, so the
 * export can be split — the epics first, then the children, whose Parent column carries the keys
 * the epics were given.
 */
const item = (over: Partial<JiraItem> & Pick<JiraItem, "id" | "level" | "ref">): JiraItem => ({
  parentId: null,
  summary: over.ref,
  description: [{ kind: "p", text: "why" }],
  priority: null,
  storyPoints: null,
  estimateHours: null,
  labels: ["FR-01"],
  epicName: null,
  ...over,
});

const PLAN: JiraPlan = {
  items: [
    item({ id: 1, level: "epic", ref: "EP-01", summary: "Viewing", epicName: "Viewing" }),
    item({ id: 2, parentId: 1, level: "story", ref: "US-001", epicName: "Viewing" }),
    item({ id: 3, parentId: 2, level: "subtask", ref: "TASK-001" }),
    item({ id: 4, level: "epic", ref: "EP-02", summary: "Alerts", epicName: "Alerts" }),
    item({ id: 5, parentId: 4, level: "story", ref: "US-002", epicName: "Alerts" }),
  ],
  counts: { epics: 2, stories: 2, subtasks: 1, points: 0, hours: 0 },
  excluded: { drafts: [], rejected: [] },
  prdVersion: 1,
  gate3Passed: true,
  warnings: [],
};

const base = { subtaskType: "Sub-task" as const };
const cells = (csv: string) =>
  csv
    .trimEnd()
    .split("\r\n")
    .map((row) => row.split(","));

describe("itemsForStep", () => {
  it("splits the rows without touching the counts, which describe the backlog", () => {
    expect(itemsForStep(PLAN, "epics").map((i) => i.ref)).toEqual(["EP-01", "EP-02"]);
    expect(itemsForStep(PLAN, "children").map((i) => i.ref)).toEqual([
      "US-001",
      "TASK-001",
      "US-002",
    ]);
    expect(itemsForStep(PLAN, "all")).toHaveLength(5);
    // The gate ("nothing is approved yet") and the audit entry read counts, not the file.
    expect(PLAN.counts.stories).toBe(2);
  });
});

describe("the two-step CSV", () => {
  it("writes the epics on their own, with nothing to link to", () => {
    const rows = cells(toJiraCsv(PLAN, { ...base, target: "cloud", step: "epics" }));
    expect(rows.slice(1).map((r) => r[0])).toEqual(["1", "4"]);
    expect(rows.slice(1).map((r) => r[1])).toEqual(["", ""]);
    expect(rows[0]).not.toContain("ProductForge Epic");
  });

  it("leaves a story's Parent blank when no key is known, and names its epic for whoever fills it", () => {
    const rows = cells(toJiraCsv(PLAN, { ...base, target: "cloud", step: "children" }));
    expect(rows.slice(1).map((r) => r[0])).toEqual(["2", "3", "5"]);
    const hint = rows[0]!.indexOf("ProductForge Epic");
    expect(hint).toBeGreaterThan(0);
    expect(rows[1]![1]).toBe("");
    expect(rows[1]![hint]).toBe("EP-01");
    expect(rows[3]![hint]).toBe("EP-02");
    // A sub-task's parent is its story, a row in this same file, so it keeps the in-file number.
    expect(rows[2]![1]).toBe("2");
    expect(rows[2]![hint]).toBe("");
  });

  it("fills a story's Parent from the keys the epics were given", () => {
    const rows = cells(
      toJiraCsv(PLAN, {
        ...base,
        target: "cloud",
        step: "children",
        epicKeys: { "EP-01": "ABC-12", "EP-02": "ABC-13" },
      }),
    );
    expect(rows[1]![1]).toBe("ABC-12");
    expect(rows[3]![1]).toBe("ABC-13");
    expect(rows[2]![1]).toBe("2");
  });

  it("keeps a story above its sub-tasks, which the importer requires", () => {
    const refs = cells(toJiraCsv(PLAN, { ...base, target: "cloud", step: "children" }))
      .slice(1)
      .map((r) => r[0]);
    expect(refs.indexOf("2")).toBeLessThan(refs.indexOf("3"));
  });

  it("links Data Center by the epic's name, preferring a key when there is one", () => {
    const byName = cells(toJiraCsv(PLAN, { ...base, target: "datacenter", step: "children" }));
    expect(byName[1]![3]).toBe("Viewing");
    const byKey = cells(
      toJiraCsv(PLAN, {
        ...base,
        target: "datacenter",
        step: "children",
        epicKeys: { "EP-01": "ABC-12" },
      }),
    );
    expect(byKey[1]![3]).toBe("ABC-12");
  });

  it("ignores a key for an epic that is not in the plan", () => {
    const rows = cells(
      toJiraCsv(PLAN, {
        ...base,
        target: "cloud",
        step: "children",
        epicKeys: { "EP-99": "ZZZ-1" },
      }),
    );
    expect(rows[1]![1]).toBe("");
  });

  it("leaves the single file exactly as it was", () => {
    // The default has to stay byte-identical: it is what every existing importer already takes.
    const implied = toJiraCsv(PLAN, { ...base, target: "cloud" });
    expect(toJiraCsv(PLAN, { ...base, target: "cloud", step: "all" })).toBe(implied);
    const rows = cells(implied);
    expect(rows.slice(1).map((r) => r[0])).toEqual(["1", "2", "3", "4", "5"]);
    expect(rows[2]![1]).toBe("1");
    expect(rows[0]).not.toContain("ProductForge Epic");
  });
});
