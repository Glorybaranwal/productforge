/**
 * PF-124 — policies and grants have to agree, or a feature is dead and nothing says so.
 *
 * `rls-grants.test.ts` pins the table-level grants as a snapshot, which catches a migration that
 * reopens them. It cannot catch the opposite mistake, and its own comment says why: a column grant
 * "is not table-level and so does not appear below". That is exactly the shape of the 0017 bug —
 * the migration added an UPDATE policy for `idempotency_records.completed_at` while 0005 had
 * revoked UPDATE on that table, so the policy promised a write the role could not perform. Postgres
 * reports that as a privilege error at runtime, on the one request that needed it.
 *
 * Two directions, and they are asked separately because they fail for opposite reasons:
 *   A. A privilege the role holds, with no policy permitting it → every such statement matches no
 *      row, or is refused. The grant is dead.
 *   B. A policy written FOR one command, with no matching privilege → the policy is dead.
 * A `FOR ALL` policy is the table's general row filter, so it satisfies A for everything and is
 * exempt from B: grants deliberately narrower than it are how the schema says "read but never
 * delete" (ADR-028, ADR-029, ADR-036).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createRlsDb, type RlsHarness } from "./rls-harness";

let h: RlsHarness;

const ROLE = "authenticated";
/** The commands a policy can be written for, and that a grant can carry. */
type Cmd = "SELECT" | "INSERT" | "UPDATE" | "DELETE";

let grants: Map<string, Set<string>>;
let policies: Map<string, Set<string>>;

beforeAll(async () => {
  h = await createRlsDb();

  // Table-level grants, plus column-level ones — `column_privileges` lists both, which is what
  // decides whether a statement can run at all. DELETE has no column form, so it only appears above.
  const granted = await h.pg.query<{ table_name: string; privilege_type: string }>(
    `select table_name, privilege_type from information_schema.role_table_grants
       where table_schema = 'public' and grantee = $1
     union
     select table_name, privilege_type from information_schema.column_privileges
       where table_schema = 'public' and grantee = $1`,
    [ROLE],
  );
  grants = new Map();
  for (const r of granted.rows)
    (grants.get(r.table_name) ?? grants.set(r.table_name, new Set()).get(r.table_name)!).add(
      r.privilege_type,
    );

  const pol = await h.pg.query<{ tablename: string; cmd: string }>(
    `select tablename, cmd from pg_policies
     where schemaname = 'public' and $1 = any (roles)`,
    [ROLE],
  );
  policies = new Map();
  for (const r of pol.rows)
    (policies.get(r.tablename) ?? policies.set(r.tablename, new Set()).get(r.tablename)!).add(
      r.cmd,
    );
}, 60_000);

afterAll(async () => {
  await h?.pg.close();
});

const CMDS: Cmd[] = ["SELECT", "INSERT", "UPDATE", "DELETE"];
const tables = () => [...new Set([...grants.keys(), ...policies.keys()])].sort();

describe("PF-124: every policy is usable, and every grant is reachable", () => {
  it("found the schema, so the rest of this suite means something", () => {
    // Guards against the whole suite passing because both queries came back empty.
    expect(tables().length).toBeGreaterThan(15);
    expect([...(grants.get("requirements") ?? [])]).toContain("UPDATE");
    expect(policies.get("requirements")?.size).toBeGreaterThan(0);
  });

  it("A — no privilege is granted that no policy permits", () => {
    const dead: string[] = [];
    for (const table of tables()) {
      const cmds = policies.get(table) ?? new Set();
      for (const cmd of CMDS) {
        if (!grants.get(table)?.has(cmd)) continue;
        if (!cmds.has(cmd) && !cmds.has("ALL")) dead.push(`${table}: ${cmd} granted, no policy`);
      }
    }
    expect(dead.join(" | ")).toBe("");
  });

  it("B — no policy names a command the role cannot perform (the 0017 shape)", () => {
    const dead: string[] = [];
    for (const table of tables()) {
      for (const cmd of policies.get(table) ?? []) {
        if (cmd === "ALL") continue; // the general row filter, not a promise of all four
        if (!grants.get(table)?.has(cmd)) dead.push(`${table}: ${cmd} policy, no grant`);
      }
    }
    expect(dead.join(" | ")).toBe("");
  });
});
