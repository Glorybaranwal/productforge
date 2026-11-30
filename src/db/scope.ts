/**
 * Where workspaces, projects and the audit trail live, and the transaction a repository call runs
 * in (PF-015, ADR-022). Server only.
 *
 * `DATA_DRIVER=postgres` keeps them in Supabase Postgres, read and written as the signed-in user so
 * RLS applies (ADR-020). Anything else keeps them in the demo store (ADR-011). Modules without
 * tables yet stay in the demo store either way.
 */
import { sql } from "drizzle-orm";

import type { Session } from "@/src/lib/auth";
import { type DataBackend, dataBackend } from "@/src/lib/data-backend";
import { AppError } from "@/src/lib/errors";
import { logger } from "@/src/lib/logger";

import { type DbSession, type Tx, withUser } from "./client";

// Defined in `src/lib/data-backend.ts` so a page can read the setting without this module;
// re-exported here because server code has always imported both from `@/src/db/scope` (PF-080).
export { type DataBackend, dataBackend };

/** Who is acting, and the open transaction if a unit of work started one. */
export type Scope = { session: Session; tx?: Tx };

/** A scope inside a workspace. Every service context (`WorkspaceContext`) is one. */
export type WorkspaceScope = Scope & { workspace: { id: string } };

/** ISO strings → Date for the given keys of a domain patch, so it can be written to timestamp columns. */
export function withDates<T extends Record<string, unknown>>(patch: T, keys: readonly string[]) {
  const out: Record<string, unknown> = { ...patch };
  for (const key of keys) {
    const value = out[key];
    if (typeof value === "string") out[key] = new Date(value);
  }
  return out;
}

/** Date → ISO string (or null), for mapping rows back to domain types. */
export const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);

/**
 * Serialises writes to one project inside a transaction (e.g. two runs picking the next FR code at
 * once). Released when the transaction ends.
 */
export async function lockProject(tx: Tx, projectId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${projectId}, 1))`);
}

export type UserRunner = <T>(session: DbSession, fn: (tx: Tx) => Promise<T>) => Promise<T>;
let runAsUser: UserRunner = withUser;

/** Tests run the Postgres repositories on PGlite. `null` restores `withUser`. */
export function setUserRunner(runner: UserRunner | null): void {
  runAsUser = runner ?? withUser;
}

const dbSession = (session: Session): DbSession => ({
  userId: session.userId,
  email: session.email || null,
});

// postgres.js names the constraint `constraint_name`; PGlite (tests) names it `constraint`.
type PgErrorFields = { code?: unknown; constraint_name?: unknown; constraint?: unknown };

/** The Postgres error inside a driver or Drizzle error, if there is one. */
function pgError(err: unknown): PgErrorFields | null {
  for (let e = err; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    if (typeof (e as PgErrorFields).code === "string") return e as PgErrorFields;
  }
  return null;
}

/** Postgres refused a write under RLS: the app's own role check should have caught it first. */
const isRlsDenial = (err: unknown) => pgError(err)?.code === "42501";

/** The write broke the named unique constraint or index. */
export const isUniqueViolation = (err: unknown, constraint: string) => {
  const e = pgError(err);
  return e?.code === "23505" && (e.constraint_name ?? e.constraint) === constraint;
};

/** A transaction slower than this is logged, so performance regressions show up (ADR-023). */
export const SLOW_TX_MS = 1500;

/**
 * A connection that times out while opening (TCP, TLS or sign-in) never started the transaction, so
 * it's safe to try once more. Seen on the first page after a restart, when a render opens several
 * encrypted connections at once and one stalls in its handshake.
 */
const isConnectTimeout = (err: unknown) => pgError(err)?.code === "CONNECT_TIMEOUT";

async function run<T>(scope: Scope, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const started = performance.now();
  try {
    try {
      return await runAsUser(dbSession(scope.session), fn);
    } catch (err) {
      if (!isConnectTimeout(err)) throw err;
      logger.warn("Database connection timed out while opening; retrying once");
      return await runAsUser(dbSession(scope.session), fn);
    }
  } catch (err) {
    if (isRlsDenial(err)) {
      const denied = new AppError("FORBIDDEN", "You don't have access to do that");
      // Keep the driver's error: a missing GRANT is 42501 too, and without this a column nobody
      // granted is indistinguishable from a policy refusing. `cause` is not part of the API error
      // shape ({ code, message, details }), so it never reaches a client (PF-086).
      denied.cause = err;
      throw denied;
    }
    throw err;
  } finally {
    const ms = Math.round(performance.now() - started);
    if (ms >= SLOW_TX_MS) logger.warn("Slow database transaction", { ms });
    else logger.debug("Database transaction", { ms });
  }
}

/** Runs `fn` in the scope's open transaction, or in a new one as the scope's user. */
export function inUserTx<T>(scope: Scope, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return scope.tx ? fn(scope.tx) : run(scope, fn);
}

/**
 * Makes several repository calls one transaction in Postgres: all saved or none (e.g. a project and
 * its audit entry). The demo store just runs them.
 */
export function unitOfWork<S extends Scope, T>(scope: S, fn: (scope: S) => Promise<T>): Promise<T> {
  if (scope.tx || dataBackend() !== "postgres") return fn(scope);
  return run(scope, (tx) => fn({ ...scope, tx }));
}

/** Postgres rejects malformed uuids with an error; a lookup by one simply finds nothing. */
export const isUuid = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
