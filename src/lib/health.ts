/**
 * The deployment smoke test (PF-128, PF-064).
 *
 * A deploy whose `NEXT_PUBLIC_SUPABASE_*` values were missing at build time answers every signed-in
 * request with "Something went wrong" and a 500: `authDriver` resolves to "demo", `DATA_DRIVER` is
 * postgres, and `dataBackend` throws a plain Error whose message reaches the platform log and
 * nothing else. The person looking at the broken page learns nothing. This says it out loud.
 *
 * It reports no secrets and no schema — the two driver names, whether the database answers, how many
 * migrations it records, and a SQLSTATE when a query fails. The driver is already observable from the
 * sign-in page, and a migration count says "not migrated" without naming a table.
 */
import { sql } from "drizzle-orm";

import { adminDb } from "@/src/db/client";
import { dataBackend } from "@/src/lib/data-backend";
import { logger, safeErrorMessage } from "@/src/lib/logger";
import { authDriver } from "@/src/lib/supabase/config";

export type Health = {
  ok: boolean;
  authDriver: string;
  dataDriver: string;
  database?: "up" | "down" | "not used";
  migrations?: number;
  /** A Postgres SQLSTATE when a query failed: `42P01` is "nothing has been migrated here". */
  code?: string | null;
  problem?: "drivers_disagree" | "store_driver_in_production" | "demo_auth_in_production";
};

export async function checkHealth(): Promise<Health> {
  let auth: string;
  try {
    auth = authDriver();
  } catch {
    auth = "invalid"; // AUTH_DRIVER is set to something that is neither "supabase" nor "demo"
  }

  let data: string;
  try {
    data = dataBackend();
  } catch (err) {
    // The mismatch this exists for: postgres data cannot work with demo auth (ADR-021).
    logger.error("Health: the data and auth drivers disagree", { error: safeErrorMessage(err) });
    return { ok: false, authDriver: auth, dataDriver: "postgres", problem: "drivers_disagree" };
  }

  const production = process.env.NODE_ENV === "production";

  if (data !== "postgres") {
    /**
     * In production the fallback store is not a mode, it is the fault. With no `DATA_DRIVER` the
     * app picks the **file** store (`src/db/store.ts`), which writes a JSON document to disk — and a
     * serverless filesystem is read-only outside /tmp, so the first write throws and every request
     * that touches data answers 500 while static pages keep rendering. That is precisely how the
     * first deploy of this app behaved, with no environment variables set at all.
     */
    if (production)
      return {
        ok: false,
        authDriver: auth,
        dataDriver: data,
        problem: "store_driver_in_production",
      };
    return { ok: true, authDriver: auth, dataDriver: data, database: "not used" };
  }

  // Postgres with demo auth cannot work either; `dataBackend` throws for it, so this is belt and
  // braces for a future where it stops throwing.
  if (production && auth !== "supabase")
    return { ok: false, authDriver: auth, dataDriver: data, problem: "demo_auth_in_production" };

  try {
    const rows = await adminDb().execute<{ n: number }>(
      sql`select count(*)::int as n from drizzle.__drizzle_migrations`,
    );
    const n = Number((rows as unknown as { n: number }[])[0]?.n ?? 0);
    return { ok: true, authDriver: auth, dataDriver: data, database: "up", migrations: n };
  } catch (err) {
    const code = (err as { code?: string }).code ?? null;
    logger.error("Health: the database did not answer", { code, error: safeErrorMessage(err) });
    return { ok: false, authDriver: auth, dataDriver: data, database: "down", code };
  }
}
