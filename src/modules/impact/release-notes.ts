/**
 * Release notes (M6 Intelligence): what changed between the PRD versions a team approved.
 *
 * Entirely derived, with no model call. The facts are already recorded — an approved change request
 * carries its kind, the requirement's before and after, the reason a person gave, and when it was
 * decided; an approved PRD version carries when it was approved. Notes are those records grouped
 * into the spans between PRD approvals, so "what changed since we last agreed the spec" is a query,
 * not a generation. The AI could later write the prose over these facts, which is the division
 * ADR-017 already draws for the sprint planner: the allocation is code, the model only explains.
 *
 * A span runs from one approved PRD version to the next, (previous approval, this approval]. Work
 * decided after the latest approval is "Unreleased": real, agreed, and not yet in an approved spec.
 */
import { recordExport } from "@/src/modules/exports/record";
import { getProject } from "@/src/modules/projects/service";
import { prdRepository } from "@/src/modules/prd/repository";
import { requirementRepository } from "@/src/modules/requirements/repository";
import { backlogRepository } from "@/src/modules/stories/repository";
import type { WorkspaceContext } from "@/src/modules/workspaces/schema";

import { impactRepository } from "./repository";
import { changeCode } from "./schema";

export type ReleaseItem = {
  code: string;
  /** The requirement's text as it stands after the change; for a withdrawal, as it stood. */
  summary: string;
  /** The change request that carried it, e.g. CR-02. */
  change: string;
  reason: string;
  fromVersion: number | null;
  toVersion: number | null;
};

export type ReleaseSpan = {
  /**
   * Requirements first approved in this span that no change request introduced: at PRD v1 that is
   * the original spec, confirmed at Gate 1. Without it the version that first agreed the spec
   * reads as though nothing happened in it.
   */
  agreed: { code: string; summary: string }[];
  /** The approved PRD version this span ends at; null for work since the last approval. */
  prdVersion: number | null;
  /** Exclusive start of the window, null for everything up to the first approval. */
  from: string | null;
  /** Inclusive end, null while the span is still open. */
  to: string | null;
  added: ReleaseItem[];
  changed: ReleaseItem[];
  withdrawn: ReleaseItem[];
  stories: { code: string; title: string }[];
};

export type ReleaseNotes = {
  /** Newest first. The open span comes first when it holds anything. */
  spans: ReleaseSpan[];
  /** Records with no decision date, which cannot be placed in a span. Reported, never dropped silently. */
  undated: number;
};

type PrdRow = { version: number; status: string; approvedAt: string | null };
type ChangeRow = {
  number: number;
  kind: string;
  requirementCode: string | null;
  before: { text: string } | null;
  after: { text: string } | null;
  reason: string;
  status: string;
  fromVersion: number | null;
  toVersion: number | null;
  decidedAt: string | null;
};
type RequirementRow = {
  code: string;
  text: string;
  status: string;
  approvedAt: string | null;
  version: number;
};
type StoryRow = {
  code: string;
  title: string;
  status: string;
  approvedAt: string | null;
  version: number;
};

const within = (at: string, from: string | null, to: string | null) =>
  (from === null || at > from) && (to === null || at <= to);

export function releaseNotes(input: {
  prds: PrdRow[];
  changes: ChangeRow[];
  requirements: RequirementRow[];
  stories: StoryRow[];
}): ReleaseNotes {
  const milestones = input.prds
    .filter((p) => p.status === "APPROVED" && p.approvedAt !== null)
    .sort((a, b) => a.version - b.version);

  // One window per approval, plus an open one for anything agreed since the last.
  const windows: { prdVersion: number | null; from: string | null; to: string | null }[] = [];
  let previous: string | null = null;
  for (const milestone of milestones) {
    windows.push({ prdVersion: milestone.version, from: previous, to: milestone.approvedAt });
    previous = milestone.approvedAt;
  }
  windows.push({ prdVersion: null, from: previous, to: null });

  const changes = input.changes.filter((c) => c.status === "APPROVED");
  // A requirement's FIRST approval dates it: a later version approved through a CR belongs to the
  // span that CR landed in, not to this one.
  const firstAgreed = new Map<string, RequirementRow>();
  for (const row of input.requirements) {
    if (row.status !== "APPROVED" || row.approvedAt === null) continue;
    const held = firstAgreed.get(row.code);
    if (!held || row.approvedAt < held.approvedAt!) firstAgreed.set(row.code, row);
  }
  // A story's first approval is what dates it: a later version re-approved is not a new story.
  const firstApproval = new Map<string, StoryRow>();
  for (const story of input.stories) {
    if (story.status !== "APPROVED" || story.approvedAt === null) continue;
    const held = firstApproval.get(story.code);
    if (!held || story.approvedAt < held.approvedAt!) firstApproval.set(story.code, story);
  }

  const undated =
    changes.filter((c) => c.decidedAt === null).length +
    input.stories.filter((s) => s.status === "APPROVED" && s.approvedAt === null).length;

  const spans = windows.map((w) => {
    const mine = changes.filter((c) => c.decidedAt !== null && within(c.decidedAt, w.from, w.to));
    const item = (c: ChangeRow): ReleaseItem => ({
      code: c.requirementCode ?? "(unnumbered)",
      summary: (c.after ?? c.before)?.text ?? "",
      change: changeCode(c.number),
      reason: c.reason,
      fromVersion: c.fromVersion,
      toVersion: c.toVersion,
    });
    const added = mine.filter((c) => c.kind === "add").map(item);
    // Any code a change in this span reports is reported there, not twice.
    const fromChange = new Set(mine.map((c) => c.requirementCode).filter((c) => c !== null));
    return {
      ...w,
      agreed: [...firstAgreed.values()]
        .filter((r) => within(r.approvedAt!, w.from, w.to) && !fromChange.has(r.code))
        .sort((a, b) => a.code.localeCompare(b.code))
        .map((r) => ({ code: r.code, summary: r.text })),
      added,
      changed: mine.filter((c) => c.kind === "modify").map(item),
      withdrawn: mine.filter((c) => c.kind === "withdraw").map(item),
      stories: [...firstApproval.values()]
        .filter((s) => within(s.approvedAt!, w.from, w.to))
        .sort((a, b) => a.code.localeCompare(b.code))
        .map((s) => ({ code: s.code, title: s.title })),
    };
  });

  const holds = (s: ReleaseSpan) =>
    s.agreed.length + s.added.length + s.changed.length + s.withdrawn.length + s.stories.length > 0;
  return { spans: spans.filter((s) => s.prdVersion !== null || holds(s)).reverse(), undated };
}

