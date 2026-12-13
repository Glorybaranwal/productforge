// `pnpm db:state` — read-only. What the database records as applied, against what is actually there.
//
// `db:migrate` decides what is pending purely by timestamp: the journal's `when` against the newest
// `created_at` in `drizzle.__drizzle_migrations`. A renumbered migration gets a new `when` and looks
// pending even when its effect is present, and anything with an earlier `when` looks applied even if
// it never ran. This prints both sides so the two can be compared.
import { readFileSync } from "node:fs";

import postgres from "postgres";

import { sslFor } from "../src/db/ssl.mjs";

try {
  process.loadEnvFile(".env.local");
} catch {
  // Fall back to the environment (CI).
}

const url = process.env.DATABASE_DIRECT_URL;
if (!url) {
  console.error("DATABASE_DIRECT_URL isn't set. Add it to .env.local (see .env.example).");
  process.exit(1);
}
let host = "the database";
try {
  host = new URL(url).host;
} catch {
  // Keep the generic name; never print the URL itself (it holds the password).
}

// What each recent migration should have left behind, so belief can be checked against reality.
const PROBES = [
  [
    "0014 origin_has_run checks (expect 6)",
    "select count(*)::int as n from pg_constraint where conname like '%_origin_has_run'",
  ],
  [
    "0015 sprints.closed_at",
    "select count(*)::int as n from information_schema.columns where table_name = 'sprints' and column_name = 'closed_at'",
  ],
  [
    "0015 sprints.completed_points",
    "select count(*)::int as n from information_schema.columns where table_name = 'sprints' and column_name = 'completed_points'",
  ],
  [
    "0015 sprints checks (expect 2)",
    "select count(*)::int as n from pg_constraint where conname in ('sprints_closed_together','sprints_completed_points')",
  ],
  [
    "0016 rate_limit_hits.hits default 0",
    "select count(*)::int as n from information_schema.columns where table_name = 'rate_limit_hits' and column_name = 'hits' and column_default like '0%'",
  ],
  [
    "0017 idempotency_records.completed_at",
    "select count(*)::int as n from information_schema.columns where table_name = 'idempotency_records' and column_name = 'completed_at'",
  ],
  [
    "0017 complete_self policy",
    "select count(*)::int as n from pg_policies where tablename = 'idempotency_records' and policyname = 'idempotency_records_complete_self'",
  ],
  [
    "0017 completed_at column grant",
    "select count(*)::int as n from information_schema.column_privileges where table_name = 'idempotency_records' and column_name = 'completed_at' and privilege_type = 'UPDATE' and grantee = 'authenticated'",
  ],
  // 0018 revoked two privileges no policy permitted (PF-124). Expect 0 for both: a count of 1 means
  // the revoke has not been applied here.
  [
    "0018 source_documents UPDATE revoked (expect 0)",
    "select count(*)::int as n from information_schema.role_table_grants where table_name = 'source_documents' and privilege_type = 'UPDATE' and grantee = 'authenticated'",
  ],
  [
    "0018 discoveries DELETE revoked (expect 0)",
    "select count(*)::int as n from information_schema.role_table_grants where table_name = 'discoveries' and privilege_type = 'DELETE' and grantee = 'authenticated'",
  ],
  // A CHECK validates the rows already there, so 0014 cannot apply while any row breaks it.
  [
    "rows breaking 0014 in epics",
    "select count(*)::int as n from epics where origin <> 'human' and agent_run_id is null",
  ],
  [
    "rows breaking 0014 in stories",
    "select count(*)::int as n from stories where origin <> 'human' and agent_run_id is null",
  ],
  [
    "rows breaking 0014 in acceptance_criteria",
    "select count(*)::int as n from acceptance_criteria where origin <> 'human' and agent_run_id is null",
  ],
  [
    "rows breaking 0014 in technical_tasks",
    "select count(*)::int as n from technical_tasks where origin <> 'human' and agent_run_id is null",
  ],
  [
    "rows breaking 0014 in requirements",
    "select count(*)::int as n from requirements where origin <> 'human' and agent_run_id is null",
  ],
  [
    "rows breaking 0014 in prds",
    "select count(*)::int as n from prds where origin <> 'human' and agent_run_id is null",
  ],
];

const sql = postgres(url, {
  prepare: false,
  max: 1,
  connect_timeout: 15,
  ssl: sslFor(url),
  onnotice: () => {},
});
let exitCode = 0;
try {
  const journal = JSON.parse(readFileSync("src/db/migrations/meta/_journal.json", "utf8"));
  let applied = [];
  try {
    applied = await sql`select created_at from drizzle.__drizzle_migrations order by created_at`;
  } catch (err) {
    if (err?.code !== "42P01" && err?.code !== "3F000") throw err;
    console.log("No drizzle.__drizzle_migrations table: nothing has been applied.");
  }
  const last = applied.length ? Number(applied.at(-1).created_at) : 0;
  const whens = new Set(journal.entries.map((e) => e.when));
  for (const r of applied)
    if (!whens.has(Number(r.created_at)))
      console.log(
        `! the database records a migration at ${r.created_at} that this journal does not contain.\n` +
          "  A renumbered migration leaves exactly this: its record keeps the old timestamp, so it\n" +
          "  looks pending, and anything older than it looks applied whether it ran or not.\n",
      );
  console.log(`${host}: ${applied.length} row(s) recorded, newest created_at ${last}\n`);
  console.log("journal entry                        when            recorded?  believed");
  for (const e of journal.entries) {
    const exact = applied.some((r) => Number(r.created_at) === e.when);
    console.log(
      `  ${e.tag.padEnd(34)} ${String(e.when).padEnd(15)} ${(exact ? "yes" : "no").padEnd(10)} ${e.when > last ? "PENDING" : "applied"}`,
    );
  }
  console.log("\nis it actually there?");
  for (const [label, query] of PROBES) {
    const [row] = await sql.unsafe(query);
    console.log(`  ${label.padEnd(44)} ${row.n}`);
  }
  // Whose rows are the ones 0014 cannot cover? A row breaking it can no longer be updated at all --
  // NOT VALID skips the first scan, not later writes -- so these are frozen until PF-112 (ADR-051).
  const [{ n: frozen }] = await sql`select count(*)::int as n from requirements
    where origin <> 'human' and agent_run_id is null`;
  if (frozen > 0) {
    console.log(`\n${frozen} requirement(s) cannot be updated until PF-112 settles them:`);
    const rows = await sql`select p.name as project, r.origin, count(*)::int as rows,
        bool_or(d.agent_run_id is not null) as project_has_a_run
      from requirements r
      join projects p on p.id = r.project_id
      left join discoveries d on d.project_id = r.project_id
      where r.origin <> 'human' and r.agent_run_id is null
      group by p.name, r.origin order by p.name`;
    for (const r of rows)
      console.log(
        `  ${String(r.project).slice(0, 44).padEnd(46)} ${String(r.origin).padEnd(10)} ${String(r.rows).padStart(3)} rows   discovery run on the project: ${r.project_has_a_run ? "yes" : "no"}`,
      );
  }
} catch (err) {
  console.error(`✗ Couldn't read the state: ${err instanceof Error ? err.message : String(err)}`);
  exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
process.exit(exitCode);
