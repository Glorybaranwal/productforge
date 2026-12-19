/**
 * PF-125 — duplicate detection against a real backlog, end to end: approve stories through the
 * service, let the demo embedder write their vectors, and read the result back.
 */
import { beforeEach, describe, expect, it } from "vitest";

import type { LLMClient } from "@/src/ai/llm-client";
import { setLLMClient } from "@/src/ai/llm-client";
import { transact } from "@/src/db/store";
import { approvePrd, generatePrd, getPrdState } from "@/src/modules/prd/service";
import { createProject } from "@/src/modules/projects/service";
import {
  confirmRequirements,
  getDiscoveryState,
  runDiscovery,
} from "@/src/modules/requirements/discovery-service";
import { resolveQuestion } from "@/src/modules/requirements/service";
import { addSource } from "@/src/modules/sources/service";
import { approveReadyStories } from "@/src/modules/stories/review";
import { generateBacklog } from "@/src/modules/stories/service";
import { cosine, duplicatePairs } from "@/src/modules/stories/similarity";
import { getTraceability } from "@/src/modules/traceability/service";
import type { WorkspaceContext } from "@/src/modules/workspaces/schema";
import { makeContext, resetDb, validProject } from "@/tests/helpers/context";
import { BRIEF } from "@/tests/helpers/discovery";

let ctx: WorkspaceContext;
let projectId: string;

const stories = () => transact((state) => state.stories);
const approved = async () => (await stories()).filter((s) => s.status === "APPROVED");

beforeEach(async () => {
  resetDb();
  setLLMClient(undefined); // demo engine, which also supplies the demo embedder
  ctx = await makeContext("owner");
  projectId = (await createProject(ctx, validProject)).id;
  await addSource(ctx, projectId, { name: "Kickoff notes", text: BRIEF });
  await runDiscovery(ctx, projectId, null);
  for (const q of (await getDiscoveryState(ctx, projectId)).questions)
    await resolveQuestion(ctx, q.id, { state: "skipped" });
  await confirmRequirements(ctx, projectId);
  await generatePrd(ctx, projectId, null);
  await approvePrd(ctx, (await getPrdState(ctx, projectId)).versions[0]!.id);
  await generateBacklog(ctx, projectId, null);
});

describe("PF-125: duplicate detection", () => {
  it("writes an embedding when a story is approved, and only then", async () => {
    const before = await stories();
    expect(before.every((s) => !s.embedding)).toBe(true); // drafts are not embedded

    await approveReadyStories(ctx, projectId);
    const now = await approved();
    expect(now.length).toBeGreaterThan(1);
    for (const s of now) expect(s.embedding?.length).toBeGreaterThan(0);
  });

  it("CALIBRATION — how alike a real backlog's distinct stories look", async () => {
    // The threshold can only be chosen against real data. Every pair here is a genuinely different
    // story, so the highest score they reach is a floor the default must clear — otherwise the
    // product cries duplicate over honest work.
    await approveReadyStories(ctx, projectId);
    const all = await approved();
    let worst = 0;
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++)
        worst = Math.max(worst, cosine(all[i]!.embedding ?? [], all[j]!.embedding ?? []));
    console.log(`CALIBRATION: ${all.length} distinct stories, closest pair ${worst.toFixed(3)}`);
    expect(worst).toBeLessThan(1);
  });

  it("finds the same work written twice", async () => {
    await approveReadyStories(ctx, projectId);
    const original = (await approved())[0]!;
    await transact((state) => {
      state.stories.push({ ...original, id: `${original.id}-copy`, code: "US-900" });
    });
    const pairs = duplicatePairs(await approved(), 0.95);
    expect(pairs.map((p) => p.codes.join(" & "))).toContain(`${original.code} & US-900`);
  });

  it("reports the duplicate as a warning on the matrix, and says nothing about a clean backlog", async () => {
    await approveReadyStories(ctx, projectId);
    // A clean backlog first: the closest distinct pair is 0.906, under the 0.95 default, so the
    // matrix must stay silent. If this ever fails the default is too low for real projects.
    const clean = await getTraceability(ctx, projectId);
    expect(clean.gaps.filter((g) => g.kind === "duplicate_story")).toEqual([]);

    const original = (await approved())[0]!;
    await transact((state) => {
      state.stories.push({ ...original, id: `${original.id}-copy`, code: "US-900" });
    });

    const t = await getTraceability(ctx, projectId);
    const gap = t.gaps.find((g) => g.kind === "duplicate_story")!;
    expect(gap.severity).toBe("warning"); // two similar stories may both be wanted
    expect(gap.codes).toEqual(expect.arrayContaining([original.code, "US-900"]));
    expect(gap.message).toContain("look like the same story");
    expect(gap.message).toContain("100% alike");
    // It comes after the blockers and the warnings that stop a sprint.
    expect(t.gaps.indexOf(gap)).toBe(t.gaps.length - 1);
  });

  it("approves the story even when the embedder is broken, and never half-writes it", async () => {
    // The property this feature must not break: approval is the human action the product exists for
    // (CLAUDE.md §7.7). A refused key, a timeout, or PF-123's own production guard throwing all
    // arrive here as an exception, and none of them may stand between a PM and their decision.
    const broken: LLMClient = {
      provider: "broken",
      model: "broken-1",
      async generateStructured() {
        throw new Error("should not be called");
      },
      async embed() {
        throw new Error("no embeddings for you");
      },
    };
    setLLMClient(broken);
    const { approved: codes } = await approveReadyStories(ctx, projectId);

    expect(codes.length).toBeGreaterThan(1);
    const now = await approved();
    expect(now).toHaveLength(codes.length);
    for (const s of now) expect(s.embedding).toBeUndefined(); // no embedding, no partial row

    // And with nothing to compare, the matrix says nothing rather than reporting everything.
    const t = await getTraceability(ctx, projectId);
    expect(t.gaps.filter((g) => g.kind === "duplicate_story")).toEqual([]);
  });

  it("a provider with no embed method at all is simply quiet", async () => {
    const noEmbed: LLMClient = {
      provider: "plain",
      model: "plain-1",
      async generateStructured() {
        throw new Error("should not be called");
      },
    };
    setLLMClient(noEmbed);
    expect((await approveReadyStories(ctx, projectId)).approved.length).toBeGreaterThan(1);
    for (const s of await approved()) expect(s.embedding).toBeUndefined();
  });

  it("caps the warnings and counts the rest, so the list stays readable", async () => {
    // A backlog generated twice produces pairs by the thousand — 200 such stories is 19,900 — and a
    // gap list that long buries the blockers above it.
    await approveReadyStories(ctx, projectId);
    const original = (await approved())[0]!;
    await transact((state) => {
      for (let i = 0; i < 8; i++)
        state.stories.push({ ...original, id: `${original.id}-copy-${i}`, code: `US-90${i}` });
    });

    const gaps = (await getTraceability(ctx, projectId)).gaps.filter(
      (g) => g.kind === "duplicate_story",
    );
    expect(gaps).toHaveLength(6); // five pairs, then the count
    expect(gaps.at(-1)!.message).toMatch(/more pairs of approved stories look alike/);
    expect(gaps.at(-1)!.action).toBeNull();
    expect(gaps.slice(0, 5).every((g) => g.codes.length === 2)).toBe(true);
  });
});
