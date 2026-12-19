/**
 * PF-128 — the smoke test's own test.
 *
 * The case it was written for is the one that cannot be reproduced here: a deployment whose Supabase
 * variables were missing when it was built, so `authDriver` reads "demo" while `DATA_DRIVER` is
 * postgres and every signed-in request dies inside `dataBackend` with a masked 500. That mismatch is
 * pure env, so it *can* be reproduced exactly — which is the point of this suite.
 */
import { beforeEach, describe, expect, it } from "vitest";

import * as healthRoute from "@/app/api/health/route";
import { resetDb } from "@/tests/helpers/context";

type Body = {
  ok: boolean;
  authDriver: string;
  dataDriver: string;
  database?: string;
  problem?: string;
};

const get = async () => {
  const res = await healthRoute.GET();
  return { status: res.status, body: (await res.json()) as Body };
};

/** Runs `fn` with these env vars patched, then puts the environment back. */
async function withEnv<T>(patch: Record<string, string | undefined>, fn: () => Promise<T>) {
  const before = Object.fromEntries(Object.keys(patch).map((k) => [k, process.env[k]]));
  const apply = (vars: Record<string, string | undefined>) => {
    Object.assign(process.env, vars);
    for (const [k, v] of Object.entries(vars)) if (v === undefined) delete process.env[k];
  };
  apply(patch);
  try {
    return await fn();
  } finally {
    apply(before);
  }
}

beforeEach(() => {
  resetDb();
});

describe("PF-128: GET /api/health", () => {
  it("is healthy on the store driver outside production", async () => {
    const { status, body } = await withEnv({ DATA_DRIVER: undefined, NODE_ENV: "test" }, get);
    expect(status).toBe(200);
    expect(body).toMatchObject({ ok: true, dataDriver: "store", database: "not used" });
  });

  it("calls the same store driver a fault in production, which is what the first deploy was", async () => {
    // No environment variables at all: `authDriver` reads demo and the data layer falls back to the
    // FILE store, which cannot write on a serverless filesystem. Static pages render; everything
    // that touches data answers 500. An earlier version of this route called that healthy.
    const { status, body } = await withEnv(
      { DATA_DRIVER: undefined, AUTH_DRIVER: undefined, NODE_ENV: "production" },
      get,
    );
    expect(status).toBe(503);
    expect(body).toMatchObject({
      ok: false,
      dataDriver: "store",
      problem: "store_driver_in_production",
    });
  });

  it("names the mismatch that took the deployment down, rather than a 500", async () => {
    // Exactly the production fault: postgres data, demo auth. Before this route the only trace was
    // a line in the platform log and "Something went wrong" on every signed-in page.
    const { status, body } = await withEnv({ DATA_DRIVER: "postgres", AUTH_DRIVER: "demo" }, get);
    expect(status).toBe(503);
    expect(body).toMatchObject({
      ok: false,
      authDriver: "demo",
      dataDriver: "postgres",
      problem: "drivers_disagree",
    });
  });

  it("reports an AUTH_DRIVER that is neither name as invalid instead of throwing", async () => {
    const { status, body } = await withEnv(
      { DATA_DRIVER: "postgres", AUTH_DRIVER: "supabasee" },
      get,
    );
    expect(status).toBe(503);
    expect(body.authDriver).toBe("invalid");
  });

  it("gives away no secrets", async () => {
    const { body } = await withEnv({ DATA_DRIVER: "postgres", AUTH_DRIVER: "demo" }, get);
    const printed = JSON.stringify(body);
    for (const key of ["DATABASE_URL", "SUPABASE_SECRET_KEY", "OPENAI_API_KEY"])
      expect(printed).not.toContain(process.env[key] ?? "__unset__");
    expect(printed).not.toMatch(/postgres:\/\/|sb_secret|sk-/);
  });
});
