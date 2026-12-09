/**
 * Delimiters for untrusted text in prompts (CLAUDE.md §7.8).
 *
 * Text people typed or uploaded is data, never instructions, and the delimiters are the whole
 * mechanism that says so. Untrusted text therefore may not contain any delimiter this product
 * uses — not only the one wrapping it. Escaping just its own closing tag let a story title forge
 * a reviewer note, and a file name forge a second source (ADR-045, PF-100).
 */

/** Every tag the stage prompts use as a delimiter. */
export const BLOCK_NAMES = [
  "answers",
  "change",
  "clarifications",
  "discovery",
  "existing_backlog",
  "items",
  "note",
  "prd",
  "rejected",
  "requirements",
  "source",
  "stories",
  "target",
] as const;

const DELIMITERS = new RegExp(`<(/?)(${BLOCK_NAMES.join("|")})\\b`, "gi");

/** Neutralises every delimiter, so untrusted text can neither open nor close a block. */
export const escapeUntrusted = (text: string) => text.replace(DELIMITERS, "<\\$1$2");

/** Wraps untrusted text in a named, delimited block. */
export const block = (name: string, body: string) =>
  `<${name}>\n${escapeUntrusted(body)}\n</${name}>`;

/**
 * An untrusted value going inside a tag's attribute. Quotes, angle brackets and line breaks are
 * the only characters that can end the attribute or the tag, so they go; the rest is left alone.
 */
export const attr = (value: string) => value.replace(/[<>"]/g, "'").replace(/\s+/g, " ").trim();

/**
 * An untrusted value going on a bare header line, outside every block. It cannot be allowed to
 * add lines of its own, and nothing there should look like a delimiter.
 */
export const headerValue = (value: string) => escapeUntrusted(value.replace(/\s+/g, " ").trim());
