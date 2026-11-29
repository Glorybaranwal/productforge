import { readFileSync } from "node:fs";

import { defineConfig } from "drizzle-kit";

// drizzle-kit doesn't read .env.local on its own (Node ≥ 20.12).
try {
  process.loadEnvFile(".env.local");
} catch {
  // No .env.local: use the environment as it is (CI).
}

/**
 * `pnpm db:generate` writes SQL migrations from src/db/schema; `pnpm db:migrate` applies them.
 * Migrations use the session pooler or a direct connection (ADR-005), never the transaction pooler.
 */
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema/index.ts",
  out: "./src/db/migrations",
  dbCredentials: { url: process.env.DATABASE_DIRECT_URL ?? "", ssl: sslOption() },
  // Supabase's own roles (anon, authenticated, service_role…) exist already; never create or drop them.
  entities: { roles: { provider: "supabase" } },
  strict: true,
  verbose: true,
});

/**
 * Certificate checks for drizzle-kit, matching src/db/ssl.mjs (ADR-023). Repeated rather than
 * imported because drizzle-kit may load this config as CommonJS, where importing an .mjs fails.
 *
 * Supabase signs with its own CA, so the PEM has to be supplied; see certs/README.md.
 */
function sslOption(): false | { ca: string; rejectUnauthorized: true } | undefined {
  const url = process.env.DATABASE_DIRECT_URL ?? "";
  try {
    const { hostname, searchParams } = new URL(url);
    if (searchParams.has("sslmode") || searchParams.has("ssl")) return undefined;
    if (["localhost", "127.0.0.1", "[::1]"].includes(hostname)) return false;
  } catch {
    // Unparseable: fall through and verify, which is the safe side.
  }
  const inline = process.env.DATABASE_CA_CERT?.trim();
  if (inline) return { ca: inline.replace(/\\n/g, "\n"), rejectUnauthorized: true };
  try {
    const file = process.env.DATABASE_CA_CERT_FILE?.trim() || "certs/supabase-prod-ca.crt";
    return { ca: readFileSync(file, "utf8"), rejectUnauthorized: true };
  } catch {
    // No certificate here. `db:generate` reads the schema and never connects, so it must keep
    // working; a command that does connect then fails on its own, because Supabase refuses a
    // plain connection. Never an unverified one.
    return undefined;
  }
}
