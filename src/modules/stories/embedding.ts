/**
 * Embeddings for stories being approved (PF-125, ADR-055).
 *
 * Best effort, and that word is doing real work here. Approval is the human action the whole
 * product is built around (CLAUDE.md §7.7), so nothing about it may depend on a model being
 * reachable: no provider, no embeddings method, a refused key, a timeout, or PF-123's own guard
 * throwing in production all mean the same thing — the story is approved with no embedding, and
 * duplicate detection stays quiet about it rather than blocking a person's decision.
 */
import { getLLMClient } from "@/src/ai/llm-client";
import { logger, safeErrorMessage } from "@/src/lib/logger";

import type { Story } from "./schema";
import { storyText } from "./similarity";

/** One vector per story, by story id. Empty when embeddings are unavailable for any reason. */
export async function embeddingsFor(stories: Story[]): Promise<Map<string, number[]>> {
  const empty = new Map<string, number[]>();
  if (stories.length === 0) return empty;
  try {
    const client = getLLMClient();
    if (!client.embed) return empty; // a provider that does not offer them
    const vectors = await client.embed(stories.map(storyText));
    if (vectors.length !== stories.length) return empty;
    return new Map(stories.map((s, i) => [s.id, vectors[i]!]));
  } catch (err) {
    logger.warn("Couldn't embed stories for duplicate detection", {
      error: safeErrorMessage(err),
      stories: stories.length,
    });
    return empty;
  }
}
