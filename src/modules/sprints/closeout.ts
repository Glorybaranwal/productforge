/**
 * Closing a sprint and measuring velocity from what was finished (PF-055).
 *
 * Split out of service.ts to keep that file under the 300-line rule; `service.ts` re-exports these,
 * so routes still call the one entry point. Imports go one way only -- closeout depends on service,
 * never the reverse -- so there is no import cycle.
 */
import { MANAGER_ROLES, requireRole } from "@/src/lib/auth";
import { AppError, parseOrThrow } from "@/src/lib/errors";
import { newId, nowIso } from "@/src/lib/ids";
import { loadBacklog } from "@/src/modules/stories/state";
import type { WorkspaceContext } from "@/src/modules/workspaces/schema";

import type { SprintBoard } from "./board";
import { sprintRepository } from "./repository";
import { measuredVelocity, SprintClose, suggestedVelocity, type SprintItem } from "./schema";
import { audit, ensureSettings, refreshAutoGoals } from "./service";

/**
 * The velocity to offer the PM (PF-055): what the team has actually finished, once any sprint has
 * been closed, and the 5-points-per-person starting rule until then (ADR-017). The starting rule
 * is a guess that only ever gets less true; a measurement replaces it as soon as one exists.
 */
export async function velocitySuggestion(
  ctx: WorkspaceContext,
  projectId: string,
): Promise<{ points: number; measured: boolean; fromSprints: number }> {
  const b = await loadBacklog(ctx, projectId);
  const rows = await sprintRepository.load(ctx, projectId);
  const closed = rows.sprints.filter((s) => s.closedAt !== null);
  const measured = measuredVelocity(rows.sprints);
  return measured === null
    ? {
        points: suggestedVelocity(b.project.teamSize, b.project.sprintLengthDays),
        measured: false,
        fromSprints: 0,
      }
    : { points: measured, measured: true, fromSprints: Math.min(closed.length, 3) };
}

/**
 * Closes a sprint (PF-055): records what was finished, and carries the rest into the next one at
 * the top, where the team will pick them up first.
 *
 * Delivery is not a status this app tracks, so the finished set is told to us rather than
 * inferred. Carried stories are pinned: the team decided they come next, and a re-plan must not
 * quietly scatter them. The whole plan is rewritten in one transaction, so a close either lands
 * completely or not at all -- a half-carried sprint would lose work.
 */
export async function closeSprint(
  ctx: WorkspaceContext,
  sprintId: string,
  input: unknown,
): Promise<SprintBoard> {
  requireRole(ctx.role, MANAGER_ROLES, "close sprints");
  const { doneStoryCodes } = parseOrThrow(SprintClose, input);
  const sprint = await sprintRepository.findSprint(ctx, sprintId);
  if (!sprint) throw new AppError("NOT_FOUND", "Sprint not found");
  if (sprint.closedAt) throw new AppError("CONFLICT", `Sprint ${sprint.number} is already closed`);

  const projectId = sprint.projectId;
  const b = await loadBacklog(ctx, projectId);
  const rows = await sprintRepository.load(ctx, projectId);
  const now = nowIso();

  const inSprint = rows.items
    .filter((i) => i.sprintNumber === sprint.number)
    .sort((a, c) => a.position - c.position);
  const present = new Set(inSprint.map((i) => i.storyCode));
  const strays = doneStoryCodes.filter((code) => !present.has(code));
  if (strays.length) {
    throw new AppError("VALIDATION_ERROR", `Not in sprint ${sprint.number}: ${strays.join(", ")}`, {
      doneStoryCodes: `Only stories planned into sprint ${sprint.number} can be marked done`,
    });
  }

  const done = new Set(doneStoryCodes);
  const points = new Map(b.current.map((story) => [story.code, story.storyPoints ?? 0]));
  const completedPoints = doneStoryCodes.reduce((sum, code) => sum + (points.get(code) ?? 0), 0);
  const carried = inSprint.filter((i) => !done.has(i.storyCode));
  const nextNumber = sprint.number + 1;

  // The next sprint has to exist to carry anything into it.
  const { velocity } = await ensureSettings(ctx, b, rows);
  let sprints = rows.sprints.map((s) =>
    s.number === sprint.number ? { ...s, closedAt: now, completedPoints, updatedAt: now } : s,
  );
  if (carried.length && !sprints.some((s) => s.number === nextNumber)) {
    sprints = [
      ...sprints,
      {
        id: newId(),
        workspaceId: ctx.workspace.id,
        projectId,
        number: nextNumber,
        goal: "",
        autoGoal: true,
        capacityPoints: velocity,
        closedAt: null,
        completedPoints: null,
        createdAt: now,
        updatedAt: now,
      },
    ];
  }

  // Carried stories take the top of the next sprint; whatever was already there follows them.
  const carriedCodes = new Set(carried.map((i) => i.storyCode));
  const following = rows.items
    .filter((i) => i.sprintNumber === nextNumber && !carriedCodes.has(i.storyCode))
    .sort((a, c) => a.position - c.position);
  const reordered: SprintItem[] = [
    ...carried.map((i, at) => ({
      ...i,
      sprintNumber: nextNumber,
      position: at,
      pinned: true,
      reason: `Carried over from sprint ${sprint.number}`,
      updatedAt: now,
    })),
    ...following.map((i, at) => ({ ...i, position: carried.length + at, updatedAt: now })),
  ];
  const untouched = rows.items.filter(
    (i) => i.sprintNumber !== sprint.number && i.sprintNumber !== nextNumber,
  );
  const kept = inSprint.filter((i) => done.has(i.storyCode));

  await sprintRepository.replacePlan(ctx, projectId, sprints, [
    ...untouched,
    ...kept,
    ...reordered,
  ]);
  await audit(ctx, projectId, "sprint.closed", {
    sprint: { from: null, to: sprint.number },
    completedPoints: { from: null, to: completedPoints },
    done: { from: null, to: doneStoryCodes.length },
    carriedOver: { from: null, to: carried.length },
  });
  return refreshAutoGoals(ctx, projectId);
}
