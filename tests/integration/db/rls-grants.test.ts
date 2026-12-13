/**
 * Table privileges (ADR-023). RLS filters rows, but not TRUNCATE, and Supabase grants every
 * privilege on new tables to `anon` and `authenticated`. These tests pin the hardened grants so a
 * future migration can't quietly reopen them.
 */
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { auditLogs, projects } from "@/src/db/schema";

import { createRlsDb, failure, type RlsHarness, USERS } from "./rls-harness";

let h: RlsHarness;

beforeAll(async () => {
  h = await createRlsDb();
}, 60_000);

afterAll(async () => {
  await h?.pg.close();
});

async function privileges(role: string): Promise<Record<string, string[]>> {
  const { rows } = await h.pg.query<{ table_name: string; privilege_type: string }>(
    `select table_name, privilege_type from information_schema.role_table_grants
     where table_schema = 'public' and grantee = $1 order by 1, 2`,
    [role],
  );
  const byTable: Record<string, string[]> = {};
  for (const r of rows) (byTable[r.table_name] ??= []).push(r.privilege_type);
  return byTable;
}

describe("table privileges (ADR-023)", () => {
  it("gives anonymous visitors nothing", async () => {
    expect(await privileges("anon")).toEqual({});
  });

  it("gives signed-in users only what the policies use; the audit trail is insert-only", async () => {
    const write = ["DELETE", "INSERT", "SELECT", "UPDATE"];
    expect(await privileges("authenticated")).toEqual({
      acceptance_criteria: write,
      // The run log is never deleted. Idempotency records were never changed either (ADR-027);
      // ADR-049 allows one exception, `completed_at`, as a column grant, which is not table-level
      // and so does not appear below. `result_id` stays unwritable.
      agent_runs: ["INSERT", "SELECT", "UPDATE"],
      // Only INSERT is table-level. Reading is a column grant over every column but `secret_hash`,
      // and revoking is a column grant on (revoked_at, last_used_at); neither shows here. The key
      // row itself is never deleted (ADR-036, PF-086).
      api_keys: ["INSERT"],
      audit_logs: ["INSERT", "SELECT"],
      clarifying_questions: write,
      // A discovery row is inserted and updated in place; nothing deletes one, so DELETE went with
      // 0018 (PF-124).
      discoveries: ["INSERT", "SELECT", "UPDATE"],
      // Epics, stories and PRD versions are never deleted (ADR-028, ADR-029).
      epics: ["INSERT", "SELECT", "UPDATE"],
      idempotency_records: ["INSERT", "SELECT"],
      // Review marks are written once; decided changes and settings are never deleted (ADR-030).
      impact_reviews: ["INSERT", "SELECT"],
      // A PRD version is never deleted (ADR-028).
      prds: ["INSERT", "SELECT", "UPDATE"],
      projects: write,
      requirement_changes: ["INSERT", "SELECT", "UPDATE"],
      requirements: write,
      // A source is written once and removed whole; nothing updates one, so UPDATE went with 0018
      // (PF-124).
      source_documents: ["DELETE", "INSERT", "SELECT"],
      sprint_items: write,
      sprint_settings: ["INSERT", "SELECT", "UPDATE"],
      sprints: write,
      stories: ["INSERT", "SELECT", "UPDATE"],
      technical_tasks: write,
      workspace_members: write,
      workspaces: write,
      // No rate_limit_hits: it is written only through adminDb(), so every privilege is revoked from
      // `authenticated` and `anon` and the table must not appear here at all (ADR-037).
    });
  });

  it("keeps a key's secret hash out of a member's reach (PF-086)", async () => {
    const { rows } = await h.pg.query<{ column_name: string }>(
      `select column_name from information_schema.column_privileges
       where table_schema = 'public' and table_name = 'api_keys'
         and grantee = 'authenticated' and privilege_type = 'SELECT' order by 1`,
    );
    const readable = rows.map((r) => r.column_name);
    // RLS picks rows, not columns. Without the column grant a `select *` carries the hash out.
    expect(readable).not.toContain("secret_hash");
    expect(readable).toContain("prefix");
    expect(readable).toContain("revoked_at");
  });

  it("stops any signed-in user, member or not, from emptying a table", async () => {
    for (const user of [USERS.ana, USERS.newbie]) {
      expect(await failure(h.as(user, (tx) => tx.execute(sql`truncate ${projects}`)))).toMatch(
        /permission denied/,
      );
      expect(await failure(h.as(user, (tx) => tx.delete(auditLogs)))).toMatch(/permission denied/);
    }
  });
});
