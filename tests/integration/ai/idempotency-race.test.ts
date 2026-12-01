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
import { runDiscovery } from "@/src/modules/requirements/discovery-service";
import { addSource } from "@/src/modules/sources/service";
import type { WorkspaceContext } from "@/src/modules/workspaces/schema";
import { BRIEF } from "@/tests/helpers/discovery";
import { makeContext, resetDb, validProject } from "@/tests/helpers/context";

let ctx: WorkspaceContext;
let projectId: string;

const runCount = () => transact((state) => state.agentRuns.length);
const keyCount = () => transact((state) => state.idempotencyKeys.length);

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
});
