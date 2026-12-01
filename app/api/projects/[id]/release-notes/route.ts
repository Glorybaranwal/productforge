import { withErrors } from "@/src/lib/http";
import { getReleaseNotes, getReleaseNotesMarkdown } from "@/src/modules/impact/service";
import { currentContext } from "@/src/modules/workspaces/service";

/**
 * GET /api/projects/:id/release-notes — what changed between the PRD versions the team approved.
 * `?format=md` returns it as a Markdown file; the default is the structured notes.
 */
export const GET = withErrors(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const ctx = await currentContext();
    const projectId = (await params).id;
    if (new URL(request.url).searchParams.get("format") !== "md") {
      return Response.json(await getReleaseNotes(ctx, projectId));
    }
    const { markdown, filename } = await getReleaseNotesMarkdown(ctx, projectId);
    return new Response(markdown, {
      headers: {
        "content-type": "text/markdown; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
      },
    });
  },
);
