import { checkHealth } from "@/src/lib/health";

/**
 * GET /api/health — is this deployment wired up? Unauthenticated on purpose: it has to answer when
 * authentication is the thing that is broken (PF-128). 200 when healthy, 503 when not.
 */
export async function GET(): Promise<Response> {
  const health = await checkHealth();
  return Response.json(health, { status: health.ok ? 200 : 503 });
}
