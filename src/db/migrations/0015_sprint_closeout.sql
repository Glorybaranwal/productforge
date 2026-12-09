-- PF-055. Closing a sprint records what the team actually finished, so later velocity is measured
-- rather than guessed from the 5-points-per-person starting rule (ADR-017).
--
-- Both columns move together: a closed sprint always carries its measurement, and an open one
-- carries neither. The check makes a half-closed row impossible rather than merely unlikely.
ALTER TABLE "public"."sprints" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "public"."sprints" ADD COLUMN "completed_points" integer;--> statement-breakpoint
ALTER TABLE "public"."sprints" ADD CONSTRAINT "sprints_closed_together" CHECK (("sprints"."closed_at" is null) = ("sprints"."completed_points" is null));--> statement-breakpoint
ALTER TABLE "public"."sprints" ADD CONSTRAINT "sprints_completed_points" CHECK ("sprints"."completed_points" is null or "sprints"."completed_points" >= 0);
