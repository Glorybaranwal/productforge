-- PF-103 (CLAUDE.md §7.3). Rule 3 says every generated row carries its `agent_run_id`. The column
-- is nullable, and rightly so — a row a person wrote by hand has no run — but nothing said the
-- other half, so `origin = 'ai'` with no run at all inserted happily. The services always set it;
-- the database did not require it, which makes the rule a habit rather than an invariant, and the
-- next write path to forget it would leave a row nothing can trace back to the run that wrote it.
--
-- Added as six identical checks rather than a trigger: a check is declarative, costs nothing on
-- read, and shows up in the catalogue beside the other rules each table already states.
--
-- Hand-written: drizzle-kit cannot run in this environment (its esbuild binary is built for the
-- developer's platform), so `pnpm db:generate` should be run once on a machine where it can, to
-- confirm it reports no pending changes against this snapshot.
--
-- NOT VALID, like 0005's foreign keys: production holds 12 rows written before anything enforced
-- this, so validating them here would refuse the whole migration and leave the rule unenforced for
-- every future write as well. NOT VALID binds inserts and updates immediately and leaves the
-- existing rows alone. PF-112 investigates those rows and runs VALIDATE CONSTRAINT after, which is
-- when the rule covers the whole table. Drizzle does not model NOT VALID, so the snapshot is
-- unchanged and db:generate still reports nothing pending.
ALTER TABLE "public"."epics" ADD CONSTRAINT "epics_origin_has_run" CHECK ("epics"."origin" = 'human' or "epics"."agent_run_id" is not null) NOT VALID;--> statement-breakpoint
ALTER TABLE "public"."stories" ADD CONSTRAINT "stories_origin_has_run" CHECK ("stories"."origin" = 'human' or "stories"."agent_run_id" is not null) NOT VALID;--> statement-breakpoint
ALTER TABLE "public"."acceptance_criteria" ADD CONSTRAINT "acceptance_criteria_origin_has_run" CHECK ("acceptance_criteria"."origin" = 'human' or "acceptance_criteria"."agent_run_id" is not null) NOT VALID;--> statement-breakpoint
ALTER TABLE "public"."technical_tasks" ADD CONSTRAINT "technical_tasks_origin_has_run" CHECK ("technical_tasks"."origin" = 'human' or "technical_tasks"."agent_run_id" is not null) NOT VALID;--> statement-breakpoint
ALTER TABLE "public"."requirements" ADD CONSTRAINT "requirements_origin_has_run" CHECK ("requirements"."origin" = 'human' or "requirements"."agent_run_id" is not null) NOT VALID;--> statement-breakpoint
ALTER TABLE "public"."prds" ADD CONSTRAINT "prds_origin_has_run" CHECK ("prds"."origin" = 'human' or "prds"."agent_run_id" is not null) NOT VALID;
