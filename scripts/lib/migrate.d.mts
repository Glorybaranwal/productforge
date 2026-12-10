export function pendingMigrations(
  journal: { entries: { tag: string; when: number }[] },
  lastCreatedAt: number,
): string[];
export function unknownRecords(
  journal: { entries: { when: number }[] },
  recordedAts: number[],
): number[];
export function describeDbError(err: unknown): string;
