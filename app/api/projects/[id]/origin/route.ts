import { withErrors } from "@/src/lib/http";
import { getOriginMetrics } from "@/src/modules/impact/service";
import { currentContext } from "@/src/modules/workspaces/service";

/**
 * GET /api/projects/:id/origin — AI vs human tracking: what share of what the AI proposed a person
 * approved, and how much of it they edited first (the PRD's "AI artifact approval rate").
 */
export const GET = withErrors(
  async (_request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const ctx = await currentContext();
    return Response.json(await getOriginMetrics(ctx, (await params).id));
  },
);
