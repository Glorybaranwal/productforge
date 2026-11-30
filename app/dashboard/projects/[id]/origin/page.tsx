import type { Metadata } from "next";

import { OriginView } from "@/components/impact/origin-view";
import { orNotFound } from "@/src/lib/not-found";
import { getOriginMetrics } from "@/src/modules/impact/service";
import { getProject } from "@/src/modules/projects/service";
import { currentContext } from "@/src/modules/workspaces/service";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "AI vs human" };

export default async function OriginPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await currentContext();
  const [project, metrics] = await orNotFound(
    Promise.all([getProject(ctx, id), getOriginMetrics(ctx, id)]),
  );
  return <OriginView project={project} metrics={metrics} />;
}
