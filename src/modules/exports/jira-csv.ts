import { csvFile, csvRow } from "@/src/lib/csv";

import { descriptionText, itemsForStep } from "./plan";
import type { JiraExportOptions, JiraItem, JiraPlan, JiraTarget } from "./schema";

const TYPE = (item: JiraItem, subtaskType: string) =>
  item.level === "epic" ? "Epic" : item.level === "story" ? "Story" : subtaskType;

/**
 * Jira-compatible CSV (PF-050). Parent rows come first. Labels use repeated columns, one per label,
 * as many as the item with the most labels. Estimates are in seconds, as the importer expects.
 *
 * - Jira Cloud: `Issue ID` + `Parent` link sub-tasks to stories and stories to epics.
 * - Jira Data Center: `Epic Name` + `Epic Link` link stories to epics; `Issue Id` + `Parent Id`
 *   link sub-tasks to stories.
 */
export function toJiraCsv(
  plan: JiraPlan,
  options: Pick<JiraExportOptions, "subtaskType"> & {
    target: JiraTarget;
    step?: JiraExportOptions["step"];
    epicKeys?: JiraExportOptions["epicKeys"];
  },
): string {
  const step = options.step ?? "all";
  const epicKeys = options.epicKeys ?? {};
  const items = itemsForStep(plan, step);
  // From the whole plan: in the `children` file the epics are not rows, but each story still has to
  // say which one it belongs to.
  const epicRefById = new Map(
    plan.items.filter((i) => i.level === "epic").map((i) => [i.id, i.ref]),
  );
  const epicRefOf = (i: JiraItem) =>
    i.level === "story" && i.parentId !== null ? (epicRefById.get(i.parentId) ?? null) : null;
  /**
   * In the `children` file a story's epic exists in Jira already, so its Parent is that epic's real
   * key -- the in-file number is gone with the epic's row. Unknown, it is left blank for the PM to
   * paste in. A sub-task's parent is its story, which is a row in this same file, so it is unchanged.
   */
  const parentFor = (i: JiraItem): string | number | null => {
    if (step !== "children" || i.level !== "story") return i.parentId;
    const ref = epicRefOf(i);
    return (ref && epicKeys[ref]) || null;
  };
  const labelColumns = Math.max(1, ...items.map((i) => i.labels.length));
  const labels = (i: JiraItem) => Array.from({ length: labelColumns }, (_, n) => i.labels[n] ?? "");
  const common = (i: JiraItem) => [
    TYPE(i, options.subtaskType),
    i.summary,
    descriptionText(i.description),
    i.priority,
    i.storyPoints,
    i.estimateHours === null ? null : Math.round(i.estimateHours * 3600),
  ];
  const commonHeader = [
    "Issue Type",
    "Summary",
    "Description",
    "Priority",
    "Story Points",
    "Original Estimate",
  ];
  const labelHeader = Array.from({ length: labelColumns }, () => "Labels");
  // Only in the `children` file, and only as a help to whoever fills Parent in: leave it unmapped
  // in Jira's import wizard. It names the epic each story belongs to, by ProductForge code.
  const hint = step === "children";
  const hintHeader = hint ? ["ProductForge Epic"] : [];
  const hintCell = (i: JiraItem) => (hint ? [epicRefOf(i)] : []);

  if (options.target === "cloud") {
    return csvFile([
      csvRow(["Issue ID", "Parent", ...commonHeader, ...labelHeader, ...hintHeader]),
      ...items.map((i) => csvRow([i.id, parentFor(i), ...common(i), ...labels(i), ...hintCell(i)])),
    ]);
  }
  return csvFile([
    csvRow([
      "Issue Id",
      "Parent Id",
      "Epic Name",
      "Epic Link",
      ...commonHeader,
      ...labelHeader,
      ...hintHeader,
    ]),
    ...items.map((i) =>
      csvRow([
        i.id,
        i.level === "subtask" ? i.parentId : null,
        i.level === "epic" ? i.epicName : null,
        // Data Center resolves Epic Link by the epic's name, and after step 1 that epic exists, so
        // the name still links it. A key given for it is used in preference, being unambiguous.
        i.level === "story" ? (epicRefOf(i) && epicKeys[epicRefOf(i)!]) || i.epicName : null,
        ...common(i),
        ...labels(i),
        ...hintCell(i),
      ]),
    ),
  ]);
}
