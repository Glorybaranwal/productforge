import { describe, expect, it } from "vitest";

import { JiraExportOptions, JiraExportQuery } from "@/src/modules/exports/schema";

/** PF-087: the GET form of the Jira export takes its options as query strings. */
describe("JiraExportQuery", () => {
  const q = (search: string) => Object.fromEntries(new URLSearchParams(search));
  const parse = (search: string) => JiraExportQuery.parse(q(search));
  const fieldsRefused = (search: string) => {
    const result = JiraExportQuery.safeParse(q(search));
    expect(result.success, `expected ${search || "<empty>"} to be refused`).toBe(false);
    return result.success ? [] : result.error.issues.map((i) => i.path.join("."));
  };

  it("falls through to the same defaults as an empty POST body", () => {
    expect(parse("")).toEqual({
      format: "csv",
      target: "cloud",
      includeTasks: true,
      step: "all",
      epicKeys: {},
      subtaskType: "Sub-task",
    });
    expect(parse("")).toEqual(JiraExportOptions.parse({}));
  });

  it("honours a full query", () => {
    expect(
      parse("format=json&target=datacenter&includeTasks=false&step=epics&subtaskType=Subtask"),
    ).toEqual({
      format: "json",
      target: "datacenter",
      includeTasks: false,
      step: "epics",
      epicKeys: {},
      subtaskType: "Subtask",
    });
  });

  it("refuses a boolean it doesn't recognise instead of reading it as true", () => {
    // The whole point of the enum: `includeTasks=banana` must not quietly export sub-tasks.
    for (const value of ["banana", "0", "1", "yes", ""])
      expect(fieldsRefused(`includeTasks=${value}`)).toEqual(["includeTasks"]);
  });

  it("names the field it refused", () => {
    expect(fieldsRefused("format=xml")).toEqual(["format"]);
    expect(fieldsRefused("target=server")).toEqual(["target"]);
    expect(fieldsRefused("subtaskType=%20%20")).toEqual(["subtaskType"]);
    expect(fieldsRefused("step=halfway")).toEqual(["step"]);
    expect(fieldsRefused(`subtaskType=${"x".repeat(41)}`)).toEqual(["subtaskType"]);
  });

  it("ignores parameters it doesn't know, so a caller may add its own", () => {
    expect(parse("stages=discovery&download=1")).toEqual(parse(""));
    // epicKeys is a map, so it is POST-only: a query string cannot set it (PF-054).
    expect(parse("epicKeys=EP-01:ABC-12").epicKeys).toEqual({});
    expect(parse("download=1&format=json").format).toBe("json");
  });

  it("trims the sub-task type, as the POST body does", () => {
    expect(parse("subtaskType=%20Sub-task%20").subtaskType).toBe("Sub-task");
  });
});
