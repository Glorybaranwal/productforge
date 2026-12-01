/**
 * PF-101 — SEC-17: the traceability and coverage queries across two workspaces.
 *
 * Traceability is the one read that walks the whole project at once — requirements, PRD, stories,
 * criteria, tasks, change reviews — so it is the widest thing a neighbouring workspace could pull.
 * A score or a gap count leaks as surely as a row does, and an export that is refused must leave
 * no trail saying it happened.
 *
 * The control cases matter as much as the attacks: an empty result only means "scoped" if the
 * same call returns something for someone who is allowed it (PF-091's lesson).
 */
import { beforeEach, describe, expect, it } from "vitest";

import { AppError } from "@/src/lib/errors";
import { impactRepository } from "@/src/modules/impact/repository";
import { prdRepository } from "@/src/modules/prd/repository";
import { seedDemoProject } from "@/src/modules/projects/demo-seed";
import { requirementRepository } from "@/src/modules/requirements/repository";
import { backlogRepository } from "@/src/modules/stories/repository";
import { listExports } from "@/src/modules/exports/record";
import {
  exportTraceabilityCsv,
  getTraceability,
  getTraceabilityStatus,
} from "@/src/modules/traceability/service";
import type { WorkspaceContext } from "@/src/modules/workspaces/schema";
import { makeContext, resetDb } from "@/tests/helpers/context";

async function refusal(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (e) {
    if (e instanceof AppError) return e;
    throw e;
  }
  throw new Error("expected a refusal, the call returned");
}

let owner: WorkspaceContext;
let neighbour: WorkspaceContext;
let projectId: string;

beforeEach(async () => {
  resetDb();
  owner = await makeContext();
  neighbour = await makeContext();
  ({ projectId } = await seedDemoProject(owner));
});

describe("PF-101: traceability respects the workspace boundary (SEC-17)", () => {
  it("control — the owner sees a real matrix, so an empty one below means something", async () => {
    const trace = await getTraceability(owner, projectId);
    expect(trace.requirements.length).toBeGreaterThan(0);
    expect(trace.stories.length).toBeGreaterThan(0);
    expect(trace.score).not.toBeNull();
    expect(owner.workspace.id).not.toBe(neighbour.workspace.id);
  });

  it("control — a QA member of the same workspace still reads it, so the refusals are about the workspace and not the role", async () => {
    const qa: WorkspaceContext = { ...owner, role: "qa" };
    expect((await getTraceability(qa, projectId)).requirements.length).toBeGreaterThan(0);
  });

  it("the matrix is refused to the neighbouring workspace", async () => {
    expect((await refusal(getTraceability(neighbour, projectId))).code).toBe("NOT_FOUND");
  });

  it("the coverage score and gap count are refused too — a number is a leak", async () => {
    expect((await refusal(getTraceabilityStatus(neighbour, projectId))).code).toBe("NOT_FOUND");
  });

  it("the CSV export is refused, and writes no export record in either workspace", async () => {
    expect((await refusal(exportTraceabilityCsv(neighbour, projectId))).code).toBe("NOT_FOUND");
    expect(await listExports(owner, projectId)).toHaveLength(0);
    expect(await listExports(neighbour, projectId)).toHaveLength(0);

    // "Nothing was logged" is worth nothing unless a real export does log, in this workspace,
    // through this same reader. One export by the owner, and the trail names the owner.
    await exportTraceabilityCsv(owner, projectId);
    const logged = await listExports(owner, projectId);
    expect(logged).toHaveLength(1);
    expect(logged[0]!.actor).toBe(owner.session.name);
    expect(await listExports(neighbour, projectId)).toHaveLength(0);
  });

  it("every repository the matrix reads is scoped on its own, not only behind getProject", async () => {
    // Defence in depth: loadBacklog calls getProject first, which masks an unscoped repository.
    // A later caller that skips that guard would leak, so each one is probed directly.
    expect(await prdRepository.listByProject(neighbour, projectId)).toHaveLength(0);
    expect(await requirementRepository.listByProject(neighbour, projectId)).toHaveLength(0);

    const rows = await backlogRepository.load(neighbour, projectId);
    expect([...rows.epics, ...rows.stories, ...rows.criteria, ...rows.tasks]).toHaveLength(0);

    const changes = await impactRepository.load(neighbour, projectId);
    expect([...changes.changes, ...changes.reviews]).toHaveLength(0);

    // The same four, for the owner, are not empty — otherwise the four above prove nothing.
    expect(await prdRepository.listByProject(owner, projectId)).not.toHaveLength(0);
    expect(await requirementRepository.listByProject(owner, projectId)).not.toHaveLength(0);
    expect((await backlogRepository.load(owner, projectId)).stories).not.toHaveLength(0);
  });
});
