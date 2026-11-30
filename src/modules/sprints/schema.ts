import { z } from "zod";

const IsoDate = z.iso.date({ error: "Use a date like 2026-11-23" });

/** Planning settings per project (PF-051). One row per project. */
export const SprintSettings = z.object({
  workspaceId: z.uuid(),
  projectId: z.uuid(),
  /** Points the team plans per sprint (its velocity). */
  velocity: z.number().int().min(1).max(500),
  /** First day of sprint 1 (YYYY-MM-DD). */
  startDate: IsoDate,
  updatedAt: z.iso.datetime(),
});
export type SprintSettings = z.infer<typeof SprintSettings>;

export const SprintSettingsInput = z.object({
  velocity: z.coerce
    .number({ error: "Enter the points your team finishes per sprint" })
    .int("Use a whole number")
    .min(1, "At least 1 point")
    .max(500, "500 points at most"),
  startDate: IsoDate,
});

export const Sprint = z.object({
  id: z.uuid(),
  workspaceId: z.uuid(),
  projectId: z.uuid(),
  number: z.number().int().positive(),
  goal: z.string().max(300),
  /** The goal was written by the planner; re-planning may rewrite it. Editing it makes it the PM's. */
  autoGoal: z.boolean(),
  /** Capacity for this sprint; starts at the velocity, lower it for holidays. */
  capacityPoints: z.number().int().min(0).max(500),
  /** When the PM closed it (PF-055). Null while it is open; a closed sprint is history. */
  closedAt: z.iso.datetime().nullable(),
  /** Points finished, recorded at close. Null while open; the two always move together. */
  completedPoints: z.number().int().min(0).nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Sprint = z.infer<typeof Sprint>;

/**
 * Closing a sprint (PF-055). The PM says which of its stories were finished; the rest carry over.
 * Delivery is not a status this app tracks -- a story is DRAFT, APPROVED or REJECTED, which is
 * about authorship, not about whether the team shipped it -- so the finished set has to be told to
 * us rather than inferred.
 */
export const SprintClose = z.object({
  doneStoryCodes: z
    .array(z.string().regex(/^US-\d{3,}$/, "Unknown story"))
    .max(500, "That is more stories than a sprint can hold")
    .default([])
    .transform((codes) => [...new Set(codes)]),
});

/**
 * The velocity to offer the PM (PF-055): what the team has actually finished once any sprint has
 * been closed, and the 5-points-per-person starting rule until then (ADR-017). The starting rule is
 * a guess that only ever gets less true; a measurement replaces it as soon as one exists.
 *
 * Pure, and takes the sprint rows the caller already has, so the board does not pay for a second
 * query to show the same number the service computes.
 */
export function velocityFor(
  sprints: Pick<Sprint, "number" | "closedAt" | "completedPoints">[],
  teamSize: number,
  sprintLengthDays: number,
): { points: number; measured: boolean; fromSprints: number } {
  const measured = measuredVelocity(sprints);
  // A window that finished nothing measures zero, and zero is not a capacity: offering it (or the
  // 1 it used to be clamped to) would plan nothing into every sprint that followed. Until some
  // closed sprint has delivered something, the starting rule is still the better guess (PF-091).
  if (measured === null || measured < 1) {
    return {
      points: suggestedVelocity(teamSize, sprintLengthDays),
      measured: false,
      fromSprints: 0,
    };
  }
  const counted = sprints.filter((s) => s.closedAt !== null && s.completedPoints !== null).length;
  return { points: measured, measured: true, fromSprints: Math.min(counted, VELOCITY_WINDOW) };
}

export const SprintUpdate = z
  .object({
    goal: z.string().trim().max(300, "Keep the goal under 300 characters").optional(),
    capacityPoints: z.coerce.number().int("Use a whole number").min(0).max(500).optional(),
  })
  .refine((v) => v.goal !== undefined || v.capacityPoints !== undefined, "Nothing to update");

/**
 * A story's place in the plan, by story code so it survives new versions. Approved stories are
 * never changed to record this (ADR-006, ADR-017).
 */
export const SprintItem = z.object({
  workspaceId: z.uuid(),
  projectId: z.uuid(),
  storyCode: z.string().regex(/^US-\d{3,}$/),
  sprintNumber: z.number().int().positive(),
  position: z.number().int().nonnegative(),
  /** Placed by a person; re-planning keeps it where it is. */
  pinned: z.boolean(),
  /** Why the planner put it here ("Must; after US-001"). */
  reason: z.string().max(300),
  updatedAt: z.iso.datetime(),
});
export type SprintItem = z.infer<typeof SprintItem>;

export const SprintMove = z.object({
  storyCode: z.string().regex(/^US-\d{3,}$/, "Unknown story"),
  /** null = back to "not planned". */
  sprintNumber: z.number().int().positive().max(52).nullable(),
});

export const PlanRequest = z.object({
  /** Keep stories people placed by hand (default) or plan everything from scratch. */
  keepPinned: z.boolean().default(true),
});

// ---------- Dates ----------

const DAY = 86_400_000;
const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const toIso = (d: Date) => d.toISOString().slice(0, 10);

/** Sprint n runs from start + (n−1)·length; it ends the day before the next one, or on Friday if that's a weekend. */
export function sprintDates(
  startDate: string,
  lengthDays: number,
  number: number,
): { start: string; end: string } {
  const start = new Date(toDate(startDate).getTime() + (number - 1) * lengthDays * DAY);
  let end = new Date(start.getTime() + (lengthDays - 1) * DAY);
  while (end.getUTCDay() === 0 || end.getUTCDay() === 6) end = new Date(end.getTime() - DAY);
  return { start: toIso(start), end: toIso(end) };
}

/** The next Monday after `today` (YYYY-MM-DD): a sensible default for sprint 1. */
export function nextMonday(today: string): string {
  const d = toDate(today);
  const add = (8 - d.getUTCDay()) % 7 || 7;
  return toIso(new Date(d.getTime() + add * DAY));
}

/** "23 Nov" / "23 Nov 2026" for display; UTC so it never shifts a day. */
export function formatDay(iso: string, withYear = false): string {
  return toDate(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}

/**
 * Starting velocity before the team has history: 5 points per person per two-week sprint,
 * scaled to the sprint length. Replace it with the real number after a sprint or two.
 */
export function suggestedVelocity(teamSize: number, sprintLengthDays: number): number {
  return Math.max(1, Math.round(teamSize * 5 * (sprintLengthDays / 14)));
}

/** How many closed sprints the measured velocity averages over. */
export const VELOCITY_WINDOW = 3;

/**
 * Velocity from what the team actually finished (PF-055): the mean of the last `VELOCITY_WINDOW`
 * closed sprints, rounded. Null until at least one sprint has been closed, which is when the
 * caller falls back to `suggestedVelocity`'s starting rule.
 *
 * Takes the sprints in any order and picks the highest-numbered closed ones, so a caller does not
 * have to sort first. A closed sprint that finished nothing counts as a zero: a bad sprint is
 * evidence about the team's pace too, and dropping it would flatter the average. The result can
 * therefore be zero, which `velocityFor` treats as no usable measurement rather than a capacity.
 */
export function measuredVelocity(
  sprints: Pick<Sprint, "number" | "closedAt" | "completedPoints">[],
): number | null {
  const closed = sprints
    .filter((s) => s.closedAt !== null && s.completedPoints !== null)
    .sort((a, b) => b.number - a.number)
    .slice(0, VELOCITY_WINDOW);
  if (!closed.length) return null;
  const total = closed.reduce((sum, s) => sum + (s.completedPoints ?? 0), 0);
  return Math.round(total / closed.length);
}
