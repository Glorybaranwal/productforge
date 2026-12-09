import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

import { describe, expect, it } from "vitest";

const run = promisify(execFile);
const root = process.cwd();
const tsx = join(root, "node_modules", ".bin", "tsx");

/**
 * Runs the real `pnpm db:seed` in a child process (PF-085).
 *
 * The point is that the script LOADS. `scripts/db-seed.ts` must stay CommonJS: a top-level await
 * would make tsx emit ESM, and an ESM `import "next/headers"` cannot resolve against Next 16, which
 * ships no `exports` field. That break is invisible to `tsc`, `eslint` and every other test, because
 * nothing else imports this file -- which is how a script that could not load once passed every
 * check and failed at deploy time. Each case here exits before any database call, so no database is
 * needed and none is touched.
 *
 * `process.loadEnvFile` does not override a variable already in the environment, so the DATA_DRIVER
 * set here wins over any .env.local on the machine running the tests.
 */
const seed = async (args: string[], env: Record<string, string>) => {
  try {
    const { stdout, stderr } = await run(tsx, ["scripts/db-seed.ts", ...args], {
      cwd: root,
      env: { ...process.env, ...env },
    });
    return { code: 0, out: `${stdout}${stderr}` };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string };
    return { code: e.code ?? 1, out: `${e.stdout ?? ""}${e.stderr ?? ""}` };
  }
};

describe("pnpm db:seed", () => {
  it("has its runner installed", () => {
    // Without this the cases below would fail for the wrong reason.
    expect(existsSync(tsx), `tsx not found at ${tsx} -- run pnpm install`).toBe(true);
  });

  it("loads, and refuses to run against the demo store", async () => {
    const { code, out } = await seed([], { DATA_DRIVER: "store" });
    expect(out).toContain("db:seed needs DATA_DRIVER=postgres");
    expect(code).toBe(1);
    // A load failure (a module that cannot resolve) says so instead, and fails the assertion above.
    expect(out).not.toMatch(
      /Cannot find module|ERR_MODULE_NOT_FOUND|ERR_PACKAGE_PATH_NOT_EXPORTED/,
    );
  }, 120_000);

  it("asks for an email when none is given", async () => {
    const { code, out } = await seed([], { DATA_DRIVER: "postgres" });
    expect(out).toContain("Usage: pnpm db:seed -- --email you@example.com");
    expect(code).toBe(1);
  }, 120_000);

  it("asks for an email when --email has no value, rather than reading the next argument", async () => {
    const { code, out } = await seed(["--email"], { DATA_DRIVER: "postgres" });
    expect(out).toContain("Usage: pnpm db:seed -- --email you@example.com");
    expect(code).toBe(1);
  }, 120_000);

  it("takes --email after other arguments", async () => {
    // Reaches the lookup, so it gets past parsing: it fails on the database, not on the usage line.
    const { out } = await seed(["--quiet", "--email", "  Nobody@Example.COM "], {
      DATA_DRIVER: "postgres",
      DATABASE_URL: "postgresql://u:p@127.0.0.1:1/postgres",
    });
    expect(out).not.toContain("Usage: pnpm db:seed");
    expect(out).toContain("db:seed failed:");
  }, 120_000);
});
