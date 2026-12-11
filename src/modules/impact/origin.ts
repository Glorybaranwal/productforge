/**
 * AI vs human tracking (M6 Intelligence): what share of what the AI proposed a person actually
 * approved, and how much of it they had to change first.
 *
 * This answers the PRD's "AI artifact approval rate >= 80%", which an eval cannot measure — an eval
 * grades output against fixtures, while this metric is about what people did with that output, so
 * it can only be read off real projects. Every generated row already carries `origin`
 * (`ai` | `human` | `ai_edited`) and a status, so nothing new has to be recorded.
 *
 * Counting rule, because the obvious count is wrong twice over:
 *   - An artifact is a *code* (FR-01, US-003) or, for the PRD, the project's PRD. Versions are not
 *     separate artifacts, so an AI draft a person edited and then approved counts once, not twice.
 *   - Who proposed it is the origin of its FIRST version. A later `ai_edited` means a person changed
 *     the AI's work; it does not make the artifact theirs, and it must not quietly leave the
 *     denominator — that would flatter the rate exactly where the AI needed the most help.
 *   - It counts as approved if ANY version reached APPROVED, since editing an approved artifact
 *     opens a fresh draft beside it (ADR-006).
 *   - The rate divides by what has been DECIDED, not by everything proposed: a project halfway
 *     through its first review has approved little and rejected nothing, and dividing by every
 *     proposal would report that as failing the target.
 */
import { prdRepository } from "@/src/modules/prd/repository";
import { getProject } from "@/src/modules/projects/service";
import { requirementRepository } from "@/src/modules/requirements/repository";
import { ORIGINS } from "@/src/modules/requirements/schema";
import { backlogRepository } from "@/src/modules/stories/repository";
import type { WorkspaceContext } from "@/src/modules/workspaces/schema";

type Origin = (typeof ORIGINS)[number];

/** The PRD's target for the approval rate. */
export const ORIGIN_APPROVAL_TARGET = 0.8;

export const ORIGIN_KINDS = ["requirements", "prd", "stories"] as const;
export type OriginKind = (typeof ORIGIN_KINDS)[number];

/** The fields this needs from any versioned artifact. */
export type OriginRow = { code: string; version: number; status: string; origin: Origin };

export type OriginTally = {
  /** Artifacts the AI proposed. The denominator of the rate. */
  aiProposed: number;
  aiApproved: number;
  aiRejected: number;
  /** Still waiting on a person: neither approved nor rejected. */
  aiPending: number;
  /** AI artifacts a person changed at some version. */
  aiEdited: number;
  /** Approved with no human edit at all. */
  aiTakenAsIs: number;
  humanWritten: number;
  /**
   * Of the AI's proposals a person has actually DECIDED, the share they approved: approved /
   * (approved + rejected). Pending work is left out and reported above, because dividing by every
   * proposal would show a project mid-review as failing the target when nothing has been judged
   * yet. Null until something has been decided — never 0, which reads as a verdict.
   */
  approvalRate: number | null;
};

export type OriginMetrics = {
  byKind: ({ kind: OriginKind } & OriginTally)[];
  total: OriginTally & {
    target: number;
    /** Null until there is something to judge. */
    meetsTarget: boolean | null;
  };
  /** Of every artifact in the project, the share a person wrote from scratch. */
  humanShare: number | null;
};

const rate = (part: number, whole: number): number | null => (whole === 0 ? null : part / whole);

/** Folds every version of every artifact of one kind into a single tally. */
export function tally(rows: OriginRow[]): OriginTally {
  const byCode = new Map<string, OriginRow[]>();
  for (const row of rows) byCode.set(row.code, [...(byCode.get(row.code) ?? []), row]);

  const counts = {
    aiProposed: 0,
    aiApproved: 0,
    aiRejected: 0,
    aiPending: 0,
    aiEdited: 0,
    aiTakenAsIs: 0,
    humanWritten: 0,
  };
  for (const versions of byCode.values()) {
    const ordered = [...versions].sort((a, b) => a.version - b.version);
    if (ordered[0]!.origin === "human") {
      counts.humanWritten += 1;
      continue;
    }
    counts.aiProposed += 1;
    const approved = ordered.some((v) => v.status === "APPROVED");
    // A person changed the AI's work in either of two ways: an in-place edit of a draft, which
    // rewrites the row and marks it "ai_edited" without opening a version, or a later version they
    // wrote themselves, which a change request records as "human".
    const edited =
      ordered.some((v) => v.origin === "ai_edited") ||
      ordered.slice(1).some((v) => v.origin === "human");
    if (edited) counts.aiEdited += 1;
    if (approved) {
      counts.aiApproved += 1;
      if (!edited) counts.aiTakenAsIs += 1;
    } else if (ordered.at(-1)!.status === "REJECTED") {
      counts.aiRejected += 1;
    } else {
      counts.aiPending += 1;
    }
  }
  return {
    ...counts,
    approvalRate: rate(counts.aiApproved, counts.aiApproved + counts.aiRejected),
  };
}

export function originMetrics(input: {
  requirements: OriginRow[];
  /** The PRD's versions. It has no code: the project has one PRD, so they fold into one artifact. */
  prds: { version: number; status: string; origin: Origin }[];
  stories: OriginRow[];
}): OriginMetrics {
  const byKind = [
    { kind: "requirements" as const, ...tally(input.requirements) },
    {
      kind: "prd" as const,
      ...tally(input.prds.map((p) => ({ ...p, code: "PRD" }))),
    },
    { kind: "stories" as const, ...tally(input.stories) },
  ];
  const sum = (field: keyof OriginTally) =>
    byKind.reduce((n, k) => n + ((k[field] as number | null) ?? 0), 0);

  const aiProposed = sum("aiProposed");
  const aiApproved = sum("aiApproved");
  const aiRejected = sum("aiRejected");
  const humanWritten = sum("humanWritten");
  const approvalRate = rate(aiApproved, aiApproved + aiRejected);
  return {
    byKind,
    total: {
      aiProposed,
      aiApproved,
      aiRejected,
      aiPending: sum("aiPending"),
      aiEdited: sum("aiEdited"),
      aiTakenAsIs: sum("aiTakenAsIs"),
      humanWritten,
      approvalRate,
      target: ORIGIN_APPROVAL_TARGET,
      meetsTarget: approvalRate === null ? null : approvalRate >= ORIGIN_APPROVAL_TARGET,
    },
    humanShare: rate(humanWritten, aiProposed + humanWritten),
  };
}

/**
 * The project's metrics. `getProject` first, so another workspace's id is a 404 rather than a
 * project that reads as empty — the repositories are workspace-scoped, so without it the answer
 * would be a tidy page of zeroes.
 *
 * Any member may read this: it is a count of what the team decided, not a way to change anything.
 */
export async function getOriginMetrics(
  ctx: WorkspaceContext,
  projectId: string,
): Promise<OriginMetrics> {
  await getProject(ctx, projectId);
  const [requirements, prds, rows] = await Promise.all([
    // Every version, not just the current one: the counting rules above read the FIRST version to
    // decide who proposed an artifact, and a change request writes its new version with origin
    // "human" (PF-120). Handed only current versions, an AI requirement a person later refined
    // counted as human-written and left the denominator.
    requirementRepository.listVersions(ctx, projectId),
    prdRepository.listByProject(ctx, projectId),
    backlogRepository.load(ctx, projectId),
  ]);
  return originMetrics({ requirements, prds, stories: rows.stories });
}
