/**
 * PF-120: the counting rules `src/modules/impact/origin.ts` sets out for itself.
 *
 * `tally` is pure over versioned rows, so each rule can be checked exactly. The file says the
 * obvious count is "wrong twice over", and these are the four ways it says it is wrong.
 */
import { describe, expect, it } from "vitest";

import { ORIGIN_APPROVAL_TARGET, originMetrics, tally } from "@/src/modules/impact/origin";

type Row = Parameters<typeof tally>[0][number];
const row = (code: string, version: number, status: string, origin: Row["origin"]): Row => ({
  code,
  version,
  status,
  origin,
});

describe("tally", () => {
  it("counts an artifact once however many versions it has", () => {
    const t = tally([
      row("FR-01", 1, "APPROVED", "ai"),
      row("FR-01", 2, "APPROVED", "human"),
      row("FR-01", 3, "DRAFT", "human"),
    ]);
    expect(t.aiProposed).toBe(1);
    expect(t.humanWritten).toBe(0);
  });

  it("reads who proposed it off the first version, so a later human edit stays in the denominator", () => {
    // The rule the file is most insistent about: a person refining the AI's work does not make the
    // artifact theirs, and dropping it would flatter the rate where the AI needed the most help.
    const t = tally([row("FR-01", 1, "APPROVED", "ai"), row("FR-01", 2, "APPROVED", "human")]);
    expect(t.aiProposed).toBe(1);
    expect(t.aiApproved).toBe(1);
    expect(t.humanWritten).toBe(0);
    expect(t.aiEdited).toBe(1);
    expect(t.aiTakenAsIs).toBe(0);
  });

  it("counts an in-place edit of the AI's draft as edited, not as taken as is", () => {
    // Editing a DRAFT requirement does not open a new version: it rewrites the row and marks it
    // ai_edited (requirements/service.ts). So the only version there is carries the signal.
    const t = tally([row("FR-01", 1, "APPROVED", "ai_edited")]);
    expect(t.aiProposed).toBe(1);
    expect(t.aiEdited).toBe(1);
    expect(t.aiTakenAsIs).toBe(0);
  });

  it("counts it approved if any version reached APPROVED, not only the current one", () => {
    // ADR-006: editing an approved artifact opens a fresh draft beside it, so the current version
    // of an approved requirement is routinely a DRAFT.
    const t = tally([row("FR-01", 1, "APPROVED", "ai"), row("FR-01", 2, "DRAFT", "ai_edited")]);
    expect(t.aiApproved).toBe(1);
    expect(t.aiPending).toBe(0);
  });

  it("an artifact a person wrote is theirs, and never in the AI's numbers", () => {
    const t = tally([row("FR-09", 1, "APPROVED", "human")]);
    expect(t.humanWritten).toBe(1);
    expect(t.aiProposed).toBe(0);
    expect(t.approvalRate).toBeNull();
  });

  it("divides by what was decided, and reports nothing decided as null rather than 0", () => {
    // 0 reads as a verdict on the AI; null says the team has not judged it yet.
    expect(tally([row("FR-01", 1, "DRAFT", "ai")]).approvalRate).toBeNull();
    const mixed = tally([
      row("FR-01", 1, "APPROVED", "ai"),
      row("FR-02", 1, "REJECTED", "ai"),
      row("FR-03", 1, "DRAFT", "ai"),
    ]);
    expect(mixed.aiPending).toBe(1);
    expect(mixed.approvalRate).toBe(0.5); // the pending one is left out of the division
  });

  it("takes the last version's rejection, not an earlier draft's", () => {
    const t = tally([row("FR-01", 1, "DRAFT", "ai"), row("FR-01", 2, "REJECTED", "ai")]);
    expect(t.aiRejected).toBe(1);
    expect(t.aiPending).toBe(0);
  });
});

describe("originMetrics", () => {
  const input = () => ({
    requirements: [row("FR-01", 1, "APPROVED", "ai"), row("FR-02", 1, "REJECTED", "ai")],
    prds: [
      { version: 1, status: "APPROVED", origin: "ai" as const },
      { version: 2, status: "DRAFT", origin: "ai_edited" as const },
    ],
    stories: [row("US-001", 1, "APPROVED", "human")],
  });

  it("folds every PRD version into the one artifact the project has", () => {
    const prd = originMetrics(input()).byKind.find((k) => k.kind === "prd")!;
    expect(prd.aiProposed).toBe(1);
    expect(prd.aiApproved).toBe(1);
    expect(prd.aiEdited).toBe(1);
  });

  it("totals across kinds and judges the target only once something is decided", () => {
    const m = originMetrics(input());
    expect(m.total.aiProposed).toBe(3); // two requirements and the PRD
    expect(m.total.humanWritten).toBe(1);
    expect(m.total.target).toBe(ORIGIN_APPROVAL_TARGET);
    expect(m.total.approvalRate).toBeCloseTo(2 / 3);
    expect(m.total.meetsTarget).toBe(false);
    expect(m.humanShare).toBe(0.25);
  });

  it("judges nothing on an empty project", () => {
    const m = originMetrics({ requirements: [], prds: [], stories: [] });
    expect(m.total.approvalRate).toBeNull();
    expect(m.total.meetsTarget).toBeNull();
    expect(m.humanShare).toBeNull();
  });
});
