import { z } from "zod";

/**
 * Jira editions differ in how epics link to stories (ADR-016):
 * - `cloud`: Issue ID + Parent (Epic Link was deprecated in Jira Cloud in 2024).
 * - `datacenter`: Epic Name + Epic Link for epics, Issue Id + Parent Id for sub-tasks.
 */
export const JIRA_TARGETS = ["cloud", "datacenter"] as const;
export type JiraTarget = (typeof JIRA_TARGETS)[number];
export const JIRA_TARGET_LABELS: Record<JiraTarget, string> = {
  cloud: "Jira Cloud",
  datacenter: "Jira Data Center",
};

/**
 * Some Jira Cloud sites will not link a story to an epic created in the same CSV: the importer
 * resolves the link on the issue key, which the epic does not have until it exists (Atlassian's own
 * guidance is to import top-level issues first, and JRACLOUD-92272 is open on parent linking). So
 * the export can be split: `epics` first, then `children`, whose Parent column holds the keys the
 * epics were given (PF-054). `all` is the single file, which works where the site links correctly.
 */
export const JIRA_STEPS = ["all", "epics", "children"] as const;
export type JiraStep = (typeof JIRA_STEPS)[number];
export const JIRA_STEP_LABELS: Record<JiraStep, string> = {
  all: "One file",
  epics: "Step 1 — epics only",
  children: "Step 2 — stories and sub-tasks",
};

// strictObject, not object: a stripped unknown key let a typo'd option be ignored in silence,
// and a test that asked for a step this enum never had pass for three weeks (PF-109).
export const JiraExportOptions = z.strictObject({
  format: z.enum(["csv", "json"]).default("csv"),
  target: z.enum(JIRA_TARGETS).default("cloud"),
  /** Technical tasks become sub-tasks of their story. */
  includeTasks: z.boolean().default(true),
  step: z.enum(JIRA_STEPS).default("all"),
  /**
   * An epic's ProductForge code (`EP-01`) to the Jira key it was given by the `epics` import, so
   * the `children` file's Parent column arrives filled in. Left out, that column is blank and the
   * PM pastes the keys in beside the `ProductForge Epic` column, which names the epic for each row.
   */
  epicKeys: z.record(z.string(), z.string().trim().min(1).max(40)).default({}),
  /** The sub-task type's name on the Jira site ("Sub-task" by default; some Cloud sites say "Subtask"). */
  subtaskType: z
    .string()
    .trim()
    .min(1, "Enter the sub-task type's name")
    .max(40)
    .default("Sub-task"),
});
export type JiraExportOptions = z.infer<typeof JiraExportOptions>;

/**
 * The same options as query parameters (PF-087), where every value is a string: `includeTasks=false`
 * has to become a boolean before `JiraExportOptions` sees it. Only those two spellings are accepted,
 * so `includeTasks=banana` is a 400 naming the field rather than a silent `true`. A parameter that is
 * absent falls through to the option's own default; an unknown one is ignored, so a caller may add
 * its own (`?download=1`).
 */
export const JiraExportQuery = z
  .object({
    format: z.string().optional(),
    target: z.string().optional(),
    includeTasks: z.enum(["true", "false"]).optional(),
    step: z.string().optional(),
    subtaskType: z.string().optional(),
  })
  .transform((q) => ({
    ...(q.format === undefined ? {} : { format: q.format }),
    ...(q.target === undefined ? {} : { target: q.target }),
    ...(q.includeTasks === undefined ? {} : { includeTasks: q.includeTasks === "true" }),
    ...(q.step === undefined ? {} : { step: q.step }),
    // `epicKeys` is deliberately not here: a map does not belong in a query string, and the GET is
    // for automation, which fills Parent through the API rather than by pasting (PF-054).
    ...(q.subtaskType === undefined ? {} : { subtaskType: q.subtaskType }),
  }))
  .pipe(JiraExportOptions);

/** One block of a description; rendered as plain text for CSV and as Atlassian Document Format for JSON. */
export type DescriptionBlock =
  | { kind: "p"; text: string }
  | { kind: "h"; text: string }
  | { kind: "ol"; items: string[] }
  | { kind: "ul"; items: string[] };

export type JiraItem = {
  /** Sequential id inside the file; parents always come before their children. */
  id: number;
  parentId: number | null;
  level: "epic" | "story" | "subtask";
  /** ProductForge code: EP-01, US-001, TASK-001. */
  ref: string;
  summary: string;
  description: DescriptionBlock[];
  /** Jira priority name (stories only). */
  priority: "High" | "Medium" | "Low" | null;
  storyPoints: number | null;
  /** Hours (sub-tasks only); CSV writes seconds, JSON writes "1h 30m". */
  estimateHours: number | null;
  labels: string[];
  /** Data Center: epic name (epics) and the epic it belongs to (stories). */
  epicName: string | null;
};

export type JiraPlan = {
  items: JiraItem[];
  counts: { epics: number; stories: number; subtasks: number; points: number; hours: number };
  /** Current stories that are not exported, and why. */
  excluded: { drafts: string[]; rejected: string[] };
  prdVersion: number | null;
  gate3Passed: boolean;
  warnings: string[];
};

export type ExportRecord = {
  at: string;
  actor: string;
  /** "Jira CSV (Jira Cloud)", "PRD Markdown", "Traceability CSV"… */
  what: string;
  detail: string;
};
