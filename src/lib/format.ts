/**
 * The time zone is pinned, not left to the runtime (PF-086). Without it the server formats in its
 * own zone and the browser re-formats in the visitor's, so a server-rendered page and its hydrated
 * self disagree - React warns, and the date visibly changes after load. A date pinned to UTC also
 * stops an expiry shifting by a day either side of midnight.
 *
 * The timestamp says "UTC" rather than implying it. That is appended, not asked of Intl:
 * `timeZoneName` cannot be combined with `dateStyle`/`timeStyle`, and throws at construction.
 */
const dateTime = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});
const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });

export function formatDateTime(iso: string): string {
  return `${dateTime.format(new Date(iso))} UTC`;
}

export function formatDate(iso: string): string {
  return date.format(new Date(iso));
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}
