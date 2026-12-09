/**
 * Planning and re-planning a project's sprints (PF-051, PF-052).
 *
 * Split out of service.ts to keep that file under the 300-line rule (CLAUDE.md §8); `service.ts`
 * re-exports this, so routes still call the one entry point. Imports go one way only -- replan
 * depends on service, never the reverse -- so there is no import cycle.
 */
import { MANAGER_ROLES, requireRole } from "@/src/lib/auth";
import { AppError, parseOrThrow } from "@/src/lib/errors";
import { newId, nowIso } from "@/src/lib/ids";
import type { WorkspaceContext } from "@/src/modules/workspaces/schema";

import { planStories, type SprintBoard } from "./board";
import { planSprints } from "./planner";
import { sprintRepository } from "./repository";
import { PlanRequest, type Sprint, type SprintItem } from "./schema";
import { audit, ensureSettings, load, refreshAutoGoals } from "./service";

/** Automatic plan (PF-052): dependencies first, never over capacity, Must → Should → Could. */
export async function planProjectSprints(
  ctx: WorkspaceContext,
  projectId: string,
  input: unknown,
): Promise<SprintBoard> {
  requireRole(ctx.role, MANAGER_ROLES, "plan sprints");
  const { keepPinned } = parseOrThrow(PlanRequest, input ?? {});
  const { b, rows } = await load(ctx, projectId);
  const { plannable, unplannable } = planStories(b);
  if (!plannable.length) {
    throw new AppError("CONFLICT", "Approve at least one story before planning sprints");
  }
  const now = nowIso();
  const { velocity } = await ensureSettings(ctx, b, rows);
  const existing = new Map(rows.sprints.map((s) => [s.number, s]));
  const codes = new Set(plannable.map((s) => s.code));
  // Closed sprints are history (PF-055): their stories are fixed wherever `keepPinned` stands, and
  // the planner is told not to allocate into them, so a re-plan can't reshuffle what was delivered.
  const closedNumbers = new Set(
    rows.sprints.filter((s) => s.closedAt !== null).map((s) => s.number),
  );
  const delivered = new Map(
    rows.items
      .filter((i) => closedNumbers.has(i.sprintNumber) && codes.has(i.storyCode))
      .map((i) => [i.storyCode, i.sprintNumber]),
  );
  const pinned = new Map(
    keepPinned
      ? rows.items
          .filter((i) => i.pinned && codes.has(i.storyCode) && !delivered.has(i.storyCode))
          .map((i) => [i.storyCode, i.sprintNumber])
      : [],
  );
  const result = planSprints(plannable, {
    capacity: (n) => existing.get(n)?.capacityPoints ?? velocity,
    pinned,
    unplannable,
    delivered,
    closed: closedNumbers,
  });

  // Sprints 1..last used; a later sprint the PM customised (goal or capacity) is kept too.
  const customised = rows.sprints
    .filter((s) => !s.autoGoal || s.capacityPoints !== velocity)
    .map((s) => s.number);
  const last = Math.max(0, ...result.placements.map((p) => p.sprint), ...customised);
  // The rows of a closed sprint carry over untouched -- same positions, same reasons.
  const items: SprintItem[] = rows.items.filter((i) => closedNumbers.has(i.sprintNumber));
  const position = new Map<number, number>();
  for (const p of result.placements) {
    if (closedNumbers.has(p.sprint)) continue;
    const at = position.get(p.sprint) ?? 0;
    position.set(p.sprint, at + 1);
    items.push({
      workspaceId: ctx.workspace.id,
      projectId,
      storyCode: p.code,
      sprintNumber: p.sprint,
      position: at,
      pinned: pinned.has(p.code),
      reason: p.reason,
      updatedAt: now,
    });
  }
  const sprints: Sprint[] = Array.from({ length: last }, (_, i) => {
    const old = existing.get(i + 1);
    return old
      ? { ...old, updatedAt: now }
      : {
          id: newId(),
          workspaceId: ctx.workspace.id,
          projectId,
          number: i + 1,
          goal: "",
          autoGoal: true,
          closedAt: null,
          completedPoints: null,
          capacityPoints: velocity,
          createdAt: now,
          updatedAt: now,
        };
  });
  await sprintRepository.replacePlan(ctx, projectId, sprints, items);
  await audit(ctx, projectId, "sprints.planned", {
    sprints: {
      from: rows.sprints.length || null,
      to: Math.max(0, ...result.placements.map((p) => p.sprint)),
    },
    stories: { from: null, to: items.length },
    unplanned: { from: null, to: result.unplanned.length },
    keptByHand: { from: null, to: pinned.size },
  });
  return refreshAutoGoals(ctx, projectId);
}
