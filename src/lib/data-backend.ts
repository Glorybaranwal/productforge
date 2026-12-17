/**
 * Which store the app reads and writes (ADR-022). A pure read of the environment, so it lives in
 * `src/lib` beside `authDriver` rather than in `src/db/scope.ts`: a page or layout that only needs
 * to know the setting can ask without pulling the database client into its module graph, and
 * without suppressing the "UI reads data through services" lint rule (PF-080).
 *
 * `src/db/scope.ts` re-exports both names, so server code already importing them is unaffected.
 */
import { authDriver } from "@/src/lib/supabase/config";

export type DataBackend = "store" | "postgres";

type Env = Record<string, string | undefined>;

export function dataBackend(env: Env = process.env): DataBackend {
  if (env.DATA_DRIVER !== "postgres") return "store";
  // RLS needs a real Supabase user; demo mode's user doesn't exist in auth.users.
  if (authDriver(env) !== "supabase") {
    throw new Error(
      "DATA_DRIVER=postgres needs Supabase sign-in (ADR-021): unset AUTH_DRIVER=demo",
    );
  }
  return "postgres";
}
