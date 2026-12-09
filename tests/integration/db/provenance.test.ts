/**
 * PF-103 — CLAUDE.md §7.3 in the database: "every generated row carries workspace_id, status,
 * evidence, origin, agent_run_id".
 *
 * The service layer fills these in. The question here is what the database would accept from a
 * route that forgets one — a new code path, a bulk import, a repair script — because that is the
 * difference between an invariant and a habit. Every insert below is one a member of the
 * workspace is genuinely allowed to make; only the provenance is wrong.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setLLMClient } from "@/src/ai/llm-client";
import type { DbSession } from "@/src/db/client";
import { stories } from "@/src/db/schema";
import { setUserRunner, type UserRunner } from "@/src/db/scope";
import type { Session } from "@/src/lib/auth";
import { approvePrd, generatePrd, getPrdState } from "@/src/modules/prd/service";
import {
  confirmRequirements,
  getDiscoveryState,
  runDiscovery,
} from "@/src/modules/requirements/discovery-service";
import { resolveQuestion } from "@/src/modules/requirements/service";
import { addSource } from "@/src/modules/sources/service";
import { generateBacklog, getBacklogState } from "@/src/modules/stories/service";
import type { WorkspaceContext } from "@/src/modules/workspaces/schema";
import { ensureWorkspace } from "@/src/modules/workspaces/service";
import { BRIEF } from "@/tests/helpers/discovery";

import { createRlsDb, failure, PROJECT, type RlsHarness, USERS, WS } from "./rls-harness";

let h: RlsHarness;
let ana: WorkspaceContext;
const alpha = PROJECT.alpha;
/** A real story row, to copy the valid parts from. */
let sample: typeof stories.$inferSelect;

const person = (userId: string, name: string): Session => ({
  userId,
  name,
  email: `${name.toLowerCase()}@example.com`,
});

/** A story row that is valid in every way except what a case changes. */
const storyRow = (over: Partial<typeof stories.$inferInsert>) => ({
  workspaceId: WS.ana,
  projectId: alpha,
  epicId: sample.epicId,
  code: "US-900",
  version: 1,
  status: "DRAFT" as const,
  evidence: "INFERRED" as const,
  origin: "ai" as const,
  agentRunId: sample.agentRunId,
  title: "Planted story",
  asA: "an analyst",
  iWant: "to plant a row",
  soThat: "the invariant is tested",
  priority: "should" as const,
  requirementCodes: sample.requirementCodes,
  dependsOn: [],
  ...over,
});

beforeAll(async () => {
  h = await createRlsDb();
  setUserRunner(((session: DbSession, fn: never) =>
    h.as(session.userId, fn)) as unknown as UserRunner);
  setLLMClient(undefined); // demo engine
  vi.stubEnv("DATA_DRIVER", "postgres");
  vi.stubEnv("AUTH_DRIVER", "supabase");
  ana = await ensureWorkspace(person(USERS.ana, "Ana"));
  await addSource(ana, alpha, { name: "Kickoff notes", text: BRIEF });
  await runDiscovery(ana, alpha, null);
  for (const q of (await getDiscoveryState(ana, alpha)).questions)
    await resolveQuestion(ana, q.id, { state: "skipped" });
  await confirmRequirements(ana, alpha);
  await generatePrd(ana, alpha, null);
  await approvePrd(ana, (await getPrdState(ana, alpha)).versions[0]!.id);
  await generateBacklog(ana, alpha, null);
  sample = await h.as(USERS.ana, async (tx) => (await tx.select().from(stories))[0]!);
}, 170_000);

afterAll(async () => {
  setUserRunner(null);
  vi.unstubAllEnvs();
  await h?.pg.close();
});

describe("PF-103: provenance the database enforces (CLAUDE.md §7.3)", () => {
  it("control — a really generated story carries all five, and cites a real run", async () => {
    const state = await getBacklogState(ana, alpha);
    expect(state.stories.length).toBeGreaterThan(0);
    expect(sample.workspaceId).toBe(WS.ana);
    expect(sample.status).toBeTruthy();
    expect(sample.evidence).toBeTruthy();
    expect(sample.origin).toBe("ai");
    expect(sample.agentRunId).not.toBeNull();
  });

  it("refuses a story with no requirement linked (rule 5, in the database)", async () => {
    const said = await failure(
      h.as(USERS.ana, (tx) => tx.insert(stories).values(storyRow({ requirementCodes: [] }))),
    );
    expect(said).not.toBe("succeeded");
  });

  it("refuses a run that belongs to another workspace", async () => {
    const said = await failure(
      h.as(USERS.ana, async (tx) => {
        const run = await tx.execute(
          `insert into agent_runs (workspace_id, project_id, stage, status, model)
           values ('${WS.ben}', '${PROJECT.bravo}', 'story', 'succeeded', 'demo') returning id`,
        );
        const id = (run as unknown as { rows: { id: string }[] }).rows[0]!.id;
        return tx.insert(stories).values(storyRow({ agentRunId: id }));
      }),
    );
    expect(said).not.toBe("succeeded");
  });

  it("refuses an AI-written story with no run at all — rule 3, enforced (PF-103)", async () => {
    const said = await failure(
      h.as(USERS.ana, (tx) =>
        tx.insert(stories).values(storyRow({ code: "US-901", agentRunId: null })),
      ),
    );
    expect(said).toContain("origin_has_run");
  });

  it("still accepts a story a person wrote, which has no run by definition", async () => {
    const said = await failure(
      h.as(USERS.ana, (tx) =>
        tx.insert(stories).values(storyRow({ code: "US-902", origin: "human", agentRunId: null })),
      ),
    );
    expect(said).toBe("succeeded");
  });

  it("refuses an ai_edited row with no run: editing an AI row does not erase where it came from", async () => {
    const said = await failure(
      h.as(USERS.ana, (tx) =>
        tx
          .insert(stories)
          .values(storyRow({ code: "US-903", origin: "ai_edited", agentRunId: null })),
      ),
    );
    expect(said).toContain("origin_has_run");
  });
});
