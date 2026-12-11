import { AppError } from "@/src/lib/errors";
import { logger } from "@/src/lib/logger";

import { createDemoClient } from "./demo/demo-client";
import { createOpenAIClient } from "./openai-client";
import type { LLMClient } from "./types";

export { estimateTokens, LLMError } from "./types";
export type { LLMClient, StructuredRequest, StructuredResult } from "./types";

let override: LLMClient | undefined;

/** Swap the client (tests, previews). Pass undefined to restore the default. */
export function setLLMClient(client: LLMClient | undefined): void {
  override = client;
}

/**
 * Runs `fn` with `client` in effect, then puts back whichever client was set before (even if `fn`
 * throws). It swaps a process-wide client, so concurrent requests would see it: use it only in
 * scripts and tests, never inside the Next server.
 */
export async function withLLMClient<T>(client: LLMClient, fn: () => Promise<T>): Promise<T> {
  const previous = override;
  override = client;
  try {
    return await fn();
  } finally {
    override = previous;
  }
}

/**
 * OpenAI when OPENAI_API_KEY is set (server only), otherwise the deterministic demo engine
 * (ADR-011). AI_PROVIDER=demo forces the demo engine even with a key.
 */
export function getLLMClient(): LLMClient {
  if (override) return override;
  const env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {};
  if (env.OPENAI_API_KEY && env.AI_PROVIDER !== "demo") {
    return createOpenAIClient({ apiKey: env.OPENAI_API_KEY, model: env.OPENAI_MODEL });
  }
  /**
   * In production the demo engine is only ever a deliberate choice (PF-123). ADR-011 made the key's
   * presence the switch, which means a missing or misspelled OPENAI_API_KEY reads as "no key" and
   * falls through to here. The demo engine then answers with invented requirements carrying evidence
   * labels and source quotes — output that looks exactly like real analysis of the customer's brief,
   * with nothing on the page to say otherwise. A 500 is the kinder failure.
   */
  if (env.NODE_ENV === "production" && env.AI_PROVIDER !== "demo") {
    logger.error("No AI provider is configured", {
      hint: "Set OPENAI_API_KEY, or set AI_PROVIDER=demo to run the demo engine on purpose.",
    });
    throw new AppError(
      "INTERNAL",
      "The AI service isn't configured. Please contact your administrator.",
    );
  }
  return createDemoClient();
}
