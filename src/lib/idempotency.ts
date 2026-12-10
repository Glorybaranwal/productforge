import { newId, nowIso } from "./ids";
import { agentRunRepository } from "@/src/modules/agent-runs/repository";
import type { WorkspaceContext } from "@/src/modules/workspaces/schema";

/** Reads the `Idempotency-Key` header (CLAUDE.md §8). Keys are opaque, up to 200 characters. */
export function idempotencyKeyFrom(request: Request): string | null {
  const key = request.headers.get("idempotency-key")?.trim();
  return key ? key.slice(0, 200) : null;
}

/**
 * Runs `work` once per (workspace, scope, key). A repeated request with the same key returns the
 * first result instead of starting a second run. Without a key, `work` always runs.
 */
export async function withIdempotency<T extends { id: string }>(
  ctx: WorkspaceContext,
  scope: string,
  key: string | null,
  work: () => Promise<T>,
  load: (id: string) => Promise<T | null>,
): Promise<{ result: T; replayed: boolean }> {
  if (key) {
    const existing = await agentRunRepository.findIdempotent(ctx, scope, key);
    const previous = existing && (await load(existing.resultId));
    if (previous) return { result: previous, replayed: true };
  }
  const result = await work();
  if (key) {
    await agentRunRepository.saveIdempotent(ctx, {
      workspaceId: ctx.workspace.id,
      scope,
      key,
      resultId: result.id,
      createdAt: nowIso(),
      completedAt: null,
    });
  }
  return { result, replayed: false };
}

/** Polls `read` for a short while. The gap it covers is one reserve-then-insert, not a model call. */
async function waitFor<T>(
  read: () => Promise<T | null>,
  tries = 20,
  everyMs = 50,
): Promise<T | null> {
  for (let i = 0; ; i++) {
    const value = await read();
    if (value || i >= tries) return value;
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
}

/**
 * The same, for work whose result id can be chosen up front — a single agent run (PF-104).
 *
 * `withIdempotency` reads the key, does the work, then records it, and the request that window
 * exists for is the one most likely to arrive twice: a second click on Generate. Here the key is
 * reserved first, carrying the id the run will be created with, so the primary key on
 * (workspace, operation, key) decides the race instead of the clock. Whoever loses gets the
 * winner's run back — in flight is fine, the page follows a run's progress anyway.
 */
export async function withReservedIdempotency<T extends { id: string }>(
  ctx: WorkspaceContext,
  scope: string,
  key: string | null,
  work: (reservedId: string) => Promise<T>,
  load: (id: string) => Promise<T | null>,
  /** How the reserved id is built. A pipeline reserves one id per stage it may run. */
  makeId: () => string = newId,
): Promise<{ result: T; replayed: boolean }> {
  if (!key) return { result: await work(makeId()), replayed: false };

  const recorded = await agentRunRepository.findIdempotent(ctx, scope, key);
  if (recorded) {
    const previous = await load(recorded.resultId);
    // Reserved but never created — a crash between the two. Finish it under the id on record,
    // so the key keeps pointing at the run it promised rather than starting a second one.
    return previous
      ? { result: previous, replayed: true }
      : { result: await work(recorded.resultId), replayed: false };
  }

  const reservedId = makeId();
  const won = await agentRunRepository.saveIdempotent(ctx, {
    workspaceId: ctx.workspace.id,
    scope,
    key,
    resultId: reservedId,
    createdAt: nowIso(),
    completedAt: null,
  });
  if (won) return { result: await work(reservedId), replayed: false };

  // Lost: the winner's record is the one that counts, and its run may still be going. It reserved
  // the key before creating the row, so give it a moment to appear rather than racing it.
  const winner = await agentRunRepository.findIdempotent(ctx, scope, key);
  const theirs = winner && (await waitFor(() => load(winner.resultId)));
  if (theirs) return { result: theirs, replayed: true };
  // Still nothing: the winner died between reserving and starting — or is simply slower than the
  // wait, which a real database makes likely, since the stage loads its context before it inserts
  // the run. Finish under the winner's id either way, so the key keeps the promise it made.
  const unfinished = winner?.resultId ?? reservedId;
  try {
    return { result: await work(unfinished), replayed: false };
  } catch (collision) {
    // Only reachable against a real database: the in-memory winner always beats the wait above.
    // It was alive after all, and the primary key refused us. That is the race working, not an
    // error worth showing: wait for its run once more and replay that.
    const late = await waitFor(() => load(unfinished));
    if (late) return { result: late, replayed: true };
    throw collision;
  }
}
