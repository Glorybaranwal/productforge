import { MANAGER_ROLES, requireRole } from "@/src/lib/auth";
import { AppError, parseOrThrow } from "@/src/lib/errors";
import { newId, nowIso } from "@/src/lib/ids";
import { recordAudit } from "@/src/modules/audit/service";
import { loadBacklog, type BacklogContext } from "@/src/modules/stories/state";
import type { WorkspaceContext } from "@/src/modules/workspaces/schema";

import { buildBoard, type SprintBoard } from "./board";
import { autoGoal } from "./goals";
import { sprintRepository, type PlanRows } from "./repository";
import {
  nextMonday,
  SprintMove,
  SprintSettingsInput,
  SprintUpdate,
  suggestedVelocity,
  type Sprint,
  type SprintSettings,
} from "./schema";

export type SprintStatus = {
  state: "locked" | "ready" | "planned";
  sprints: number;
  points: number;
  end: string | null;
  warnings: number;
};

export async function load(
  ctx: WorkspaceContext,
  projectId: string,
): Promise<{ b: BacklogContext; rows: PlanRows }> {
  const b = await loadBacklog(ctx, projectId);
  return { b, rows: await sprintRepository.load(ctx, projectId) };
}

export async function audit(
  ctx: WorkspaceContext,
  projectId: string,
  action: string,
  diff: Record<string, unknown>,
) {
  await recordAudit(ctx, { entityType: "project", entityId: projectId, action, diff });
}

/** Re-writes the goals the planner owns (autoGoal) after stories move. Shared with closeout.ts. */
export async function refreshAutoGoals(
  ctx: WorkspaceContext,
  projectId: string,
): Promise<SprintBoard> {
  const { b, rows } = await load(ctx, projectId);
  const board = buildBoard(b, rows, b.project);
  for (const sp of board.sprints) {
    const goal = autoGoal(sp.stories);
    if (sp.autoGoal && sp.goal !== goal) {
      await sprintRepository.updateSprint(ctx, sp.id, { goal, updatedAt: nowIso() });
      sp.goal = goal;
    }
  }
  return board;
}

/** Planning or placing the first story by hand saves the suggested settings the board showed. */
export async function ensureSettings(
  ctx: WorkspaceContext,
  b: BacklogContext,
  rows: PlanRows,
): Promise<SprintSettings> {
  if (rows.settings) return rows.settings;
  const now = nowIso();
  const settings: SprintSettings = {
    workspaceId: ctx.workspace.id,
    projectId: b.project.id,
    velocity: suggestedVelocity(b.project.teamSize, b.project.sprintLengthDays),
    startDate: nextMonday(now.slice(0, 10)),
    updatedAt: now,
  };
  await sprintRepository.saveSettings(ctx, settings, null);
  return settings;
}

export async function getSprintBoard(
  ctx: WorkspaceContext,
  projectId: string,
): Promise<SprintBoard> {
  const { b, rows } = await load(ctx, projectId);
  return buildBoard(b, rows, b.project);
}

export function summarizeSprints(board: SprintBoard): SprintStatus {
  return {
    state: !board.ready ? "locked" : board.forecast.sprints ? "planned" : "ready",
    sprints: board.forecast.sprints,
    points: board.forecast.points,
    end: board.forecast.end,
    warnings: board.warnings.length,
  };
}

export async function getSprintStatus(
  ctx: WorkspaceContext,
  projectId: string,
): Promise<SprintStatus> {
  return summarizeSprints(await getSprintBoard(ctx, projectId));
}

/** Velocity and the first sprint's start date (PF-051). */
export async function saveSprintSettings(
  ctx: WorkspaceContext,
  projectId: string,
  input: unknown,
): Promise<SprintBoard> {
  requireRole(ctx.role, MANAGER_ROLES, "change sprint settings");
  const value = parseOrThrow(SprintSettingsInput, input);
  const { rows } = await load(ctx, projectId);
  const before = rows.settings;
  const row: SprintSettings = {
    workspaceId: ctx.workspace.id,
    projectId,
    velocity: value.velocity,
    startDate: value.startDate,
    updatedAt: nowIso(),
  };
  const changedVelocity =
    before && before.velocity !== row.velocity ? { from: before.velocity } : null;
  await sprintRepository.saveSettings(ctx, row, changedVelocity);
  await audit(ctx, projectId, "sprints.settings_updated", {
    velocity: { from: before?.velocity ?? null, to: row.velocity },
    startDate: { from: before?.startDate ?? null, to: row.startDate },
  });
  return getSprintBoard(ctx, projectId);
}

