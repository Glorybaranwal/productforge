import { describe, expect, it } from "vitest";

import { mask, scanText } from "@/scripts/lib/client-scan.mjs";

/** SEC-04: the detector behind `pnpm scan:client`, which runs on .next/static in CI. */
describe("scanText", () => {
  const rules = (text: string) => scanText(text).map((f) => f.rule);

  it("finds each kind of secret", () => {
    expect(rules('const k = "sk-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123";')).toEqual(["openai-key"]);
    expect(
      rules("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r"),
    ).toEqual(["jwt"]);
    expect(rules("pf_live_abcdefgh_7Yq2mZt4Rw8xKp")).toEqual(["productforge-key"]);
    expect(rules("sb_secret_9f3a1c7b2e5d8g")).toEqual(["supabase-secret"]);
    expect(rules("postgresql://admin:hunter2@db.example.co:5432/postgres")).toEqual([
      "database-url",
    ]);
    expect(rules("grant select on x to service_role;")).toEqual(["service-role"]);
  });

  it("does not fire inside a longer identifier", () => {
    // The bug this guards: a minified class name is not an OpenAI key.
    expect(rules("const whisk-aaaaaaaaaaaaaaaaaaaaaaaaaa = 1;")).toEqual([]);
    expect(rules(".disk-aaaaaaaaaaaaaaaaaaaaaaaaaa{color:red}")).toEqual([]);
    expect(rules("const myservice_roleName = 1;")).toEqual([]);
    expect(rules("xpf_live_abcdefgh_7Yq2mZt4Rw8xKp")).toEqual([]);
  });

  it("leaves ordinary bundle text alone", () => {
    expect(rules('throw new Error("OPENAI_API_KEY isn\'t set");')).toEqual([]);
    expect(rules("postgresql://localhost:5432/postgres")).toEqual([]);
    expect(rules("const sk = 1; const task = 'sk-short';")).toEqual([]);
    expect(rules("https://example.supabase.co/rest/v1/projects")).toEqual([]);
    expect(rules("")).toEqual([]);
  });

  it("reports where it found it, and never the secret itself", () => {
    const [found] = scanText(`line one\nline two\nconst k = "sk-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123";`);
    expect(found!.line).toBe(3);
    expect(found!.sample).not.toContain("ABCDEFGHIJKLMNOPQRSTUVWXYZ");
    expect(mask("sk-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123")).toMatch(/^sk-ABC…\d+ chars$/);
    expect(mask("short")).toBe("sh…");
  });
});
