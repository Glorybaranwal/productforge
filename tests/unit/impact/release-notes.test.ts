/**
 * PF-113: the release-notes builder, which had no test at all.
 *
 * It is a pure function over records, so every claim its comments make can be checked here. Two of
 * these are regressions for defects found by reading a generated document rather than by a test —
 * the span that first agreed the spec reading as empty, and a requirement listed twice in one span.
 * Nothing protected either of them.
 */
import { describe, expect, it } from "vitest";

import { releaseNotes, releaseNotesToMarkdown } from "@/src/modules/impact/release-notes";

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

/**
 * The document itself. `releaseNotes` is the part that decides what happened; this is the part a
 * person actually reads, and it is what both of the builder's defects were found in. It renders
 * from the real function's output rather than a hand-built shape, so a change to either is caught.
 */
describe("releaseNotesToMarkdown", () => {
  const render = (input: Input = base()) =>
    releaseNotesToMarkdown("Atlas Payments", releaseNotes(input));

  it("control — each approved version is a dated section over what was agreed in it", () => {
    const md = render();
    expect(md).toContain("# Atlas Payments — release notes");
    expect(md).toContain("## PRD v2 — approved 2026-01-20");
    expect(md).toContain("## PRD v1 — approved 2026-01-10");
    expect(md).toContain("### Requirements agreed");
    expect(md).toContain("- **FR-01** FR-01 text");
    expect(md).toContain("### Stories approved");
    expect(md).toContain("- **US-001** US-001 title");
    // Newest first, as the type promises: v2's section stands above v1's.
    expect(md.indexOf("## PRD v2")).toBeLessThan(md.indexOf("## PRD v1"));
  });

  it("dates the section by the day alone, never a timestamp", () => {
    expect(render()).not.toContain("T00:00:00");
  });

  it("names the newest approved version in the open span's heading, not the oldest", () => {
    // The spans are reversed before rendering, so the heading's `find` hits the newest. Reading
    // "agreed since PRD v1" on a project that has approved v2 would misdate the whole section.
    const input = base();
    input.changes.push(change(7, "add", "FR-07", "2026-02-01T00:00:00.000Z"));
    input.requirements.push(req("FR-07", "2026-02-01T00:00:00.000Z"));
    expect(render(input)).toContain("## Unreleased — agreed since PRD v2");
  });

  it("renders a change as the version it moved between", () => {
    expect(render()).toMatch(/- \*\*FR-01\*\* v1 → v2: after _\(CR-01: a person's reason\)_/);
  });

  it("says so when a version agreed nothing, rather than printing a bare heading", () => {
    const input = base();
    input.prds.push({ version: 3, status: "APPROVED", approvedAt: "2026-03-01T00:00:00.000Z" });
    const md = render(input);
    expect(md).toContain("## PRD v3 — approved 2026-03-01");
    expect(md).toContain("Nothing was agreed in this span.");
  });

  it("reports undated records in the document, in grammar that fits the count", () => {
    // Counted, never dropped: a record with no decision date cannot be placed in a span, and a
    // reader who is not told has no way to know the document is incomplete.
    const one = base();
    one.changes.push(change(8, "add", "FR-08", null));
    expect(render(one)).toContain("_1 record carries no decision date and could not be placed._");

    const two = base();
    two.changes.push(change(8, "add", "FR-08", null), change(9, "add", "FR-09", null));
    expect(render(two)).toContain("_2 records carry no decision date and could not be placed._");
  });

  it("says plainly that there is nothing to report before the first approval", () => {
    const md = releaseNotesToMarkdown("Atlas Payments", {
      spans: [],
      undated: 0,
    });
    expect(md).toContain("No PRD version has been approved yet, so there is nothing to report.");
  });
});
