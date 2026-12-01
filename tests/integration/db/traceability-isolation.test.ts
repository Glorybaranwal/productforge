/**
 * PF-101 — SEC-17 where it actually matters: the traceability and coverage reads under real
 * Postgres row-level security, on PGlite with the real migrations, across two workspaces.
 *
 * The in-memory suite (tests/integration/traceability/cross-workspace.test.ts) proves the service
 * layer refuses. That is the smaller half: in production the boundary is RLS, and a read that the
 * service happened to guard is not the same as a read the database would refuse. Ben owns a
 * different workspace, so every call here is one his session is genuinely allowed to make — only
 * the data belongs to Ana.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { setLLMClient } from "@/src/ai/llm-client";
import type { DbSession } from "@/src/db/client";
import { setUserRunner, type UserRunner } from "@/src/db/scope";
import type { Session } from "@/src/lib/auth";
import { AppError } from "@/src/lib/errors";
import { listExports } from "@/src/modules/exports/record";
import { impactRepository } from "@/src/modules/impact/repository";
import { approvePrd, generatePrd, getPrdState } from "@/src/modules/prd/service";
import { prdRepository } from "@/src/modules/prd/repository";
import {
  confirmRequirements,
  getDiscoveryState,
  runDiscovery,
} from "@/src/modules/requirements/discovery-service";
import { requirementRepository } from "@/src/modules/requirements/repository";
import { resolveQuestion } from "@/src/modules/requirements/service";
import { addSource } from "@/src/modules/sources/service";
import { backlogRepository } from "@/src/modules/stories/repository";
import {
  exportTraceabilityCsv,
  getTraceability,
  getTraceabilityStatus,
} from "@/src/modules/traceability/service";
import type { WorkspaceContext } from "@/src/modules/workspaces/schema";
import { ensureWorkspace } from "@/src/modules/workspaces/service";
import { BRIEF } from "@/tests/helpers/discovery";

import { createRlsDb, PROJECT, type RlsHarness, USERS } from "./rls-harness";

let h: RlsHarness;
let ana: WorkspaceContext;
let ben: WorkspaceContext;
const alpha = PROJECT.alpha;
const person = (userId: string, name: string): Session => ({
  userId,
  name,
  email: `${name.toLowerCase()}@example.com`,
});

async function refusal(work: Promise<unknown>): Promise<AppError> {
  try {
    await work;
  } catch (e) {
    if (e instanceof AppError) return e;
    throw e;
  }
  throw new Error("expected a refusal, the call returned");
}

beforeAll(async () => {
  h = await createRlsDb();
  const runner = (session: DbSession, fn: never) => h.as(session.userId, fn);
  setUserRunner(runner as unknown as UserRunner);
  setLLMClient(undefined); // demo engine: no network
  vi.stubEnv("DATA_DRIVER", "postgres");
  vi.stubEnv("AUTH_DRIVER", "supabase");
  ana = await ensureWorkspace(person(USERS.ana, "Ana"));
  ben = await ensureWorkspace(person(USERS.ben, "Ben"));
  // Enough of Ana's project for the matrix to have something in it: Gate 1, then Gate 2.
  await addSource(ana, alpha, { name: "Kickoff notes", text: BRIEF });
  await runDiscovery(ana, alpha, null);
  for (const q of (await getDiscoveryState(ana, alpha)).questions)
    await resolveQuestion(ana, q.id, { state: "skipped" });
  await confirmRequirements(ana, alpha);
  await generatePrd(ana, alpha, null);
  await approvePrd(ana, (await getPrdState(ana, alpha)).versions[0]!.id);
}, 150_000);

afterAll(async () => {
  setUserRunner(null);
  vi.unstubAllEnvs();
  await h?.pg.close();
});

beforeEach(() => {
  vi.stubEnv("DATA_DRIVER", "postgres");
  vi.stubEnv("AUTH_DRIVER", "supabase");
});

describe("PF-101: traceability under RLS, across two workspaces (SEC-17)", () => {
  it("control — Ana's matrix is real, so an empty one for Ben means something", async () => {
    const trace = await getTraceability(ana, alpha);
    expect(trace.requirements.length).toBeGreaterThan(0);
    expect(trace.gate1Passed).toBe(true);
    expect(ana.workspace.id).not.toBe(ben.workspace.id);
  });

  it("Ben cannot read the matrix", async () => {
    expect((await refusal(getTraceability(ben, alpha))).code).toBe("NOT_FOUND");
  });

  it("Ben cannot read the coverage score or the gap count — a number is a leak", async () => {
    expect((await refusal(getTraceabilityStatus(ben, alpha))).code).toBe("NOT_FOUND");
  });

  it("Ben's export is refused and leaves no trail in Ana's audit log", async () => {
    expect((await refusal(exportTraceabilityCsv(ben, alpha))).code).toBe("NOT_FOUND");
    expect(await listExports(ana, alpha)).toHaveLength(0);

    // The absence above counts only because a real export does appear, through this same reader.
    await exportTraceabilityCsv(ana, alpha);
    const logged = await listExports(ana, alpha);
    expect(logged).toHaveLength(1);
    expect(logged[0]!.actor).toBe("Ana");
  });

  it("the database itself returns nothing to Ben, table by table", async () => {
    // Not behind getProject: these run under Ben's own RLS session against Ana's project id.
    expect(await prdRepository.listByProject(ben, alpha)).toHaveLength(0);
    expect(await requirementRepository.listByProject(ben, alpha)).toHaveLength(0);
    const rows = await backlogRepository.load(ben, alpha);
    expect([...rows.epics, ...rows.stories, ...rows.criteria, ...rows.tasks]).toHaveLength(0);
    const changes = await impactRepository.load(ben, alpha);
    expect([...changes.changes, ...changes.reviews]).toHaveLength(0);

    // Same calls, same project id, Ana's session: not empty. Otherwise the four above prove nothing.
    expect(await prdRepository.listByProject(ana, alpha)).not.toHaveLength(0);
    expect(await requirementRepository.listByProject(ana, alpha)).not.toHaveLength(0);
  });
});
