/**
 * PF-096: what an API key is allowed to be (PF-083, ADR-036). The scope model has two independent
 * layers — a read key is refused outright on a mutating request, and its role is capped whatever
 * its owner's role is — and the layers matter separately: the first depends on a header the proxy
 * stamps, the second on nothing but the stored row.
 *
 * None of this had ever run outside CI: `tests/unit/lib/api-key.test.ts` needs vi.mock, so the
 * local runner cannot execute it.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { mintApiKey } from "@/src/lib/api-key";
import { requestSurface } from "@/src/lib/auth-gate";
import { transact } from "@/src/db/store";
import { contextForApiKey, createApiKey, revokeApiKey } from "@/src/modules/api-keys/service";
import { makeContext, resetDb } from "@/tests/helpers/context";

beforeEach(() => {
  resetDb();
});

async function keyed(scope: "read" | "write") {
  const owner = await makeContext("owner");
  const { key, plaintext } = await createApiKey(owner, { name: `a ${scope} key`, scope });
  return { owner, key, header: `Bearer ${plaintext}` };
}

describe("a read key cannot write, by either layer", () => {
  it("is refused outright on a mutating request", async () => {
    const { header } = await keyed("read");
    await expect(contextForApiKey(header, { mutating: true })).rejects.toThrow(/read-only/i);
  });

  it("acts with the weakest role on a safe request, though its owner is an owner", async () => {
    const { owner, header } = await keyed("read");
    expect(owner.role).toBe("owner");
    const ctx = await contextForApiKey(header, { mutating: false });
    // The second layer, which holds even if the surface header were ever wrong: a read key is
    // nobody's manager, so every gate and every manager-only action refuses it on role alone.
    expect(ctx.role).toBe("qa");
    expect(ctx.viaApiKey).toBe(true);
  });

  it("lets a write key keep the role its owner has", async () => {
    const { header } = await keyed("write");
    const ctx = await contextForApiKey(header, { mutating: true });
    expect(ctx.role).toBe("owner");
  });
});

describe("a key stops working when it should", () => {
  it("is refused once revoked", async () => {
    const { owner, key, header } = await keyed("write");
    await revokeApiKey(owner, key.id);
    await expect(contextForApiKey(header, {})).rejects.toThrow(/revoked/i);
  });

  it("is refused once expired", async () => {
    const { key, header } = await keyed("write");
    await transact((state) => {
      const row = state.apiKeys.find((k) => k.id === key.id)!;
      row.expiresAt = new Date(Date.now() - 86_400_000).toISOString();
    });
    await expect(contextForApiKey(header, {})).rejects.toThrow(/expired/i);
  });

  it("is refused once its owner has left the workspace", async () => {
    const { header } = await keyed("write");
    await transact((state) => {
      state.workspaceMembers = [];
    });
    // The key outlives the person; the person's membership is what it borrows its reach from.
    await expect(contextForApiKey(header, {})).rejects.toThrow(/no longer in this workspace/i);
  });
});

describe("a bad key is told nothing it could use", () => {
  it("answers an unknown prefix and a wrong secret identically", async () => {
    const { header } = await keyed("write");
    const wrongSecret = `${header.slice(0, -4)}zzzz`;
    // Minted but never stored, so it is well formed and simply unknown. A hand-written string
    // would fail parsing instead, and the comparison below would be malformed-vs-malformed —
    // passing while proving nothing about the case that matters.
    const unknownPrefix = `Bearer ${mintApiKey("test").plaintext}`;

    const first = await contextForApiKey(wrongSecret, {}).catch((e: Error) => e.message);
    const second = await contextForApiKey(unknownPrefix, {}).catch((e: Error) => e.message);
    const malformed = await contextForApiKey("Bearer nonsense", {}).catch((e: Error) => e.message);

    // Any difference here is an oracle: it tells a guesser which half they got right.
    expect(first).toBe(second);
    expect(malformed).toBe(first);
    expect(first).not.toMatch(/prefix|secret|unknown/i);
  });
});

describe("a key cannot widen its own reach", () => {
  it("cannot mint another key", async () => {
    const { header } = await keyed("write");
    const ctx = await contextForApiKey(header, { mutating: true });
    await expect(createApiKey(ctx, { name: "minted by a key", scope: "write" })).rejects.toThrow();
  });

  it("cannot revoke a key", async () => {
    const { key, header } = await keyed("write");
    const ctx = await contextForApiKey(header, { mutating: true });
    await expect(revokeApiKey(ctx, key.id)).rejects.toThrow();
  });
});

describe("the surface a key is judged by comes from the method, not the caller", () => {
  it("classifies /api by method and everything else as a page", () => {
    expect(requestSurface("/api/projects", "GET")).toBe("api-read");
    expect(requestSurface("/api/projects", "HEAD")).toBe("api-read");
    expect(requestSurface("/api/projects", "POST")).toBe("api-write");
    expect(requestSurface("/api/projects", "DELETE")).toBe("api-write");
    expect(requestSurface("/api/projects", "PATCH")).toBe("api-write");
    // A key is honoured on /api only, so a page never reaches the key path at all.
    expect(requestSurface("/dashboard/projects", "POST")).toBe("page");
    expect(requestSurface("/login", "GET")).toBe("page");
  });

  it("treats a method it does not know as mutating", () => {
    expect(requestSurface("/api/projects", "PROPFIND")).toBe("api-write");
    expect(requestSurface("/api/projects", "")).toBe("api-write");
  });
});
