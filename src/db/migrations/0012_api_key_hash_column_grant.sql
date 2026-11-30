-- PF-086 (SEC, ADR-036 follow-up). Grant-only, hand-written: the schema is unchanged, so there is no
-- new drizzle snapshot.
--
-- `api_keys` held a table-level SELECT for `authenticated`, so `secret_hash` came back with any
-- `select *`. RLS decides which rows a member sees; it says nothing about which columns. The
-- repository now names its columns, and this makes that the only thing that works: the member's
-- SELECT is narrowed to the ten columns the app shows, so a future `select *` fails loudly rather
-- than quietly carrying the hash into the app.
--
-- The verify path reads `secret_hash` through `adminDb()`, which is not `authenticated` and is
-- unaffected.
REVOKE SELECT ON TABLE "public"."api_keys" FROM "authenticated";--> statement-breakpoint
GRANT SELECT ("id", "workspace_id", "user_id", "name", "prefix", "scope", "created_at", "last_used_at", "expires_at", "revoked_at") ON TABLE "public"."api_keys" TO "authenticated";
