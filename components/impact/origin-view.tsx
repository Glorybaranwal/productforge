import Link from "next/link";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { plural } from "@/src/lib/format";
import type { OriginKind, OriginMetrics } from "@/src/modules/impact/origin";
import type { Project } from "@/src/modules/projects/schema";

const LABEL: Record<OriginKind, string> = {
  requirements: "Requirements",
  prd: "PRD",
  stories: "Stories",
};

const percent = (value: number | null) => (value === null ? "—" : `${Math.round(value * 100)}%`);

/** AI vs human tracking (M6): the PRD's "AI artifact approval rate", read off this project's rows. */
export function OriginView({ project, metrics }: { project: Project; metrics: OriginMetrics }) {
  const t = metrics.total;
  const decided = t.aiApproved + t.aiRejected;
  const base = `/dashboard/projects/${project.id}`;
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link href={base} className="text-sm text-muted-foreground hover:text-foreground">
          ← {project.name}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">AI vs human</h1>
          {t.meetsTarget !== null && (
            <Badge variant={t.meetsTarget ? "default" : "secondary"}>
              {t.meetsTarget ? "Meets the target" : "Below the target"}
            </Badge>
          )}
        </div>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Of what the AI proposed and someone has since decided, how much they approved. An edit
          does not move an artifact out of the AI&apos;s column — it stays the AI&apos;s proposal,
          marked as one a person had to change. Every version of one requirement or story counts
          once.
        </p>
      </div>

      <section aria-label="Approval rate" className="rounded-xl border bg-card p-5">
        {decided === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing decided yet.{" "}
            {t.aiPending > 0
              ? `${plural(t.aiPending, "AI artifact")} ${t.aiPending === 1 ? "is" : "are"} waiting for a review.`
              : "Generate a draft and approve or reject it, and the rate appears here."}
          </p>
        ) : (
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
            <span className="text-4xl font-semibold tabular-nums">{percent(t.approvalRate)}</span>
            <span className="text-sm text-muted-foreground">
              approved of {plural(decided, "decided AI artifact")} · target {percent(t.target)}
              {t.aiPending > 0 && ` · ${t.aiPending} still waiting, left out of the rate`}
            </span>
          </div>
        )}
        <dl className="mt-5 grid gap-x-8 gap-y-3 border-t pt-4 text-sm sm:grid-cols-4">
          <Fact label="Taken as it came" value={String(t.aiTakenAsIs)} />
          <Fact label="Edited first" value={String(t.aiEdited)} />
          <Fact label="Rejected" value={String(t.aiRejected)} />
          <Fact
            label="Written by a person"
            value={
              metrics.humanShare === null
                ? String(t.humanWritten)
                : `${t.humanWritten} (${percent(metrics.humanShare)})`
            }
          />
        </dl>
      </section>

      <section aria-label="By artifact" className="space-y-3">
        <h2 className="text-lg font-semibold">By artifact</h2>
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th scope="col" className="px-4 py-2 font-medium">
                  Artifact
                </th>
                <Head>Proposed</Head>
                <Head>Approved</Head>
                <Head>Rejected</Head>
                <Head>Waiting</Head>
                <Head>Edited</Head>
                <Head>Rate</Head>
                <Head>By a person</Head>
              </tr>
            </thead>
            <tbody>
              {metrics.byKind.map((kind) => (
                <tr key={kind.kind} className="border-b last:border-0">
                  <th scope="row" className="px-4 py-2 text-left font-medium">
                    {LABEL[kind.kind]}
                  </th>
                  <Cell value={kind.aiProposed} />
                  <Cell value={kind.aiApproved} />
                  <Cell value={kind.aiRejected} />
                  <Cell value={kind.aiPending} />
                  <Cell value={kind.aiEdited} />
                  <Cell text={percent(kind.approvalRate)} />
                  <Cell value={kind.humanWritten} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">
          A rate of — means nothing of that kind has been decided yet.
        </p>
      </section>
    </div>
  );
}

function Head({ children }: { children: ReactNode }) {
  return (
    <th scope="col" className="px-4 py-2 text-right font-medium">
      {children}
    </th>
  );
}

function Cell({ value, text }: { value?: number; text?: string }) {
  return <td className="px-4 py-2 text-right tabular-nums">{text ?? value}</td>;
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}