/** Drag-and-drop / "Move to" (PF-052). The move is pinned; the board flags any problem it causes. */
export async function moveStoryToSprint(
  ctx: WorkspaceContext,
  projectId: string,
  input: unknown,
): Promise<SprintBoard> {
  requireRole(ctx.role, MANAGER_ROLES, "move stories between sprints");
  const move = parseOrThrow(SprintMove, input);
  const { b, rows } = await load(ctx, projectId);
  const story = b.current.find((s) => s.code === move.storyCode);
  if (!story) throw new AppError("NOT_FOUND", `${move.storyCode} isn't in this backlog`);
  const from = rows.items.find((i) => i.storyCode === story.code)?.sprintNumber ?? null;
  if (move.sprintNumber === from) return getSprintBoard(ctx, projectId);
  // Neither end of the move may be a closed sprint: taking a story out would contradict the points
  // that sprint recorded, and putting one in would claim work the team never did (PF-055).
  const closedSprint = (n: number | null) =>
    n === null ? null : (rows.sprints.find((s) => s.number === n && s.closedAt !== null) ?? null);
  const shut = closedSprint(from) ?? closedSprint(move.sprintNumber);
  if (shut) throw new AppError("CONFLICT", `Sprint ${shut.number} is closed`);
  let target: Sprint | null = null;
  let create: Sprint | null = null;
  if (move.sprintNumber !== null) {
    if (story.status !== "APPROVED") {
      throw new AppError(
        "CONFLICT",
        `Only approved stories go in a sprint — approve ${story.code} first`,
      );
    }
    const last = rows.sprints.at(-1)?.number ?? 0;
    target = rows.sprints.find((s) => s.number === move.sprintNumber) ?? null;
    if (!target && move.sprintNumber === last + 1) {
      const now = nowIso();
      create = {
        id: newId(),
        workspaceId: ctx.workspace.id,
        projectId,
        number: last + 1,
        goal: "",
        autoGoal: true,
        closedAt: null,
        completedPoints: null,
        capacityPoints: (await ensureSettings(ctx, b, rows)).velocity,
        createdAt: now,
        updatedAt: now,
      };
      target = create;
    }
    if (!target) throw new AppError("VALIDATION_ERROR", `There's no sprint ${move.sprintNumber}`);
  }
  await sprintRepository.moveStory(ctx, projectId, story.code, target, create, nowIso());
  await audit(ctx, projectId, "sprint.story_moved", {
    story: { from: null, to: story.code },
    sprint: { from, to: move.sprintNumber },
  });
  return refreshAutoGoals(ctx, projectId);
}

/** Sprint goal and capacity (lower it for holidays). Clearing the goal hands it back to the planner. */
export async function updateSprint(
  ctx: WorkspaceContext,
  sprintId: string,
  input: unknown,
): Promise<SprintBoard> {
  requireRole(ctx.role, MANAGER_ROLES, "edit sprints");
  const patch = parseOrThrow(SprintUpdate, input);
  const sprint = await sprintRepository.findSprint(ctx, sprintId);
  if (!sprint) throw new AppError("NOT_FOUND", "Sprint not found");
  const next: Partial<Sprint> = { updatedAt: nowIso() };
  const diff: Record<string, unknown> = { sprint: { from: null, to: sprint.number } };
  if (patch.goal !== undefined && patch.goal !== sprint.goal) {
    next.goal = patch.goal;
    next.autoGoal = patch.goal === "";
    diff.goal = { from: sprint.goal, to: patch.goal };
  }
  if (patch.capacityPoints !== undefined && patch.capacityPoints !== sprint.capacityPoints) {
    next.capacityPoints = patch.capacityPoints;
    diff.capacity = { from: sprint.capacityPoints, to: patch.capacityPoints };
  }
  if (Object.keys(diff).length > 1) {
    await sprintRepository.updateSprint(ctx, sprintId, next);
    await audit(ctx, sprint.projectId, "sprint.updated", diff);
  }
  return refreshAutoGoals(ctx, sprint.projectId);
}

export * from "./closeout";
export * from "./replan";