const day = (at: string | null) => (at === null ? "" : at.slice(0, 10));

export function releaseNotesToMarkdown(projectName: string, notes: ReleaseNotes): string {
  const lines: string[] = [`# ${projectName} — release notes`, ""];
  if (!notes.spans.length) {
    lines.push("No PRD version has been approved yet, so there is nothing to report.", "");
  }
  for (const span of notes.spans) {
    lines.push(
      span.prdVersion === null
        ? `## Unreleased — agreed since PRD v${notes.spans.find((s) => s.prdVersion !== null)?.prdVersion ?? 1}`
        : `## PRD v${span.prdVersion} — approved ${day(span.to)}`,
      "",
    );
    const section = (title: string, items: ReleaseItem[], line: (i: ReleaseItem) => string) => {
      if (!items.length) return;
      lines.push(`### ${title}`, "");
      for (const i of items) lines.push(`- ${line(i)}`);
      lines.push("");
    };
    if (span.agreed.length) {
      lines.push("### Requirements agreed", "");
      for (const r of span.agreed) lines.push(`- **${r.code}** ${r.summary}`);
      lines.push("");
    }
    section("Added", span.added, (i) => `**${i.code}** ${i.summary} _(${i.change}: ${i.reason})_`);
    section(
      "Changed",
      span.changed,
      (i) =>
        `**${i.code}** v${i.fromVersion ?? "?"} → v${i.toVersion ?? "?"}: ${i.summary} _(${i.change}: ${i.reason})_`,
    );
    section(
      "Withdrawn",
      span.withdrawn,
      (i) => `**${i.code}** ${i.summary} _(${i.change}: ${i.reason})_`,
    );
    if (span.stories.length) {
      lines.push("### Stories approved", "");
      for (const s of span.stories) lines.push(`- **${s.code}** ${s.title}`);
      lines.push("");
    }
    if (
      !span.agreed.length &&
      !span.added.length &&
      !span.changed.length &&
      !span.withdrawn.length &&
      !span.stories.length
    ) {
      lines.push("Nothing was agreed in this span.", "");
    }
  }
  if (notes.undated > 0) {
    lines.push(
      `_${notes.undated} ${notes.undated === 1 ? "record carries" : "records carry"} no decision date and could not be placed._`,
      "",
    );
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

export async function getReleaseNotes(
  ctx: WorkspaceContext,
  projectId: string,
): Promise<{ projectName: string; notes: ReleaseNotes }> {
  const project = await getProject(ctx, projectId);
  const [prds, changes, requirements, rows] = await Promise.all([
    prdRepository.listByProject(ctx, projectId),
    impactRepository.load(ctx, projectId),
    // Every version, not just the current one: a requirement changed later was still agreed
    // at the version that first approved it, and that is the history these notes are for.
    requirementRepository.listVersions(ctx, projectId),
    backlogRepository.load(ctx, projectId),
  ]);
  return {
    projectName: project.name,
    notes: releaseNotes({
      prds,
      changes: changes.changes,
      requirements,
      stories: rows.stories,
    }),
  };
}

/** The same notes as a Markdown file. Audited like every other export (SEC-06). */
export async function getReleaseNotesMarkdown(
  ctx: WorkspaceContext,
  projectId: string,
): Promise<{ markdown: string; filename: string }> {
  const { projectName, notes } = await getReleaseNotes(ctx, projectId);
  const slug =
    projectName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "project";
  await recordExport(ctx, projectId, "release-notes", {
    spans: notes.spans.length,
    undated: notes.undated,
  });
  return {
    markdown: releaseNotesToMarkdown(projectName, notes),
    filename: `${slug}-release-notes.md`,
  };
}
