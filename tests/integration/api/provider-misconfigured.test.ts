/**
 * PF-123 through the API, and the way out of it.
 *
 * The guard in `getLLMClient` is only half the story. The other half is what a deploy with a
 * misspelled OPENAI_API_KEY looks like to the two people who meet it: the user, who needs a visible
 * message rather than a spinner that never stops, and the operator, who fixes the variable and
 * retries — with the same Idempotency-Key, because the page sends one per click and they will press
 * the same button again.
 */
import { beforeEach, describe, expect, it } from "vitest";

import * as discoveryRoute from "@/app/api/projects/[id]/discovery/route";
import { setLLMClient } from "@/src/ai/llm-client";
import { transact } from "@/src/db/store";
import { createProject } from "@/src/modules/projects/service";
import { addSource } from "@/src/modules/sources/service";
import { currentContext } from "@/src/modules/workspaces/service";
import { resetDb, validProject } from "@/tests/helpers/context";
import { BRIEF } from "@/tests/helpers/discovery";

let projectId: string;

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const req = () =>
  new Request("http://localhost/api", {
    method: "POST",
    headers: { "Idempotency-Key": "click-1" },
  });
const runs = () => transact((state) => state.agentRuns);
const keys = () => transact((state) => state.idempotencyKeys.length);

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

const noKey = { NODE_ENV: "production", OPENAI_API_KEY: undefined, AI_PROVIDER: undefined };

beforeEach(async () => {
  resetDb();
  setLLMClient(undefined); // so the real provider choice is made
  const ctx = await currentContext();
  projectId = (await createProject(ctx, validProject)).id;
  await addSource(ctx, projectId, { name: "Kickoff notes", text: BRIEF });
});

describe("PF-123: a production deploy with no AI key", () => {
  it("answers with the error envelope the page can show, and records no run", async () => {
    const res = await withEnv(noKey, () => discoveryRoute.POST(req(), params(projectId)));
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("INTERNAL");
    // The page renders this string verbatim (`useAction` → `action.error`), so it has to read as
    // something a user can act on: tell someone, not retry forever.
    expect(body.error.message).toMatch(/AI service isn't configured/);
    expect(body.error.message).not.toMatch(/OPENAI_API_KEY/); // the fix belongs in the log

    // Nothing was written: the guard runs before the run row is inserted, so there is no failed run
    // in the log pretending the model was asked.
    expect(await runs()).toHaveLength(0);
  });

  it("the same click, retried once the variable is set, does the work", async () => {
    await withEnv(noKey, () => discoveryRoute.POST(req(), params(projectId)));
    // The key was reserved before the work and survives the failure, carrying the id the run was
    // promised. `withReservedIdempotency` calls that "reserved but never created" — written for a
    // crash between the two, and a missing env var lands in the same branch.
    const reserved = await transact((state) => state.idempotencyKeys);
    expect(reserved).toHaveLength(1);

    const res = await withEnv({ ...noKey, AI_PROVIDER: "demo" }, () =>
      discoveryRoute.POST(req(), params(projectId)),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; replayed: boolean };
    expect(body).toMatchObject({ status: "succeeded", replayed: false });

    // One key, one run, and the run carries the id the key reserved: the retry finished the
    // promise rather than starting a second piece of work beside it.
    const after = await runs();
    expect(after.map((r) => r.status)).toEqual(["succeeded"]);
    expect(after[0]!.id).toBe(reserved[0]!.resultId);
    expect(await keys()).toBe(1);
  });
});
