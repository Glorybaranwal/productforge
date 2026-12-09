import { readJson, withErrors } from "@/src/lib/http";
import { closeSprint } from "@/src/modules/sprints/service";
import { currentContext } from "@/src/modules/workspaces/service";

/**
 * POST /api/sprints/:id/close — `{ doneStoryCodes: string[] }` (PF-055). Records what the team
 * finished, carries the rest to the top of the next sprint, and returns the refreshed board.
 * 409 when the sprint is already closed; 400 when a code was never in it.
 */
export const POST = withErrors(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const ctx = await currentContext();
    return Response.json(await closeSprint(ctx, (await params).id, await readJson(request)));
  },
);
