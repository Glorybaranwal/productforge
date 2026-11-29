/** Hand-written because .mjs is shared by the Next.js app and the plain-node db:* scripts. */

export const DEFAULT_CA_FILE: string;

/** postgres.js `ssl`: TLS options to verify the server, false for a local database, or undefined
 *  to let the URL's own sslmode decide. Throws when a remote host has no CA to check against. */
export function sslFor(
  url: string,
): { ca: string; rejectUnauthorized: true; servername?: string } | false | undefined;

/** Clears the memoised CA. Only for tests, which change the env between cases. */
export function resetCaCache(): void;
