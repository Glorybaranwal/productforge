import { readJson, withErrors } from "@/src/lib/http";
import { exportJira, exportJiraFromQuery } from "@/src/modules/exports/service";
import { currentContext } from "@/src/modules/workspaces/service";

type Params = { params: Promise<{ id: string }> };
type File = { body: string; filename: string; contentType: string };

const download = ({ body, filename, contentType }: File) =>
  new Response(body, {
    headers: {
      "content-type": contentType,
      "content-disposition": `attachment; filename="${filename}"`,
    },
  });

/**
 * POST /api/projects/:id/exports/jira — `{ format: "csv" | "json", target: "cloud" | "datacenter",
 * includeTasks, subtaskType }` → the approved backlog as a Jira import file. Audit-logged.
 * 409 when no story is approved yet. Used by the export page, which posts a form.
 */
export const POST = withErrors(async (request: Request, { params }: Params) => {
  const ctx = await currentContext();
  return download(await exportJira(ctx, (await params).id, await readJson(request)));
});

/**
 * GET /api/projects/:id/exports/jira?format=csv&target=cloud&includeTasks=true&subtaskType=Sub-task
 * — the same file, with the options as query parameters, so a `read` key can fetch it (PF-087).
 *
 * The POST stays for the form. Enforcement is by HTTP method, and that invariant is worth more than
 * the duplication: exempting this path from it would weaken every route's guarantee. Generating an
 * export reads data and changes none; the audit row it appends is the exception documented in
 * `src/lib/auth-gate.ts`, which the PRD/backlog Markdown and traceability CSV routes already use.
 */
export const GET = withErrors(async (request: Request, { params }: Params) => {
  const ctx = await currentContext();
  const query = new URL(request.url).searchParams;
  return download(await exportJiraFromQuery(ctx, (await params).id, query));
});
