/** Hand-written: this is .mjs so the CLI and the unit test can share it without a build step. */
export type Finding = { rule: string; what: string; sample: string; line: number };
export const PATTERNS: { rule: string; what: string; re: RegExp }[];
export function mask(value: string): string;
export function scanText(text: string): Finding[];
