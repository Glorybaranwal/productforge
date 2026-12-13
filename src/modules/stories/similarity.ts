/**
 * Duplicate story detection (PF-125, ADR-055): cosine similarity over stored embeddings.
 *
 * Pure, and deliberately not pgvector. The Modules sheet planned for it, and an index would matter
 * at a scale this does not have: a project compares its approved stories against each other, which
 * is tens of vectors, not millions. Keeping it in ordinary rows means it works the same on the
 * memory driver as on Postgres, so the demo and every suite exercise the real code path.
 */
import type { Story } from "./schema";

/**
 * Above this, two stories are reported as possible duplicates.
 *
 * Measured, not chosen: on the demo backlog the closest pair of genuinely *different* stories
 * scores 0.906 (`tests/integration/backlog/duplicates.test.ts` prints it), because the demo
 * embedder is word overlap and stories in one project share most of their vocabulary. 0.9 would
 * therefore have reported honest work as duplicated. A real embedding model separates far more
 * widely, so this default is conservative for it — which is the safe direction: a missed duplicate
 * costs a conversation, a false one costs trust in the warning.
 */
export const DEFAULT_DUPLICATE_THRESHOLD = 0.95;

type Env = Record<string, string | undefined>;

/**
 * The threshold, which has to be tunable without a deploy: a number that suits the demo engine's
 * word-overlap vectors is not the number that suits a real embedding model, and the right value can
 * only be found against real backlogs. Anything unparseable or outside 0–1 falls back to the default.
 */
export function duplicateThreshold(env: Env = process.env): number {
  const raw = Number(env.STORY_DUPLICATE_THRESHOLD);
  return Number.isFinite(raw) && raw > 0 && raw <= 1 ? raw : DEFAULT_DUPLICATE_THRESHOLD;
}

/** What a story is compared by: its title and the whole user-story sentence. */
export function storyText(s: Pick<Story, "title" | "asA" | "iWant" | "soThat">): string {
  return `${s.title}. As a ${s.asA}, I want ${s.iWant} so that ${s.soThat}.`;
}

/**
 * Cosine similarity, 0 when either vector is empty or they are different lengths. Different lengths
 * are a real case, not a defensive one: a project embedded on the demo engine and then moved to a
 * real provider holds 64-dimension vectors beside 1,536-dimension ones, and the honest answer for a
 * pair that cannot be compared is "no evidence of a duplicate", never a number.
 */
export function cosine(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    aa += a[i]! * a[i]!;
    bb += b[i]! * b[i]!;
  }
  const length = Math.sqrt(aa) * Math.sqrt(bb);
  return length === 0 ? 0 : dot / length;
}

export type DuplicatePair = { codes: [string, string]; score: number };

type Embedded = Pick<Story, "code"> & { embedding?: number[] | null };

/**
 * Every pair scoring at or above the threshold, worst offender first. Each pair is reported once,
 * and a story with no embedding is skipped rather than treated as empty — an unembedded story is
 * one nobody has checked, which is not the same as one that is unique.
 */
export function duplicatePairs(stories: Embedded[], threshold: number): DuplicatePair[] {
  const embedded = stories.filter((s) => s.embedding && s.embedding.length > 0);
  const pairs: DuplicatePair[] = [];
  for (let i = 0; i < embedded.length; i++) {
    for (let j = i + 1; j < embedded.length; j++) {
      const score = cosine(embedded[i]!.embedding!, embedded[j]!.embedding!);
      if (score >= threshold) pairs.push({ codes: [embedded[i]!.code, embedded[j]!.code], score });
    }
  }
  return pairs.sort((x, y) => y.score - x.score);
}
