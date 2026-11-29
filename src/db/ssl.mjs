// TLS for database connections (ADR-023, PF-067). Shared by the app (src/db/client.ts) and db:*.
import { readFileSync } from "node:fs";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/** Shipped with the app, as PF-067 asks; overridden by DATABASE_CA_CERT_FILE or _CERT. */
export const DEFAULT_CA_FILE = "certs/supabase-prod-ca.crt";

let cached;

/**
 * Supabase's CA, as PEM. Supabase signs database certificates with its own CA, not a publicly
 * trusted one, so the system trust store cannot check them: without this, verification can only be
 * turned off. Download it from the project's Settings → Database → SSL Configuration.
 *
 * `DATABASE_CA_CERT` holds the PEM itself (for a host that has no file system to ship to, such as
 * a serverless deploy); `DATABASE_CA_CERT_FILE` points at one.
 */
function caCertificate() {
  if (cached !== undefined) return cached;
  const inline = process.env.DATABASE_CA_CERT;
  // A PEM must end in a newline for OpenSSL to read its last certificate, and an env var set from
  // a shell or a deploy dashboard often loses it.
  if (inline?.trim()) return (cached = pem(inline.replace(/\\n/g, "\n")));
  const file = process.env.DATABASE_CA_CERT_FILE?.trim() || DEFAULT_CA_FILE;
  try {
    return (cached = pem(readFileSync(file, "utf8")));
  } catch {
    return (cached = null);
  }
}

function pem(text) {
  const trimmed = text.trim();
  return trimmed === "" ? null : `${trimmed}\n`;
}

/** Only for tests, which set the env vars between cases. */
export function resetCaCache() {
  cached = undefined;
}

/**
 * The postgres.js `ssl` option for a connection string.
 *
 * Remote hosts get the certificate checked against Supabase's CA and the hostname matched — what
 * Postgres calls `verify-full` — so a machine pretending to be the database is refused. `require`
 * encrypts but verifies nothing, which stops a passive listener and not an active one.
 *
 * A database on this machine (local Supabase, PF-010) is unencrypted, and an `sslmode`/`ssl`
 * parameter in the URL itself wins, so `undefined` is returned and postgres.js reads it there.
 */
export function sslFor(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    parsed = null;
  }
  if (parsed) {
    if (parsed.searchParams.has("sslmode") || parsed.searchParams.has("ssl")) return undefined;
    if (LOCAL_HOSTS.has(parsed.hostname)) return false;
  }
  const ca = caCertificate();
  if (!ca) {
    throw new Error(
      `No database CA certificate, so the server's identity cannot be checked.\n` +
        `Download it from Supabase → Settings → Database → SSL Configuration and save it as ` +
        `${DEFAULT_CA_FILE}, or set DATABASE_CA_CERT_FILE / DATABASE_CA_CERT.\n` +
        `Supabase signs with its own CA, so the system trust store cannot verify it.`,
    );
  }
  // rejectUnauthorized checks the chain; servername makes Node match the hostname too.
  return { ca, rejectUnauthorized: true, ...(parsed ? { servername: parsed.hostname } : {}) };
}
