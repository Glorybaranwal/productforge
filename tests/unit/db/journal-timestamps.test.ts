/**
 * A migration's `when` is immutable once it has been applied anywhere (ADR-050, PF-127).
 *
 * Drizzle decides what is pending purely by timestamp: `pendingMigrations` keeps the journal entries
 * whose `when` is greater than the newest one the database records. So editing the `when` of a
 * migration that has already run makes the database hold a record the journal cannot explain — which
 * is what `db:migrate`'s guard refuses, after the fact, on someone's production database.
 *
 * It has happened twice. First when PR #23 renumbered a migration (ADR-050). Then on 13 December,
 * when restoring Drizzle's files from the merge base rebuilt the journal and gave 0018 a fresh
 * timestamp hours after 0018 had been applied. Both were caught by the guard at deploy time; this
 * catches it at commit time instead.
 *
 * Adding a migration adds a line here. Changing a line that is already here is the mistake.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/** Read rather than imported: a JSON import needs an attribute in plain node but not in vitest. */
const journal = JSON.parse(readFileSync("src/db/migrations/meta/_journal.json", "utf8")) as {
  entries: { tag: string; when: number }[];
};

const APPLIED: Record<string, number> = {
  "0000_bitter_flatman": 1795102598703,
  "0001_rls_helpers": 1795105523620,
  "0002_late_meteorite": 1795105584661,
  "0003_harden_grants": 1795110548005,
  "0004_discovery_data": 1795147336358,
  "0005_run_log": 1795158095948,
  "0006_prds": 1795166798238,
  "0007_backlog": 1795175551615,
  "0008_planning_and_changes": 1795176343031,
  "0009_validate_run_links": 1795177008287,
  "0010_api_keys": 1795177900000,
  "0011_rate_limits": 1795178800000,
  "0012_api_key_hash_column_grant": 1795180000000,
  "0013_member_name": 1795181000000,
  "0014_origin_has_run": 1795250000001,
  "0015_sprint_closeout": 1795250000000,
  "0016_rate_limit_hits_default": 1796817994604,
  "0017_idempotency_completed_at": 1796888254755,
  "0018_revoke_unused_grants": 1797140989869,
  "0019_story_embedding": 1797174429577,
};

describe("PF-127: the migration journal's timestamps", () => {
  it("has not changed the `when` of any migration that already exists", () => {
    const actual = Object.fromEntries(journal.entries.map((e) => [e.tag, e.when]));
    for (const [tag, when] of Object.entries(APPLIED)) expect(actual[tag]).toBe(when);
  });

  it("lists every entry here, so a new migration cannot slip in unrecorded", () => {
    expect(journal.entries.map((e) => e.tag)).toEqual(Object.keys(APPLIED));
  });

  it("gives each entry a timestamp above everything before it except the 0014/0015 repair", () => {
    // ADR-050 deliberately gave 0014 a `when` one millisecond *above* 0015's, so that 0014 still read
    // as pending after 0015 had been applied under a different number. 0015 is therefore the one
    // entry that sits below its predecessor, and the list is not globally ascending. What must hold
    // is the rule Drizzle actually uses: every other migration sorts after every older one.
    const whens = journal.entries.map((e) => e.when);
    const repaired = journal.entries.findIndex((e) => e.tag === "0015_sprint_closeout");
    for (let i = 1; i < whens.length; i++) {
      if (i === repaired) continue;
      expect(whens[i]).toBeGreaterThan(Math.max(...whens.slice(0, i)));
    }
  });
});
