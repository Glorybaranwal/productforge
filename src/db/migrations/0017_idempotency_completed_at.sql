-- PF-110 / ADR-049: a repeat of a key has to tell "the work is still running" from "the work
-- finished, with fewer results than the ids it reserved". The record now says when its work
-- finished. Existing rows stay null, which reads as unknown, so a repeat waits as it did before.
ALTER TABLE "idempotency_records" ADD COLUMN "completed_at" timestamp with time zone;--> statement-breakpoint
CREATE POLICY "idempotency_records_complete_self" ON "idempotency_records" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (private.is_member("idempotency_records"."workspace_id") and "idempotency_records"."created_by" = (select auth.uid())) WITH CHECK (private.is_member("idempotency_records"."workspace_id") and "idempotency_records"."created_by" = (select auth.uid()));--> statement-breakpoint
-- Hand edit, like 0005's grants: 0005 revoked UPDATE on this table from signed-in users, so the
-- policy above cannot work without a grant. One column only -- result_id must stay unwritable,
-- which `rls-writes` proves by trying to hijack it.
GRANT UPDATE ("completed_at") ON TABLE "public"."idempotency_records" TO "authenticated";
