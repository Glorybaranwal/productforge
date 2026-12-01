"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { plural } from "@/src/lib/format";
import type { BoardSprint } from "@/src/modules/sprints/board";

/**
 * Closing a sprint (PF-055): the PM ticks what the team actually finished, and everything else
 * carries over to the top of the next sprint.
 *
 * Nothing is ticked to begin with. Delivery isn't a status this app tracks, so this list is the
 * only evidence the measured velocity is ever built from, and a default of "all done" would
 * quietly inflate it the first time someone closed a sprint in a hurry.
 */
export function CloseSprintPanel({
  sprint,
  busy,
  onConfirm,
  onCancel,
}: {
  sprint: BoardSprint;
  busy: boolean;
  onConfirm: (doneStoryCodes: string[]) => void;
  onCancel: () => void;
}) {
  const [done, setDone] = useState<string[]>([]);
  const toggle = (code: string) =>
    setDone((was) => (was.includes(code) ? was.filter((c) => c !== code) : [...was, code]));
  const points = sprint.stories
    .filter((s) => done.includes(s.code))
    .reduce((n, s) => n + (s.points ?? 0), 0);
  const carried = sprint.stories.length - done.length;
  return (
    <section
      aria-label={`Close sprint ${sprint.number}`}
      className="space-y-3 rounded-lg border border-primary/40 bg-primary/5 p-3"
    >
      <p className="text-xs text-muted-foreground">
        Tick what the team finished. The rest moves to the top of sprint {sprint.number + 1}, and
        the points you tick become this sprint&apos;s recorded velocity.
      </p>
      <ul className="space-y-1.5">
        {sprint.stories.map((s) => (
          <li key={s.code}>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={done.includes(s.code)}
                disabled={busy}
                onChange={() => toggle(s.code)}
              />
              <span>
                <b className="font-medium">{s.code}</b> {s.title}
                {s.points !== null && (
                  <span className="text-muted-foreground"> · {s.points} pts</span>
                )}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <p className="text-xs" aria-live="polite">
        {plural(points, "point")} finished ·{" "}
        {carried === 0
          ? "nothing carries over"
          : `${plural(carried, "story", "stories")} ${carried === 1 ? "carries" : "carry"} over`}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy} onClick={() => onConfirm(done)}>
          Close sprint {sprint.number}
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}
