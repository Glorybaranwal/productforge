-- PF-124: two privileges no policy permits and no code uses, revoked so ADR-023's rule ("only what
-- the policies use") holds for every table. Both were already dead: with no policy allowing the
-- command, RLS matched no row, so nothing could be changed by them. Revoking them means a permissive
-- policy added later cannot quietly make them live.
--   source_documents: a source is written once and removed whole; nothing updates one.
--   discoveries: a discovery row is inserted and updated in place; nothing deletes one.
REVOKE UPDATE ON TABLE "public"."source_documents" FROM "authenticated";--> statement-breakpoint
REVOKE DELETE ON TABLE "public"."discoveries" FROM "authenticated";
