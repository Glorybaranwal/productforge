/**
 * PF-113: the release-notes builder, which had no test at all.
 *
 * It is a pure function over records, so every claim its comments make can be checked here. Two of
 * these are regressions for defects found by reading a generated document rather than by a test —
 * the span that first agreed the spec reading as empty, and a requirement listed twice in one span.
 * Nothing protected either of them.
 */
import { describe, expect, it } from "vitest";

import { releaseNotes } from "@/src/modules/impact/release-notes";

const V1 = "2026-01-10T00:00:00.000Z";
const V2 = "2026-01-20T00:00:00.000Z";

type Input = Parameters<typeof releaseNotes>[0];

const req = (code: string, approvedAt: string | null, text = `${code} text`, version = 1) => ({
  code,
  text,
  status: "APPROVED",
  approvedAt,
  version,
});
const story = (code: string, approvedAt: string | null, version = 1) => ({
  code,
  title: `${code} title`,
  status: "APPROVED",
  approvedAt,
  version,
});
const change = (
  number: number,
  kind: string,
  requirementCode: string | null,
  decidedAt: string | null,
) => ({
  number,
  kind,
  requirementCode,
  before: { text: "before" },
  after: { text: "after" },
  reason: "a person's reason",
  status: "APPROVED",
  fromVersion: 1,
  toVersion: 2,
  decidedAt,
});

/** v1 approved, then a CR span, then v2, then work since. */
const base = (): Input => ({
  prds: [
    { version: 1, status: "APPROVED", approvedAt: V1 },
    { version: 2, status: "APPROVED", approvedAt: V2 },
  ],
  requirements: [
    req("FR-01", "2026-01-01T00:00:00.000Z"),
    req("FR-02", "2026-01-01T00:00:00.000Z"),
  ],
  changes: [change(1, "modify", "FR-01", "2026-01-15T00:00:00.000Z")],
  stories: [story("US-001", "2026-01-05T00:00:00.000Z")],
});

const codes = (items: { code: string }[]) => items.map((i) => i.code);

describe("releaseNotes", () => {
  it("gives PRD v1 the requirements the team confirmed at Gate 1, not an empty span", () => {
    // The defect: originals are confirmed at Gate 1, not through a change request, so a span built
    // only from change requests read as though nothing was agreed in the version that agreed it.
    const { spans } = releaseNotes(base());
    const v1 = spans.find((s) => s.prdVersion === 1)!;
    expect(codes(v1.agreed)).toEqual(["FR-01", "FR-02"]);
    expect(codes(v1.stories)).toEqual(["US-001"]);
  });

  it("reports a requirement once per span, under the change that carried it", () => {
    // The defect: a requirement a change request introduced appeared both as agreed and as added.
    const input = base();
    input.changes = [change(2, "add", "FR-03", "2026-01-15T00:00:00.000Z")];
    input.requirements.push(req("FR-03", "2026-01-15T00:00:00.000Z"));
    const v2 = releaseNotes(input).spans.find((s) => s.prdVersion === 2)!;
    expect(codes(v2.added)).toEqual(["FR-03"]);
    expect(codes(v2.agreed)).not.toContain("FR-03");
  });

  it("closes a span at its approval: a change decided exactly then is inside it", () => {
    const input = base();
    input.changes = [change(3, "modify", "FR-02", V1)];
    const spans = releaseNotes(input).spans;
    expect(codes(spans.find((s) => s.prdVersion === 1)!.changed)).toEqual(["FR-02"]);
    expect(spans.find((s) => s.prdVersion === 2)!.changed).toEqual([]);
  });

  it("keeps work agreed since the last approval in an open span, newest first", () => {
    const input = base();
    input.changes.push(change(4, "withdraw", "FR-02", "2026-02-01T00:00:00.000Z"));
    const spans = releaseNotes(input).spans;
    expect(spans[0]!.prdVersion).toBeNull();
    expect(codes(spans[0]!.withdrawn)).toEqual(["FR-02"]);
    expect(spans.map((s) => s.prdVersion)).toEqual([null, 2, 1]);
  });

  it("drops the open span when nothing has been agreed since", () => {
    expect(releaseNotes(base()).spans.map((s) => s.prdVersion)).toEqual([2, 1]);
  });

  it("counts records it cannot place instead of dropping them", () => {
    const input = base();
    input.changes.push(change(5, "modify", "FR-01", null));
    input.stories.push(story("US-002", null));
    expect(releaseNotes(input).undated).toBe(2);
  });

  it("dates a story by its first approval, so a re-approved version is not a second story", () => {
    const input = base();
    input.stories.push(story("US-001", "2026-01-25T00:00:00.000Z", 2));
    const spans = releaseNotes(input).spans;
    expect(codes(spans.find((s) => s.prdVersion === 1)!.stories)).toEqual(["US-001"]);
    expect(spans.find((s) => s.prdVersion === 2)!.stories).toEqual([]);
  });

  it("ignores drafts: only approved PRDs, changes, requirements and stories count", () => {
    const input = base();
    input.prds.push({ version: 3, status: "DRAFT", approvedAt: null });
    input.changes.push({
      ...change(6, "add", "FR-09", "2026-02-02T00:00:00.000Z"),
      status: "DRAFT",
    });
    input.requirements.push({ ...req("FR-08", "2026-01-02T00:00:00.000Z"), status: "DRAFT" });
    const spans = releaseNotes(input).spans;
    expect(spans.map((s) => s.prdVersion)).toEqual([2, 1]);
    expect(codes(spans.find((s) => s.prdVersion === 1)!.agreed)).toEqual(["FR-01", "FR-02"]);
  });
});
