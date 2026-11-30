-- PF-089. A member's display name on their membership row, so a teammate's API key can show a name
-- instead of `Member 1a2b3c4d`.
--
-- Denormalised deliberately. Names live in `auth.users`, which the `authenticated` role cannot read,
-- and `workspace_members` already has a select policy letting a member see their teammates' rows --
-- so the name arrives under the policy that already governs the membership, with no new policy, no
-- endpoint reading the auth schema, and no RLS-bypassing connection on a read path.
--
-- Nullable: a row written before this has no name, and every reader falls back to the short id.
-- The column inherits the table-level grants from 0003, so no GRANT is needed here.
ALTER TABLE "public"."workspace_members" ADD COLUMN "name" varchar(80);--> statement-breakpoint
-- One-time backfill, so the names show on members who already exist rather than only on ones added
-- from now on. A migration runs privileged, so it may read `auth.users`; the app never does.
--
-- This mirrors `displayName` in src/lib/session.ts (full_name, then name, then user_name, then the
-- email's local part). The rule lives there; this is a copy for one backfill, not a second home for
-- it -- new rows get their name from the verified session, so the two cannot drift going forward.
UPDATE "public"."workspace_members" AS m
SET "name" = left(
  coalesce(
    nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(u.raw_user_meta_data ->> 'name'), ''),
    nullif(btrim(u.raw_user_meta_data ->> 'user_name'), ''),
    nullif(split_part(u.email, '@', 1), ''),
    'Member'
  ),
  80
)
FROM "auth"."users" AS u
WHERE u.id = m.user_id AND m."name" IS NULL;
