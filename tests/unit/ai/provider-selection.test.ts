/**
 * PF-123 — which engine answers in production.
 *
 * ADR-011 made the presence of OPENAI_API_KEY the switch between the real model and the demo
 * engine. That is convenient everywhere except the one place it matters: a key that is missing,
 * misspelled or unset in the deployment reads as "no key", and the demo engine answers instead.
 * Its output is not obviously fake — invented requirements carrying evidence labels and source
 * quotes, which is precisely what the product claims to produce from the customer's own brief.
 * So in production the demo engine has to be asked for, never arrived at.
 */
import { describe, expect, it } from "vitest";

import { getLLMClient } from "@/src/ai/llm-client";

/** Runs `fn` with these env vars patched, then puts the environment back. */
function withEnv<T>(patch: Record<string, string | undefined>, fn: () => T): T {
  const before = Object.fromEntries(Object.keys(patch).map((k) => [k, process.env[k]]));
  Object.assign(process.env, patch);
  for (const [k, v] of Object.entries(patch)) if (v === undefined) delete process.env[k];
  try {
    return fn();
  } finally {
    Object.assign(process.env, before);
    for (const [k, v] of Object.entries(before)) if (v === undefined) delete process.env[k];
  }
}

describe("PF-123: choosing the provider", () => {
  it("refuses to answer in production with no key, rather than inventing content", () => {
    expect(() =>
      withEnv(
        { NODE_ENV: "production", OPENAI_API_KEY: undefined, AI_PROVIDER: undefined },
        getLLMClient,
      ),
    ).toThrow(/AI service isn't configured/);
  });

  it("still runs the demo engine in production when it is asked for", () => {
    // The demo deployment is a real use: it just has to be deliberate.
    const client = withEnv(
      { NODE_ENV: "production", OPENAI_API_KEY: undefined, AI_PROVIDER: "demo" },
      getLLMClient,
    );
    expect(client.provider).toBe("demo");
  });

  it("uses the model when a key is set", () => {
    const client = withEnv(
      { NODE_ENV: "production", OPENAI_API_KEY: "sk-test-not-a-real-key", AI_PROVIDER: undefined },
      getLLMClient,
    );
    expect(client.provider).toBe("openai");
  });

  it("AI_PROVIDER=demo still wins over a key that is present", () => {
    const client = withEnv(
      { NODE_ENV: "production", OPENAI_API_KEY: "sk-test-not-a-real-key", AI_PROVIDER: "demo" },
      getLLMClient,
    );
    expect(client.provider).toBe("demo");
  });

  it("outside production, no key is still the demo engine", () => {
    // Development and the test suites rely on this: nothing here changes for them.
    const client = withEnv(
      { NODE_ENV: "development", OPENAI_API_KEY: undefined, AI_PROVIDER: undefined },
      getLLMClient,
    );
    expect(client.provider).toBe("demo");
  });
});
