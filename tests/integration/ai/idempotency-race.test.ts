/**
 * PF-104 — the Idempotency-Key promise under a double click (CLAUDE.md §8).
 *
 * `withIdempotency` reads the key, runs the work, then records it. Between the read and the
 * record there is a window, and the request that window exists for is exactly the one most likely
 * to arrive twice: an impatient second click on Generate. A model call is the most expensive
 * thing this product does, so the cost of losing that race is a doubled bill and a second set of
 * drafts nothing asked for.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { setLLMClient } from "@/src/ai/llm-client";
import { transact } from "@/src/db/store";
import { createProject } from "@/src/modules/projects/service";
import { approvePrd, generatePrd, getPrdState } from "@/src/modules/prd/service";
import { proposeChange } from "@/src/modules/impact/service";
import {
  confirmRequirements,
  getDiscoveryState,
  runDiscovery,
} from "@/src/modules/requirements/discovery-service";
import { resolveQuestion } from "@/src/modules/requirements/service";
import { generateBacklog } from "@/src/modules/stories/service";
import { transact as storeTransact } from "@/src/db/store";
import { addSource } from "@/src/modules/sources/service";
import type { WorkspaceContext } from "@/src/modules/workspaces/schema";
import { BRIEF } from "@/tests/helpers/discovery";
import { newId, nowIso } from "@/src/lib/ids";
import { agentRunRepository } from "@/src/modules/agent-runs/repository";
import { makeContext, resetDb, validProject } from "@/tests/helpers/context";

let ctx: WorkspaceContext;
let projectId: string;

const runCount = () => transact((state) => state.agentRuns.length);
const keyCount = () => transact((state) => state.idempotencyKeys.length);
const storyCount = () => storeTransact((state) => state.stories.length);
const changeCount = () => storeTransact((state) => state.changes.length);

/** Gate 1, then Gate 2: what the backlog pipeline needs before it will do anything. */
async function throughGate2() {
  await runDiscovery(ctx, projectId, null);
  for (const q of (await getDiscoveryState(ctx, projectId)).questions)
    await resolveQuestion(ctx, q.id, { state: "skipped" });
  await confirmRequirements(ctx, projectId);
  await generatePrd(ctx, projectId, null);
  await approvePrd(ctx, (await getPrdState(ctx, projectId)).versions[0]!.id);
}

beforeEach(async () => {
  resetDb();
  setLLMClient(undefined); // demo engine: deterministic, no network
  ctx = await makeContext("owner");
  const project = await createProject(ctx, validProject);
  projectId = project.id;
  await addSource(ctx, projectId, { name: "Kickoff notes", text: BRIEF });
});

describe("PF-104: one key, one run (CLAUDE.md §8)", () => {
  it("control — the same key sent twice in sequence runs once and replays", async () => {
    const first = await runDiscovery(ctx, projectId, "click-1");
    const second = await runDiscovery(ctx, projectId, "click-1");
    expect(second.run.id).toBe(first.run.id);
    expect(await runCount()).toBe(1);
  });

  it("control — two different keys are two different pieces of work", async () => {
    await runDiscovery(ctx, projectId, "click-1");
    await runDiscovery(ctx, projectId, "click-2");
    expect(await runCount()).toBe(2);
  });

  it("ATTACK — the same key on two requests in flight at once", async () => {
    const [a, b] = await Promise.all([
      runDiscovery(ctx, projectId, "double-click"),
      runDiscovery(ctx, projectId, "double-click"),
    ]);
    expect(await runCount()).toBe(1);
    expect(b.run.id).toBe(a.run.id);
    expect(await keyCount()).toBe(1);
  });

  it("ATTACK — the backlog pipeline, the most expensive button, double-clicked", async () => {
    await throughGate2();
    const before = await runCount();
    const [a, b] = await Promise.all([
      generateBacklog(ctx, projectId, "double-click-backlog"),
      generateBacklog(ctx, projectId, "double-click-backlog"),
    ]);
    // Three stages at most, once — not six.
    expect((await runCount()) - before).toBeLessThanOrEqual(3);
    // Whichever call lost the race replays the winner's reserved ids, and `load` hands back only
    // the runs that exist yet — so mid-flight the loser sees a prefix, not always all three. The
    // invariant is that neither call invented a run of its own (PF-110 covers the prefix itself).
    const ids = (r: { runs: { id: string }[] }) => r.runs.map((x) => x.id);
    const [longer, shorter] = ids(a).length >= ids(b).length ? [ids(a), ids(b)] : [ids(b), ids(a)];
    expect(shorter.length).toBeGreaterThan(0);
    expect(longer.slice(0, shorter.length)).toEqual(shorter);
    expect(await keyCount()).toBe(1);
    // And the record is marked finished, which is what lets a later repeat trust a short list
    // instead of waiting for runs that are never coming (PF-110, ADR-049).
    expect(await transact((state) => state.idempotencyKeys[0]?.completedAt)).toBeTruthy();
  });

  it("ATTACK — two change proposals under one key make one change", async () => {
    await runDiscovery(ctx, projectId, null);
    for (const q of (await getDiscoveryState(ctx, projectId)).questions)
      await resolveQuestion(ctx, q.id, { state: "skipped" });
    await confirmRequirements(ctx, projectId);
    const proposal = {
      kind: "add" as const,
      text: "The dashboard must export a monthly summary",
      type: "functional" as const,
      evidence: "ASSUMPTION" as const,
      reason: "Asked for in review",
    };
    const [a, b] = await Promise.all([
      proposeChange(ctx, projectId, proposal, "double-click-change"),
      proposeChange(ctx, projectId, proposal, "double-click-change"),
    ]);
    expect(await changeCount()).toBe(1);
    expect(b.changeId).toBe(a.changeId);
  });

  it("ATTACK — a key on record with no run behind it surfaces the error, not a phantom replay", async () => {
    // A request that reserved the key and died before inserting its run. The next request finishes
    // the work under the id on record; when that work cannot even start, the error is the answer
    // and there is no run to hand back. (The lost-race `catch` further down needs a true
    // interleaving *and* a winner slower than the wait, which the in-memory store cannot stage, so
    // it stays uncovered here.)
    const empty = await createProject(ctx, { ...validProject, name: "No sources yet" });
    await agentRunRepository.saveIdempotent(ctx, {
      workspaceId: ctx.workspace.id,
      scope: `discovery:${empty.id}`,
      key: "reserved-then-died",
      resultId: newId(),
      createdAt: nowIso(),
      completedAt: null,
    });
    await expect(runDiscovery(ctx, empty.id, "reserved-then-died")).rejects.toThrow(
      /at least one source/i,
    );
    expect(await runCount()).toBe(0);
  });

  it("control — the backlog generated once still only happened once on a replay", async () => {
    await throughGate2();
    const first = await generateBacklog(ctx, projectId, "once");
    const stories = await storyCount();
    const again = await generateBacklog(ctx, projectId, "once");
    expect(again.replayed).toBe(true);
    expect(again.runs.map((r) => r.id)).toEqual(first.runs.map((r) => r.id));
    expect(await storyCount()).toBe(stories);
  });
});
