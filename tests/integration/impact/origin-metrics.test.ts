/**
 * PF-120 — the AI-vs-human metric, which answers the PRD's "AI artifact approval rate >= 80%" and
 * had no test of any kind. It is read on a dashboard page and an API route.
 *
 * `src/modules/impact/origin.ts` sets out its own counting rules, and the one it is most insistent
 * about is this: who proposed an artifact is the origin of its FIRST version, and a later human
 * edit "must not quietly leave the denominator — that would flatter the rate exactly where the AI
 * needed the most help". That is the rule this suite exists to hold, because the input the metric
 * was being handed could not satisfy it.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { setLLMClient } from "@/src/ai/llm-client";
import { approveChange } from "@/src/modules/impact/decide";
import { getOriginMetrics } from "@/src/modules/impact/service";
import { proposeChange } from "@/src/modules/impact/service";
import { approvePrd, generatePrd, getPrdState } from "@/src/modules/prd/service";
import { createProject } from "@/src/modules/projects/service";
import {
  confirmRequirements,
  getDiscoveryState,
  runDiscovery,
} from "@/src/modules/requirements/discovery-service";
import { resolveQuestion } from "@/src/modules/requirements/service";
import { addSource } from "@/src/modules/sources/service";
import type { WorkspaceContext } from "@/src/modules/workspaces/schema";
import { makeContext, resetDb, validProject } from "@/tests/helpers/context";
import { BRIEF } from "@/tests/helpers/discovery";

let ctx: WorkspaceContext;
let projectId: string;

const requirements = async () =>
  (await getOriginMetrics(ctx, projectId)).byKind.find((k) => k.kind === "requirements")!;

beforeEach(async () => {
  resetDb();
  setLLMClient(undefined); // demo engine: deterministic, no network
  ctx = await makeContext("owner");
  projectId = (await createProject(ctx, validProject)).id;
  await addSource(ctx, projectId, { name: "Kickoff notes", text: BRIEF });
  await runDiscovery(ctx, projectId, null);
  for (const q of (await getDiscoveryState(ctx, projectId)).questions)
    await resolveQuestion(ctx, q.id, { state: "skipped" });
  await confirmRequirements(ctx, projectId);
  await generatePrd(ctx, projectId, null);
  await approvePrd(ctx, (await getPrdState(ctx, projectId)).versions[0]!.id);
});

describe("PF-120: the AI-vs-human metric", () => {
  it("control — everything the AI proposed and the team confirmed counts as approved", async () => {
    const r = await requirements();
    expect(r.aiProposed).toBeGreaterThan(0);
    expect(r.aiApproved).toBe(r.aiProposed);
    expect(r.humanWritten).toBe(0);
    expect(r.approvalRate).toBe(1);
  });

  it("keeps an AI requirement in the denominator after a change request rewrites it", async () => {
    const before = await requirements();
    const code = (await getDiscoveryState(ctx, projectId)).requirements.find(
      (q) => q.status === "APPROVED",
    )!.code;

    const { changeId } = await proposeChange(
      ctx,
      projectId,
      {
        kind: "modify",
        requirementCode: code,
        text: "Reports can be downloaded as PDF and Excel files",
        evidence: "EXPLICIT",
        reason: "Finance confirmed the formats",
      },
      null,
    );
    await approveChange(ctx, changeId);

    // The change request writes the new version with origin "human" (decide.ts). The artifact is
    // still one the AI proposed: the person refined it, which is the case the metric most needs to
    // see. If the count reads only the current version, this requirement silently moves from
    // aiProposed to humanWritten and the rate is computed over fewer AI artifacts.
    const after = await requirements();
    expect(after.aiProposed).toBe(before.aiProposed);
    expect(after.humanWritten).toBe(0);
    expect(after.aiApproved).toBe(before.aiApproved);

    // And it is no longer "taken as is": a person changed it.
    expect(after.aiEdited).toBe(1);
    expect(after.aiTakenAsIs).toBe(before.aiTakenAsIs - 1);
  });
});
