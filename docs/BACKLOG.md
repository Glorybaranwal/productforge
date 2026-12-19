# Backlog

**Legend:** `[ ]` todo · `[~]` in progress · `[x]` done · **(ask first)** = confirm with the user before starting
**Picking rule:** first `[~]`, else the first `[ ]` whose dependencies are all `[x]` (see CLAUDE.md §1).
**MVP = Weeks 0–4.** Week 5 items marked *stretch* are optional.
**Delivery order (ADR-011):** modules ship one by one in demo mode, then real services plug in.
Module 1 Projects & workspace (PF-014, PF-015) · 2 Discovery & clarification (PF-020–PF-027) · 3 PRD (PF-030–PF-032) ·
4 Stories, criteria & tasks (PF-033, PF-034, PF-040–PF-042, PF-044) · 5 Traceability (PF-043) · 6 Export (PF-050) ·
7 Sprints (PF-051, PF-052) · 8 Change impact (PF-053). Live preview: https://claude.ai/artifact/UAKA9Kf7A8vRiXNyGbhkWo

---

## Week 0 — Foundations

- [x] **PF-001 — Initialise the repository**
  - Next.js (App Router) + TypeScript strict + Tailwind + shadcn/ui, pnpm, ESLint, Prettier, Vitest.
  - Create the folder layout from CLAUDE.md §6 (folders already have `.gitkeep`).
  - Add the scripts from CLAUDE.md §5 (stubs are fine for db/eval).
  - **Done when:** `pnpm dev` serves a page; `pnpm lint && pnpm typecheck && pnpm test` pass.
  - _2026-11-18: scaffold written (configs, shadcn Button, home page, 2 test files). Not yet installed — Claude's sandbox
    has no npm registry access. Next: `pnpm install && pnpm dev`, then the three checks; fix anything that fails._
  - _2026-11-19: checks green on the Mac; `pnpm dev` serves the app (signed in through it for PF-013)._
- [x] **PF-002 — Decide the ORM (ask first)**
  - Ask the user Drizzle vs Prisma; record in ADR-005.
  - **Done when:** ADR-005 is ACCEPTED.
  - _2026-11-18: user delegated the call; Drizzle chosen (ADR-005)._
- [x] **PF-003 — Domain Zod schemas** · Depends on: PF-001
  - `Evidence`, `ArtifactStatus`, `Requirement`, `ClarifyingQuestion`, `Prd` (+ sections), `Epic`, `UserStory`,
    `AcceptanceCriterion`, `TechnicalTask`, `Sprint` in `src/modules/*/schema.ts`.
  - Story requires `requirementIds.min(1)` and `acceptanceCriteria.min(2)`.
  - **Done when:** unit tests pass for one valid and two invalid samples per schema.
  - *2026-11-20:* `tests/unit/schemas/domain.test.ts` (24 cases: Requirement, ClarifyingQuestion, Prd, Epic, Story,
    AcceptanceCriterion, TechnicalTask, Sprint). Stories link ≥ 1 requirement in the schema; "≥ 2 criteria" is a
    backlog rule (PF-044), since criteria are their own rows.
- [x] **PF-004 — AI eval fixtures** · Depends on: —
  - 20 fixtures in `tests/ai-evals/fixtures/` using the format in its README:
    5 normal, 4 vague, 4 contradictory, 4 missing-info, 3 complex.
  - **Done when:** 20 JSON files exist and a schema test validates their format.
  - _2026-11-18: 20 fixtures (quick set 001/006/010/014/019), `tests/ai-evals/fixture-schema.ts` and
    `tests/unit/ai-evals/fixtures.test.ts` written; schema checked against all 20 with Zod 4 here. Mark `[x]` once
    `pnpm test` passes locally._

## Week 1 — SaaS foundation

- [~] **PF-010 — Supabase project + environment** · Depends on: PF-001
  - Local Supabase (CLI) + hosted project; `.env.example` complete.
  - **Done when:** app connects to local and hosted DB.
  - _2026-11-19: hosted project "productforge" (`uadrrlrqithqtkniktns`, eu-west-1, Nano, Vercel-managed org).
    `.env.local` holds the URL, publishable key and pooler connection strings (transaction 6543 for runtime,
    session 5432 for migrations). `.env.example` now uses the new key names (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
    `SUPABASE_SECRET_KEY`) because Supabase retires the legacy anon/service_role keys in early 2027, plus
    `DATABASE_DIRECT_URL`. Database password and secret key in place (PF-011's migration ran). **Remaining:** local
    Supabase via the CLI (needs Docker), for offline development and the RLS integration tests._
- [x] **PF-011 — Core tables + migrations** · Depends on: PF-002, PF-010
  - `workspaces`, `workspace_members` (role enum), `projects`, `audit_logs`.
  - Drizzle schema in `src/db/schema/`, SQL migrations via `drizzle-kit` in `src/db/migrations/` (ADR-005).
  - **Done when:** `pnpm db:migrate` creates them from scratch.
  - _2026-11-19: schema written (`src/db/schema/`: uuid keys, `member_role` enum, FKs to `auth.users`, check
    constraints mirroring the Zod limits, indexes for the activity feed and RLS lookups, RLS enabled on every
    table), `drizzle.config.ts`, `pnpm db:generate` / `db:migrate` / `db:check`, schema unit tests. The app keeps
    using the demo store until the repositories switch (PF-012/PF-015). See ADR-019._
  - _2026-11-19: `0000_bitter_flatman.sql` applied to the hosted project: the four tables exist with RLS on and no
    policies (Supabase: "no data will be returned via the Data API"). drizzle-orm 0.45.4, drizzle-kit 0.31.11,
    postgres 3.4.9, pinned exactly._
- [x] **PF-012 — RLS for workspace isolation** · Depends on: PF-011
  - Policies: members read/write their workspace's rows only.
  - `src/db/client.ts`: `withUser(session, fn)` (role `authenticated` + JWT claims per transaction) and `adminDb` (ADR-005).
  - **Done when:** integration test proves user A cannot read user B's project.
  - _2026-11-19: policies on all four tables (`src/db/schema/`, helpers in `policies.ts`), `withUser` / `adminDb()` /
    `actAs` in `src/db/client.ts`, and `tests/integration/db/rls.test.ts` running the real migrations on PGlite
    with a Supabase stand-in. See ADR-020._
  - _2026-11-19: first run hit "infinite recursion detected in policy"; membership checks moved into security-definer
    functions in `private` (`0001_rls_helpers.sql`), policies regenerated (`0002_late_meteorite.sql`), teammates
    visible, admins can't create or touch owners, ownership can't change. Same scenarios verified on PGlite in
    Claude's VM; on the Mac `lint`, `typecheck`, `test` passed and `db:migrate` applied 0001 + 0002 to the hosted
    project (`db:check` green)._
- [x] **PF-013 — Authentication** · Depends on: PF-010
  - Supabase Auth (email magic link + GitHub OAuth), middleware protecting `/dashboard/**` and `/api/**`.
  - **Done when:** logged-out users are redirected; session available in route handlers.
  - _2026-11-19: `proxy.ts` + `src/lib/supabase/` (config, server client, `updateSession`, sign-in flows),
    `src/lib/auth-gate.ts`, `src/lib/session.ts` (`getClaims()`), `/login` (magic link + GitHub when enabled),
    `/auth/callback`, `/auth/signout`, sign-out in the header. `AUTH_DRIVER` keeps demo mode. Tests: gate rules,
    config, session mapping, proxy, callback, actions, a route handler with a Supabase session. See ADR-021. Real magic-link sign-in verified on the Mac against the
    hosted project; `/auth/callback` added to Supabase's redirect URLs. GitHub waits on an OAuth app (optional)._
- [x] **PF-014 — Shared server lib** · Depends on: PF-001
  - `src/lib/errors.ts` (error shape), `logger.ts`, `idempotency.ts`, `auth.ts` (`requireRole`).
  - **Done when:** unit tests cover each helper.
  - _2026-11-18 (Module 1): errors, http, auth (`requireRole`), ids, logger, format, api-client done with tests.
    `idempotency.ts` lands with the first generation endpoint (PF-024)._
- [x] **PF-015 — Workspaces & projects (API + UI)** · Depends on: PF-012, PF-013, PF-014
  - `POST/GET /api/projects`, dashboard listing projects, "New project" form (name, domain, audience, team size,
    sprint length).
  - **Done when:** a new user signs up, gets a default workspace, creates a project, sees it listed.
  - _2026-11-18 (Module 1, demo mode): default workspace on first visit; create/list/view/edit/delete projects;
    audit trail; API + screens; 31 new tests + 12 browser E2E checks green. Real sign-up waits on PF-013._
  - _2026-11-19: Postgres repositories for workspaces, members, projects and audit behind the same interfaces
    (`DATA_DRIVER=postgres`, ADR-022), as the signed-in user via `withUser`; project changes + audit entries and the
    first-visit workspace are single transactions; one-statement `actAs`; per-request `currentContext()`.
    `tests/integration/db/repositories.test.ts` (7) runs the real services on PGlite under RLS. Real flow on the Mac
    (sign up → default workspace → create project → listed) confirmed by the user; closed at their request._
- [x] **PF-016 — CI/CD** · Depends on: PF-001
  - GitHub Actions: lint, typecheck, test on PRs; Vercel preview per PR; production on `main`.
  - **Done when:** a PR shows green checks and a preview URL.
  - _2026-11-20: CI (`ci.yml`: lint, typecheck, test, build + dependency audit), path-filtered quick evals (`evals.yml`),
    Dependabot, `vercel.json` (`bom1`, no auto-deploy from `main`), file store falls back to `/tmp` on Vercel. See
    ADR-025. Project pushed to `Glorybaranwal/productforge` (public); first CI run on `main` green (lint, typecheck,
    test, build ~70 s; dependency audit clean). Closed by the PR that carries this note, once it shows checks + a preview._
- [ ] **PF-017 — Auth emails for production** · Depends on: PF-013
  - Custom SMTP (Supabase's built-in email only reaches the project team, a few emails an hour) and branded
    magic-link template linking to `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email`, so a link
    opened on another device works (`/auth/callback` already accepts it).
  - **Done when:** a link requested on a laptop signs in on a phone; an address outside the team receives it.
  - *2026-11-22:* raised to a **launch blocker**, second only to PF-064: until this is done the only people who
    can sign up are the Supabase project's own team, at a few emails an hour, and a link opened in a different
    browser than the one that asked for it fails. Mostly dashboard work (custom SMTP + the template); the
    callback already accepts `token_hash`.
  - *2026-11-23:* the exact steps are now written down in `docs/DEPLOY.md` ("Make sign-in emails work for
    real people"): custom SMTP, raising the separate email rate limit, and the template. **Correction to the
    line above:** the template link is `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=email`, not
    `{{ .SiteURL }}/...`. `sign-in.ts` sets `emailRedirectTo` to `<APP_URL>/auth/callback?next=<dest>`, so
    `RedirectTo` already carries the path and the destination; `SiteURL` would drop `next` and would mail a
    production link to someone signing in from localhost. Still open: only the owner can do it, in the
    Supabase dashboard.
- [x] **PF-018 — Hosting region (ask first)** · Depends on: PF-015
  - The database is in eu-west-1; the team (and likely first users) are in India: ~250 ms per round trip. Either keep
    eu-west-1 and pin Vercel functions to `dub1`, or move Supabase to ap-south-1 (Mumbai) with Vercel `bom1` while
    there's no real data. Record in an ADR; set `regions` in `vercel.json` with PF-016.
  - **Done when:** app servers and database share a region; a project page renders in < 300 ms server-side.
  - _2026-11-19: user chose Mumbai (ap-south-1): new project with the Data API off; `pnpm env:supabase` to switch,
    `db:migrate` + `db:audit` to verify; the eu-west-1 project stays until the user confirms, then is paused._
  - _2026-11-20: done. `productforge-mumbai` (`wvbfqdgpvsihimfnfdei`) migrated (0000–0003), `db:audit` clean; measured in
    dev from India: project page 86–226 ms, dashboard 86 ms (were 2–7 s). `adminDb()` now reopens its pool when
    `DATABASE_URL` changes (a stale pool kept the old password after the switch)._
- [x] **PF-019 — Nonce-based CSP** · Depends on: PF-013
  - Replace `'unsafe-inline'` scripts with per-request nonces set in `proxy.ts` (ADR-023).
  - **Done when:** the CSP has no `'unsafe-inline'` for scripts and every page still works.
  - *2026-11-20:* per-request nonce from `proxy.ts`, `'strict-dynamic'`, no `'unsafe-inline'` for scripts (ADR-032).
    Checked in Chrome on every project page: no CSP violations, client code works.

## Week 2 — AI discovery

- [x] **PF-020 — LLMClient** · Depends on: PF-003
  - Interface `generateStructured<T>({ system, input, schema, model? })` → `{ data, usage, latencyMs }`.
  - OpenAI implementation with Structured Outputs, 60 s timeout, one retry on 429/5xx.
  - **Done when:** unit tests with a mocked client; one live smoke test behind an env flag.
  - _2026-11-19 (Module 2): `src/ai/llm-client.ts` + OpenAI Responses client (60 s timeout, one retry on 429/5xx) + demo engine; mocked tests green. Live smoke test: `RUN_LIVE_LLM_TESTS=true pnpm test` with `OPENAI_API_KEY`._
- [x] **PF-021 — agent_runs logging** · Depends on: PF-011, PF-020
  - Table + repository: stage, model, status, tokens in/out, cost, latency, error, input hash.
  - **Done when:** every LLMClient call through the orchestrator writes a row.
  - _2026-11-19 (Module 2): every stage run is logged (provider, model, prompt version, attempts, tokens, cost, latency, input hash, step events) — demo store now, Supabase table with PF-011._
- [x] **PF-022 — Orchestrator stage runner** · Depends on: PF-020, PF-021
  - `runStage(stage, ctx)`: load context → call model → Zod validate → business rules → retry once with errors →
    save drafts in one transaction → update run.
  - **Done when:** unit tests cover success, invalid-then-valid, invalid-twice.
  - _2026-11-19 (Module 2): `runStage` with Zod + business rules, one retry with the errors, persist, run log; tests cover success, invalid-then-valid, invalid-twice and provider errors._
- [x] **PF-023 — Document upload + extraction** · Depends on: PF-015
  - PDF/DOCX/TXT ≤ 10 MB, MIME check, Supabase Storage, text extraction server-side, `source_documents` table.
  - **Done when:** an uploaded PDF's text is stored and visible in the project.
  - *2026-11-20:* server-side extraction (ADR-033): PDF (`unpdf`), .docx (`mammoth`), text; checks before parsing
    (type sniffing, 10 MB, 50 pages, zip-bomb pre-check); only text stored. 9 extraction tests with real files.
    Checked on Mumbai in Chrome: a 2-page PDF uploaded (201, text stored as a source, listed on the page); a fake
    PDF refused (400 "This file isn't a PDF").
- [x] **PF-024 — Discovery stage** · Depends on: PF-022
  - Prompt `src/ai/prompts/discovery.v1.md`; output: requirements (with evidence + type), actors, goals, constraints,
    clarifying questions, conflicts, ambiguity flags with a suggested measurable question.
  - `requirements` table (versioned, ADR-006).
  - **Done when:** `pnpm eval:quick` shows ≥ 95 % schema-valid; every fixture yields ≥ 1 question.
  - _2026-11-19 (Module 2): prompt `discovery.v1.md`, stage + rules (EXPLICIT must quote its source verbatim), versioned requirements with codes; demo-engine eval 100 % schema-valid, ≥ 1 question on every fixture._
- [x] **PF-025 — Discovery workspace UI** · Depends on: PF-024
  - Input box + upload, requirements list with evidence badges, questions panel, conflicts panel.
  - **Done when:** user runs discovery and sees results without a page reload.
  - _2026-11-19 (Module 2): discovery page — sources (paste, .txt/.md upload, sample brief), requirements with evidence badges and quotes, questions, conflicts, vague terms; no page reloads._
- [x] **PF-026 — Clarification loop (Gate 1)** · Depends on: PF-025
  - Answer / skip / mark-as-assumption each question → re-run discovery with answers → "Confirm requirements".
  - **Done when:** confirmed requirements are `APPROVED` and audit-logged.
  - _2026-11-19 (Module 2): answer / skip / assume, re-run keeps your edits, Gate 1 blocked while questions are open; confirmation approves and audit-logs._
- [x] **PF-027 — SSE progress** · Depends on: PF-022
  - `GET /api/projects/:id/runs/live?stages=…` (SSE; per project, not per run — see ADR-034); UI shows stage progress and errors.
  - **Done when:** progress events appear in the UI during a run.
- [x] **PF-028 — Eval runner v1** · Depends on: PF-004, PF-024
  - `pnpm eval` runs discovery on all fixtures; reports schema validity, question count, expected-requirement recall.
  - Two-tier scoring, `mustNotInvent` check, token cap and path-filtered CI job per ADR-010.
  - **Done when:** report written to `tests/ai-evals/reports/<date>.md`.
  - _2026-11-19 (Module 2): `pnpm eval` / `pnpm eval:quick` (Vitest config `vitest.eval.config.mts`) write `tests/ai-evals/reports/<date>-discovery-<provider>.md` with ADR-010 Tier 1 scores. Tier 2 judge → PF-029._

- [x] **PF-029 — Eval Tier 2 judge** · Depends on: PF-028
  - LLM judge for expected items Tier 1 missed (ADR-010): `tests/ai-evals/judge.v1.md`, temperature 0, JSON verdict.
  - **Done when:** full `pnpm eval` reports which tier matched each item.
  - _2026-11-22: `tests/ai-evals/judge.ts` + `judge.v1.md`; full runs on a real provider judge the Tier 1 misses (one call per fixture and list) and the report lists the tier per expected item; quick and demo runs skip Tier 2._

## Week 3 — PRD and stories

- [x] **PF-030 — PRD stage** · Depends on: PF-026
  - Prompt `prd.v1.md`; sections: summary, problem, goals + metrics, personas, scope / out of scope, FRs, NFRs,
    dependencies, assumptions, risks. Each FR/NFR references requirement IDs.
  - `prds` table (version, JSONB content, status).
  - **Done when:** PRD generated for 5 fixtures, all schema-valid.
  - _2026-11-19 (Module 3): `prd` stage (`prd.v1.md`) + demo engine; every FR/NFR item links ≥ 1 approved requirement code; a coverage rule rejects unknown or uncovered codes and retries once. PRD eval: 5/5 schema-valid and fully traced. Stored in the demo store's `prds` collection; the Drizzle table comes with PF-011._
- [x] **PF-031 — PRD editor** · Depends on: PF-030
  - Section-by-section editing, autosave as draft, assumptions highlighted.
  - **Done when:** edits persist; `origin` becomes `ai_edited`.
  - _2026-11-19 (Module 3): one card per section, 0.8 s autosave with a client-side Zod check, requirement-link chips coloured by evidence label, assumptions highlighted amber; the first edit sets `origin: ai_edited`; each save logs `prd.updated` with section and version._
- [x] **PF-032 — PRD versions + approval (Gate 2)** · Depends on: PF-031
  - Approve freezes version n; editing after approval creates n+1; side-by-side compare.
  - **Done when:** v1 stays intact after editing an approved PRD; audit log records both.
  - _2026-11-19 (Module 3): Gate 2 blocked until every approved requirement is covered and no link is unknown; approved versions are frozen (PATCH → 409); "Edit as version n+1" copies them into a new draft; compare view diffs any two versions by section; Copy as Markdown. Audit: `prd.generated`, `prd.updated`, `prd.approved`, `prd.version_created`. See ADR-013._
- [x] **PF-033 — Epics & stories tables** · Depends on: PF-011
  - `epics`, `user_stories` (versioned), `story_requirements`, `story_dependencies`.
  - **Done when:** migrations + RLS + repository tests pass.
  - _2026-11-19 (Module 4): demo-store collections `epics`, `stories` (append-only versions per code), `criteria`, `tasks`; links stored as codes (`FR-01`, `US-001`) until the Drizzle join tables land with PF-011/PF-012. Covered by `tests/integration/api/backlog.test.ts`._
- [x] **PF-034 — Story stage** · Depends on: PF-032, PF-033
  - Prompt `story.v1.md`; epics + stories in "As a / I want / so that" form, priority, dependencies, requirementIds.
  - Business rules: every story links ≥ 1 approved requirement; no dependency cycles.
  - **Done when:** eval coverage (requirements with ≥ 1 story) ≥ 90 % on fixtures.
  - _2026-11-19 (Module 4): `story` stage (`story.v1.md`) + demo engine. Fills coverage gaps only; rules, assumptions and answers that name no user attach to the story they constrain; rejection reasons and reviewer notes feed regeneration. `pnpm eval` backlog report: coverage 100 % (24/24) on the quick set, 5/5 valid. See ADR-014._
- [x] **PF-035 — Split `components/prd/prd-workspace.tsx`** · Depends on: PF-031 · Done 2026-11-22: toolbar, Gate 2 and traceability panels moved to their own files.
  - 370 lines (CLAUDE.md asks for ~300): move the toolbar, Gate 2 panel and traceability panel into their own files.
  - **Done when:** every PRD component file is under 300 lines and the PRD browser test still passes.

## Week 4 — Criteria, tasks, traceability (MVP complete)

- [x] **PF-040 — QA stage** · Depends on: PF-034
  - Given/When/Then per story (positive, negative, edge), flags untestable/vague criteria.
  - **Done when:** every generated story has ≥ 2 criteria incl. ≥ 1 negative or edge case.
  - _2026-11-19 (Module 4): `qa` stage (`qa.v1.md`): positive, negative and edge case per story; linked rules become negative criteria; vague wording is flagged in the editor (`criterionFlags`). Eval: every story passes the rule._
- [x] **PF-041 — Task stage** · Depends on: PF-034
  - Technical tasks per story with estimate (hours) and suggested story points.
  - **Done when:** tasks saved and linked; estimates present.
  - _2026-11-19 (Module 4): `task` stage (`task.v1.md`): layered tasks (`TASK-001`…) with hours; Fibonacci story points from the total; a reviewer note can pin the points._
- [x] **PF-042 — Backlog manager (Gate 3)** · Depends on: PF-040, PF-041
  - Epic → story → criteria/tasks tree; approve / reject / edit; "regenerate with note".
  - **Done when:** only approved stories are exportable; actions audit-logged.
  - _2026-11-19 (Module 4): Backlog page — epics → story cards with autosaved story / criteria / tasks editors; approve (blockers listed), reject with a reason, restore, regenerate with note, edit an approved story as version n+1, add a story by hand, approve all ready, coverage and Gate 3 panels, Copy approved as Markdown. Every action is audit-logged. See ADR-014._
- [x] **PF-043 — Traceability view + coverage score** · Depends on: PF-042
  - `GET /api/projects/:id/traceability`; matrix requirement → stories → criteria → tasks; coverage % and gap list.
  - **Done when:** removing a story drops coverage and lists the orphaned requirement.
  - _2026-11-19 (Module 5): traceability page — matrix by requirement (PRD section → stories → criteria +/−/edge → tasks → 5-link trace chain → status) and by story; traceability score; gap list with severity and a link to each fix (`/backlog?story=US-003` opens the story); filters and search; CSV copy and download (formula-safe, audit-logged as `traceability.exported`). Rejecting a story drops the score and lists the requirement it left behind (`tests/integration/api/traceability.test.ts`, `e2e-trace`). See ADR-015._
- [x] **PF-044 — Business-rule validator module** · Depends on: PF-034
  - Central `src/ai/orchestrator/rules.ts`: orphan stories, missing criteria, dependency cycles, duplicate codes.
  - **Done when:** each rule has a unit test.
  - _2026-11-19 (Module 4): orphan stories, uncovered requirements, duplicate codes, unknown dependencies, dependency cycles, missing criteria, missing tasks, oversized tasks, vague criteria — each tested in `tests/unit/stories/rules.test.ts`._
- [x] **PF-045 — Eval metrics v2** · Depends on: PF-028, PF-043
  - Add coverage, traceability, criterion testability, unsupported-claim checks.
  - **Done when:** report shows all metrics from PRD §Success metrics.
  - *2026-11-29:* done, on this reading of "shows all metrics": the report **accounts for** all six,
    rather than printing the subset an eval can reach and leaving the rest unexplained. A new
    "Success metrics (PRD)" table gives each one its target, its result, and where it is measured.
    Only **schema-valid output** is measurable from a discovery eval on fixtures, and it already
    was. Of the rest: **traceability of approved stories** is an invariant the schema enforces (a
    story cannot be saved without a requirement), not a sample; **approval rate** and **workflow
    completion** are production telemetry from the audit log; **time to first PRD draft** needs
    wall-clock timing the harness does not record; and **requirement-to-story coverage** needs the
    story stage, which this eval does not run — its nearest reading, expected requirements found,
    is named in the row so nobody mistakes one for the other.
    The alternative was to print numbers for metrics the harness cannot know, which would have been
    fabrication. Two tests pin the six rows and that exactly four say "not measured here".
    **Unsupported-claim checks** were already there as `inventions` (a mustNotInvent item stated as
    EXPLICIT fails the fixture). Measuring coverage for real means running the story stage in the
    eval — recorded under PF-063, which is where a full run belongs.

## Week 5 — Export and sprint planning

- [x] **PF-050 — Export** · Depends on: PF-042
  - `POST /api/projects/:id/exports/jira` → Jira-compatible CSV (Summary, Description, Issue Type, Priority, Story
    Points, Labels, and the edition's hierarchy columns: Issue ID + Parent for Jira Cloud — Epic Link was deprecated
    there in 2024 — or Epic Name + Epic Link + Issue Id/Parent Id for Jira Data Center) and JSON. Approved items only.
  - **Done when:** CSV imports into a Jira test project without errors.
  - _2026-11-19 (Module 6): Export page with edition choice, sub-task options, file preview, import guide and export history; CSV (Cloud / Data Center) and REST-shaped JSON; every export audit-logged, including PRD/backlog Markdown and traceability CSV. Both CSVs pass a checker for Atlassian's documented import rules (`tests/helpers/jira-csv-check.ts`). **Remaining:** a Jira admin imports the CSV into a company-managed Jira test project. See ADR-016._
  - **Done 2026-11-30: the CSV imported into Jira.** Generated from the demo project and imported into the
    company-managed test project PET on a real Jira Cloud site: *"0 projects and 29 work items imported
    successfully"*, after Jira's own validator read the file (`Validation passed`, 29 rows). Descriptions,
    acceptance criteria and the `Source: ProductForge AI · … · approved by …` trace line all survived, as did
    labels, priorities, story points, and `Original Estimate` — our seconds map onto Jira's **Original Estimate
    (in seconds)**, so 21600 arrived as `6h`.
  - **The hierarchy depends entirely on field mapping.** My first import came out flat — 29 items, no epic→story
    or story→sub-task links — because I mapped Parent to Jira's `Parent ID`. **Our own import guide already said
    `Parent → Parent`; I deviated from it.** Re-run with `Work item Id`, `Parent` and `Work type`, a 3-row probe
    produced the full three levels (PET-30 / PET-31 / PET-32). Jira offers both sets of names and accepts either
    silently, so the wrong one yields a successful import that quietly loses the structure.
  - `components/exports/import-guide.tsx` was right about `Parent` and about switching to the old import
    experience. Two names in it were stale and are now fixed: Jira calls them `Work item Id` and `Work type`
    today, and the estimate field is `Original Estimate (in seconds)`, which is what our seconds already suit.
- [x] **PF-051 — Sprints + capacity** (stretch) · Depends on: PF-033
  - `sprints` table; project settings for team capacity (points per sprint).
  - **Done when:** a PM sets velocity and the first sprint's start date, sees each sprint's dates and capacity, and
    can lower one sprint's capacity (holidays).
  - _2026-11-19 (Module 7): sprint settings (velocity, sprint 1 start; suggested 5 points per person per two weeks,
    next Monday), sprints with dates from the project's sprint length, per-sprint capacity and goal. A new velocity
    flows to sprints still at the old one. All changes audit-logged. See ADR-017._
- [x] **PF-052 — Sprint planner** (stretch) · Depends on: PF-041, PF-051
  - Allocation respecting priority, dependencies, capacity; drag-and-drop board.
  - **Done when:** the automatic plan never schedules a story before something it depends on, never goes over a
    sprint's capacity, and puts Must before Should before Could; stories can be moved by drag-and-drop or a
    keyboard-friendly "Move to" menu, and the board flags any dependency or capacity problem a move creates.
  - _2026-11-19 (Module 7): deterministic planner (not a model stage) with a reason on every placement; stories
    without points or with unapproved dependencies are held back with the reason; oversized stories get their own
    sprint and a "split it" flag; zero-capacity sprints are skipped. Sprint board with drag-and-drop, "Move to",
    new-sprint drop zone, "Not planned" column, capacity bars, suggested goals, forecast end date, warnings; re-plan
    keeps stories placed by hand (or plans from scratch). Placements are stored by story code, so approved stories
    are never changed. Planner unit tests + API integration tests + 12 browser checks. See ADR-017._
- [x] **PF-053 — Change impact** (stretch) · Depends on: PF-043
  - New requirement version → downstream items marked "Needs review"; AI explains likely impact; banner in sprint view.
  - **Done when:** changing, adding or withdrawing an approved requirement creates its next version (nothing is
    edited in place); before approval the PM sees every affected PRD line, story, criterion, task and sprint
    placement with an explanation; after approval each affected item shows "Needs review" (backlog, PRD,
    traceability, export, sprint board) and blocks Gate 3 until it's updated or marked reviewed.
  - _2026-11-19 (Module 8): change requests CR-01… (change wording, add, withdraw) with a reason; affected items
    found by rules from the requirement links, explained and rated by a new `impact` stage (prompt v1, demo engine,
    business rules: only listed items, every story and the PRD explained); approve creates the requirement's next
    version, discard leaves everything as it was; "Needs review" is derived and clears when the item gets a new
    version, is rejected, or is marked reviewed (with an optional note). Changes page, banners on backlog / PRD /
    sprint board, gaps in traceability, export warning, project card, activity. Open questions can now be answered
    after Gate 1 through a change. Impact eval added (`tests/ai-evals/impact.eval.ts`). See ADR-018._
- [~] **PF-054 — Two-step Jira import fallback** · Depends on: PF-050
  - Some Jira Cloud sites (2026 reports) don't link stories to epics created in the same CSV. Offer an "epics
    first" file, then a children file whose Parent column holds the epic keys the PM pastes back in.
  - **Done when:** both files import into a Jira test project and every story shows its epic.
  - **Code done 2026-11-29; the done-when is not verified** and cannot be from here: it needs the Jira test project
    PF-050 is still waiting on. Treat this as ready to try, not proven.
  - Premise re-checked first, and it holds: Atlassian's own guidance is to import top-level issues in one file and
    the rest in another, because the link resolves on the issue key; JRACLOUD-92272 (open) is a parent-linking bug
    on CSV import whose accepted workaround is pasting keys into the Parent column; and a team-managed project
    cannot create the epic/child link by CSV at all.
  - `step` option on the Jira export: `all` (unchanged default, byte-identical), `epics`, `children`. The children
    file holds no epic rows; a story's Parent carries the real Jira key from the optional `epicKeys` map, or is left
    blank beside a `ProductForge Epic` column (leave it unmapped in the wizard) that names the epic for each row. A
    sub-task's parent is its story, a row in the same file, so it is untouched. Data Center keeps linking by Epic
    Name, which resolves once the epics exist, and prefers a key when one is given.
  - CSV only. The JSON export already tells the importer to create epics first, so a step there is refused as a 400
    rather than accepted and ignored.
  - `checkJiraCsv` now takes the step and checks each file by its own rules, so a children file whose Parent held an
    in-file id instead of a Jira key would fail.
  - Not done: no UI. The option is reachable on the API only, so the PM flow is two requests, not two buttons.
  - **2026-11-30, tested against the real Jira at last — and the single file carries the hierarchy, so the
    fallback was not needed here.** A 3-row probe (epic → story → sub-task) imported into the company-managed test
    project PET with the correct field mapping produced the full three levels: PET-31's breadcrumb reads
    `PET-30 / PET-31` and its Subtasks panel lists PET-32. The earlier flat result was **my own mis-mapping**, not
    Jira: the wizard offers legacy aliases (`Issue ID`, `Parent ID`, `Issue Type`) which it accepts silently while
    building nothing; the hierarchy fields are `Work item Id`, `Parent` and `Work type`.
  - This does not make PF-054 wrong, and the code stays: the premise above is about *other* sites and about
    team-managed projects, where the link genuinely cannot be made by CSV, and JRACLOUD-92272 is still open. What
    it changes is the **default advice**. The single file with the right mapping is the path to document and try
    first; the two-step is the fallback for when a site or a team-managed project refuses it. Shipping the split
    as the normal route would hand every user two requests to solve a problem most of them do not have.
  - Still unverified: the two-step files themselves have never been imported, because the single file succeeded
    and importing them would only have created duplicates. The `all` file's byte-identity with the pre-split
    export *is* verified (`cmp` against a baseline generated before the split).
- [x] **PF-056 — Requirement history view** · Depends on: PF-053
  - On the discovery page, show each requirement's versions side by side (v1 → v2 wording, evidence, the change
    request and reason), like the PRD's version compare.
  - **Done when:** every requirement with more than one version can be compared, and each version links its CR.
  - 2026-11-22: done — `GET /api/projects/:id/requirements/history`, word diff, "Compare versions" on the discovery page.
- [x] **PF-055 — Sprint close-out and measured velocity** (stretch) · Module 5 (sprints) ·
      branch `m5-sprint-closeout` · Depends on: PF-052
  - Close a sprint (done / carried over), move unfinished stories to the next sprint, and suggest velocity from the
    average of the last three closed sprints instead of the 5-points-per-person starting rule (ADR-017).
  - **Done when:** after two closed sprints the suggested velocity is their measured average, and carried-over
    stories keep their place at the top of the next sprint.
  - *2026-11-30, backend:* built with no UI and no test pass (the owner asked to build first and test later with
    injected data bugs and attacks).
  - `sprints` gains `closed_at` and `completed_points` (migration 0014). A check keeps them together, so a
    half-closed row is impossible rather than merely unlikely, and another forbids negative points.
  - `POST /api/sprints/:id/close` takes `{ doneStoryCodes }`. Delivery is not a status this app tracks — DRAFT /
    APPROVED / REJECTED is about authorship — so the finished set is told to us rather than inferred. A code that
    was never in the sprint is a 400; closing a closed sprint is a 409.
  - Unfinished stories carry to the top of the next sprint, pinned so a re-plan cannot scatter them, with the
    reason "Carried over from sprint N"; the next sprint is created if it does not exist. The whole plan is
    rewritten through `replacePlan`, so a close lands completely or not at all.
  - `measuredVelocity` averages the last three closed sprints; `velocitySuggestion` returns it once any sprint is
    closed and falls back to the 5-points-per-person rule until then (ADR-017). A sprint that finished nothing
    counts as a zero rather than being dropped, which would flatter the average.
  - `service.ts` passed the 300-line rule, so the close-out moved to `closeout.ts`, re-exported from `service.ts`
    so routes still call one entry point; imports go one way only.
  - *2026-11-30, finished:* closed sprints are immutable (ADR-040) and the close-out is reachable. Reading the
    backend back found two defects: the planner knew nothing about `closed_at`, so a re-plan or a drag reshuffled
    stories through a closed sprint and invalidated the points it had recorded; and `velocitySuggestion` was dead
    code — nothing imported it — so the settings panel never stopped showing the starting guess. The velocity half
    of the done-when is **verified** (two closed sprints at 10 and 20 points suggest 15) by executing `velocityFor`
    and `planSprints` under node's type stripping: 7/7 and 6/6 cases, no test runner being usable here. The
    carry-over half is built but has never run against a database — that is PF-091. `planProjectSprints` moved to
    `replan.ts`, mirroring `closeout.ts`, to keep `service.ts` under the 300-line rule (318 → 222).

## Week 6 — Quality and launch

- [~] **PF-060 — E2E test** · Depends on: PF-050
  - Playwright: sign up → project → discovery → clarify → PRD → backlog → export (model mocked).
  - *2026-11-20:* Playwright config (demo mode, port 3100) + J1 (project, dumb-user and CSP checks) and J2
    (discovery) specs written. *2026-11-22:* `@playwright/test` 1.65.1 added; J1 + J2 pass on the developer's Mac
    (`pnpm test:e2e`, demo mode). Left: J3–J8 from the test plan.
  - *2026-12-01:* **the whole pipeline was walked by hand** in the browser against a demo-mode dev server, which
    had never been possible before: project → sources → discovery → clarify → re-run → Gate 1 → PRD → Gate 2 →
    backlog → Gate 3 → traceability → sprint plan → Jira CSV. Everything held. Worth recording from the walk:
    the clarify loop really feeds back (run 1 gave 12 requirements, run 2 gave 15 after answers and
    assumptions); Gate 1 refuses while a question is open, and re-running raised a *new* question that had to be
    resolved before it would pass; approving removes Edit/Reject from the requirements and turns the PRD's
    actions into "Edit as version 2", so ADR-006 is visible in the UI and not just in the database; traceability
    scored 100% with 14/14 on all five links and correctly left the one open question out of the count rather
    than quietly counting it; the planner filled sprint 1 to exactly 25/25 points; the CSV came out at 272 lines
    with the `Issue ID / Parent / Issue Type` header PF-050 settled.
  - *2026-12-01, later:* **J3–J8 written** from that walk — `j3-gates`, `j4-prd`, `j5-backlog`,
    `j6-traceability`, `j7-sprints`, `j8-export`, plus `throughGate1/2/3` helpers. The walk is what made them
    worth writing rather than guessing: `resolveAllQuestions` is a loop, not a count, because a re-run raises
    new questions; the sprint assertion compares a sprint's points against its **own capacity**, not the team
    velocity, because capacity can be lowered for a holiday; Gate 3 approves only *ready* stories, so the spec
    does not demand that every story end approved.
  - **Never executed.** Playwright cannot run in Claude's environment (no browser binaries, no network to
    fetch them), so `pnpm test:e2e` on the developer's Mac is their first run.
  - *2026-12-01, later still:* two of the specs could have passed **vacuously**, and the way that surfaced is
    worth recording. A live check of their assertions was run against the demo server, and the server flipped
    back to Postgres mode mid-run, so every fetch came back unauthorised — yet the check still reported
    `withStory === required: true`, because `undefined === undefined` is true. The same shape was in the spec:
    `expect(trace.coverage.withStory).toBe(trace.coverage.required)` passes against a response with no coverage
    at all, and `for (const story of approved)` in the export spec is a no-op when nothing is approved. Both now
    assert a real count first. A test that cannot fail is worse than no test, because it reports safety.
  - *Static check, since the specs cannot be run:* every button label and banner the specs select on was
    grepped against `components/` and `app/`. Twelve matched. Two did not, and both were worth the look —
    `Edit as version 2` is built as `Edit as version ${version + 1}` (fine, Playwright's name option matches
    a substring), and the unapplied-answers banner is `{n} answer{s} not applied yet`, which renders
    **singular** when exactly one is pending. The regex was `/answers not applied yet/`, so it would have
    missed that case; it is now `/not applied yet/`. Three mistakes were caught
    before handover by checking the source rather than trusting the walk: the sprint board returns
    `settings.velocity` and per-sprint `capacity`/`stories`, not a top-level `velocity` and `storyCodes`; the
    traceability score is 0–100 with `null` for open questions; and the export route's parameter is `target`,
    not `edition`, so the Data Center case would have fetched the Cloud file and failed on its own assertion.
  - *Non-finding, recorded so it is not chased again:* the export page sat on "Loading project…" for over 15
    seconds on first visit. It is a server component, so that is Turbopack compiling the route on demand in dev;
    a second visit rendered it. Not a product defect.
- [x] **PF-061 — Role permissions** · Depends on: PF-042
  - Only Owner/Admin/PM approve; Developer/QA edit drafts and comment. Tests per role.
  - *2026-11-20:* `route-matrix.test.ts` calls every write route as Developer and QA: 403 except the 9 member
    writes the ADRs allow (sources, drafts, answers, PRD draft version, export). Same test: another workspace
    gets 400/404 on every route with this workspace's ids and sees none of them (ADR-035).
- [x] **PF-062 — Rate limits + cost caps** · Depends on: PF-021
  - Per-workspace request limit and monthly token budget; clear error when exceeded.
  - *2026-11-20:* checked before every AI run from the run log (works across servers): 12 runs per user per
    minute, 2M tokens per workspace per UTC month, both from env; 429 `RATE_LIMITED` with the reason. Live
    views capped at 5 per user per server (ADR-035).
- [ ] **PF-063 — Full eval report** · Depends on: PF-045
  - *2026-11-29 (from PF-045):* to report **requirement-to-story coverage** against its ≥ 90 %
    target, the eval has to run the story stage, not stop at discovery. That costs model calls on
    every fixture, so decide the fixture subset and the token cap (PF-082) before the first run.
  - Run all fixtures; save `docs/EVAL_REPORT.md` with results against targets.
- [ ] **PF-064 — Production deploy + demo seed** · Depends on: PF-016, PF-060
  - Seeded demo project (transaction monitoring dashboard).
  - *2026-11-22:* seed done: `pnpm db:seed -- --email <user>` (needs `DATA_DRIVER=postgres`; `src/modules/projects/demo-seed.ts`, idempotent, demo engine).
  - *2026-11-22:* config and runbook done (`docs/DEPLOY.md`; `vercel.json` no longer blocks `main` deploys). Left: the owner's steps in that guide, then the smoke test. The task stays open until then.
  - *2026-11-22 (whole-branch review, 0 Critical / 4 Important):* fixed — the seed could not run at all under
    `tsx` (top-level `await` in a CommonJS package forces ESM, and Next 16 ships no `exports` field, so the
    `next/headers` import reached through `workspaces/service` could not resolve): the body now runs inside
    `main()` and `getSession` is imported lazily, which takes `next/headers` out of the script's module graph
    altogether. Also fixed: the rollback step pointed at a deployment that 500s, the smoke test was silent about
    PF-017, step 7 under-stated `.env.local`, step 2 omitted `db:audit`, and the PRD approval on resume picked
    the oldest version.
  - *2026-11-22 (both open findings closed on the developer's Mac):* `corepack pnpm install --frozen-lockfile`
    succeeded, so the hand-edited `tsx` lockfile entry is valid and CI will not block the pull request.
    `corepack pnpm db:seed` with no arguments printed its usage line and stopped — static imports resolve
    before `main()` runs, so that message proves the whole 115-file module graph loads under `tsx`, which is
    the thing that could not be checked in Claude's VM (Linux arm64 against darwin-arm64 esbuild binaries).
  - Needs every module's data in Postgres first (the file store needs a writable disk). Then: Supabase variables in
    Vercel's Production environment, production callback in Supabase redirect URLs as `https://<host>/auth/callback?**` (set by hand, not the
    Vercel integration), remove
    `git.deploymentEnabled.main = false` from `vercel.json`, branch protection on `main` (ADR-025).
- [~] **PF-065 — README + demo** · Depends on: PF-064
  - README with screenshots, architecture diagram, eval results; 3–5 min demo script and recording.

  - *2026-12-01:* **done — the demo script and the diagrams.** `docs/DEMO.md` is a four-minute walkthrough
    written from the hand-walk of the same day, so it carries the numbers a correct run produces (12
    requirements, then 15 after answers; 9 stories across 5 epics; 100% traceability; sprint 1 at 25/25; a
    272-line CSV) — which is what lets someone tell a wrong run from a slow one. It ends with a table of the
    things that look broken and are not, including the first-visit compile pause that fooled me.
  - The README gained two Mermaid diagrams: the three gates, and the layer rule that the model is only ever
    called from the server. **Unrendered here** — Mermaid cannot be rendered in this environment — so they are
    worth one look on GitHub.
  - *2026-12-01, later:* **screenshots done.** Five captures in `docs/images/`, taken from a real demo-mode
    run at a 1280-wide viewport: the project pipeline with all seven steps showing their live badges, discovery
    with evidence labels and source quotes beside the Gate 1 panel, the backlog with coverage, the traceability
    matrix at 100%, and the two planned sprints. The project behind them was rebuilt through the API rather
    than by clicking — three calls instead of twenty — which is also a decent smoke test of the routes.
  - **Left:** the screen recording, and the eval results, which need PF-063's model run.
- [~] **PF-066 — Major dependency upgrades** · Depends on: PF-016
  - *2026-12-09, vitest 4 → 5 surveyed against this repo (branch `m0-vitest-5`).* Vitest 5.0 shipped 3 Sep
    2026; 5.0.2 is current. It needs **Node >= 22.12** and **Vite >= 6.4**, moves `vite` from a direct
    dependency to a peer, and relocates reporter output, attachments and blob reports to `.vitest/`.
  - **What this repo actually hits: almost none of it.** `.nvmrc` is `22`, which resolves above the floor.
    Every `vi.mock` is already top-level. The repo uses no `sequential`, no `expect.poll`, no `bench()`, no
    `toThrow('')` and no coverage plugin, so those breaking changes do not apply. pnpm 10 installs peers
    automatically and there is no `.npmrc` turning that off, so `vite` needs no explicit entry.
  - **The one real change is `clearMocks` defaulting to true** — `vi.clearAllMocks()` now runs before each
    test. Call history no longer accumulates across tests in a file; implementations from a `vi.mock` factory
    survive. Two suites already clear mocks by hand, so for them it is redundant rather than breaking.
  - **Done:** vitest is on `^5.1.2`; `pnpm test` reports 849/850 with 1 skipped. The lockfile diff touched
    only vitest's own internals (obug, tinybench, tinyrainbow, magic-string, pathe, siginfo, stackback,
    why-is-node-running) — no other dependency moved, zod included. Not one test needed a change for
    `clearMocks`.
  - **The single failure was ours, not the upgrade's.** `jira-csv-attacks.test.ts` asked the Jira export for
    `step: "stories"`, which has never been a value of `JIRA_STEPS` (`all` | `epics` | `children`). It passed
    because `z.object` strips unknown keys: until PF-054 added `step` and `epicKeys` to `JiraExportOptions`
    this morning, zod dropped both silently, the export ran with no epic keys, and the test's two negative
    assertions held for the wrong reason. PF-054 made `step` an enum, which rejects instead of stripping, so
    the vacuous pass turned into a loud failure. Fixed to `children` and given the positive assertion it
    lacked (the payload must reach a cell), red-checked by setting `step: "all"`.
  - **Swept the test tree for the same shape** — every string literal assigned to a field whose schema
    declares a `z.enum`, checked against that enum's values, across 14 fields. The only hits were
    deliberate rejection tests (`invalid:` cases in `domain.test.ts`, `format: "xml"` asserting a 400 in
    `api/exports.test.ts`); the rest were field-name collisions between modules (`kind` in `auth-gate`,
    `type` as a MIME type, `role` as a Postgres role). No second instance of the bug.
  - Left: `pnpm build` and `pnpm db:audit` on a machine that can run them.
  - Still to survey on their own branches (ADR-025): `postgres` 3 → 4 and `@vitejs/plugin-react` 5 → 6.
  - vitest 4 → 5, postgres (driver) 3 → 4, @vitejs/plugin-react 5 → 6: Dependabot skips majors (ADR-025), so each is
    upgraded on its own branch, with release notes read and CI green.
  - **Done when:** all three are on their current major with `pnpm test`, `pnpm build` and `pnpm db:audit` passing.

---

- [~] **PF-067 — Verify the database's certificate** · Depends on: PF-018
  - Connect with `verify-full` against Supabase's root CA (downloaded from the project's database settings and
    shipped with the app) instead of `require`, so a machine pretending to be the database is refused.
  - **Done when:** the app and `db:*` scripts connect with certificate checks on; a wrong CA fails clearly.
  - Code done 2026-11-29 (`src/db/ssl.mjs`, `drizzle.config.ts`, ADR-023 round 3). Waiting on the owner to
    download the CA to `certs/supabase-prod-ca.crt`; until it is there, a remote connection refuses to open.

## Week 7 — Data into Postgres

Every module moves from the demo store to Postgres behind its existing repository interface (ADR-022), as the
signed-in user so RLS applies, with PGlite tests of the real services. Order follows the data's dependencies.

- [x] **PF-070 — Discovery data in Postgres** · Depends on: PF-015
  - Tables `requirements` (versioned; approved rows immutable in the database), `clarifying_questions`, `discoveries`,
    `source_documents`, with RLS matching the product rules: members read and edit drafts, owners/admins/PMs run
    discovery and approve.
  - A discovery run (replace AI drafts, add requirements with codes, refresh open questions, save the summary) is one
    transaction.
  - **Done when:** discovery → answer questions → confirm works with `DATA_DRIVER=postgres`; repository + RLS tests pass.
  - *2026-11-20:* code and tests done (ADR-026; PGlite `discovery-data.test.ts` 7/7). Migration 0004 applied to Mumbai;
    CI green on PR #4; clicked through on Mumbai: brief → discovery (12 requirements, 10 questions) → answer / assume /
    skip → Gate 1 (12 approved, survives reload) → PRD generated covering 12/12.
- [x] **PF-071 — AI run log and idempotency in Postgres** · Depends on: PF-070
  - `agent_runs`, `idempotency_records`; `agent_run_id` columns become foreign keys.
  - **Done when:** every stage run is logged in Postgres and a repeated `Idempotency-Key` returns the first result.
  - *2026-11-20:* code and tests done (ADR-027; PGlite `agent-runs-data.test.ts` 8/8): run log, one running run per
    stage, idempotency records, run foreign keys (`NOT VALID` for older rows). PR #6 merged with green CI; 0005 applied to
    Mumbai; checked in Chrome on Mumbai: two simultaneous runs → one ran, the other 409 "already running";
    the same Idempotency-Key twice → one run, second replayed; discovery and PRD runs logged with tokens and steps.
- [x] **PF-072 — PRDs in Postgres** · Depends on: PF-070, PF-071
  - `prds` (versions, JSONB sections), approved versions immutable.
  - **Done when:** generate → edit → approve (Gate 2) works with `DATA_DRIVER=postgres`.
  - *2026-11-20:* code and tests done (ADR-028; PGlite `prd-data.test.ts` 7/7). Checked on Mumbai in Chrome: generate
    → edit (ai_edited) → approve → edit refused (409) → v2 from v1, asking again returns the same draft.
- [x] **PF-073 — Backlog in Postgres** · Depends on: PF-072 (absorbs PF-033)
  - `epics`, `stories` (versioned), `story_requirements`, `story_dependencies`, `acceptance_criteria`, `tasks`.
  - **Done when:** backlog generation, review (Gate 3) and traceability work with `DATA_DRIVER=postgres`.
  - *2026-11-20:* code and tests done (ADR-029; PGlite `backlog-data.test.ts` 8/8). Requirement and story links
    stay code arrays instead of join tables. Checked on Mumbai in Chrome: generate (9 stories, 25 criteria,
    35 tasks) → approve 9 (Gate 3 passed) → editing an approved story refused (409) → v2 copies its criteria and
    tasks → traceability 98. First page after a restart hit CONNECT_TIMEOUT again: the connection now retries once.
- [x] **PF-074 — Sprints, exports and change requests in Postgres** · Depends on: PF-073
  - **Done when:** sprint planning, Jira export and requirement changes work with `DATA_DRIVER=postgres`.
  - *2026-11-20:* code and tests done (ADR-030; PGlite `planning-data.test.ts` 9/9). Exports were already audit
    entries in Postgres. Fixed: approving a change wrote the approver's name into `requirements.approved_by` (uuid).
    Checked on Mumbai in Chrome: settings + plan + move out/in (stories depending on a draft held back, as
    designed); CR-01 proposed → approved (FR-08 v2, approver stored as user id) → second approve 409 → review
    mark saved; Changes page renders from Postgres.
- [x] **PF-075 — Postgres-only mode** · Depends on: PF-074
  - With `DATA_DRIVER=postgres` nothing touches the file store; demo mode keeps it.
  - Validate the `agent_run_id` foreign keys added `NOT VALID` in PF-071 (clear pre-PF-071 test data first).
  - **Done when:** the app runs with a read-only file system (unblocks PF-064).
  - *2026-11-20:* demo store refused when `DATA_DRIVER=postgres` (ADR-031); all Postgres-mode integration tests
    pass with the guard on; migration 0009 clears pre-PF-071 run links and validates the run foreign keys.
  - *2026-11-22:* checked on Mumbai with `DATA_DRIVER=postgres` after `db:migrate` + `db:check` passed: all 10 pages
    and 12 read endpoints answer 200 with no errors; a new project → source → discovery run (demo engine) works, with
    the live progress stream showing all 6 steps; `.data/productforge.json` unchanged (same mtime and size), so nothing
    touched the file store. Requirement history (PF-056) shows FR-08 v1 → v2 with CR-01 on real data.

## Week 8 — Hardening (from the test plan, 2026-11-20)

- [x] **PF-076 — Log redaction** · Depends on: PF-005
  - The logger masks secret-named keys and credential-shaped values, cuts strings over 300 chars, reduces errors
    to name + message.
  - **Done when:** unit tests show keys, JWTs and long document text never reach a log line.
- [x] **PF-077 — Architecture lint rules** · Depends on: PF-001
  - ESLint: route handlers can't import repositories, the DB, stages or `openai`; UI can't import `src/ai`
    (except the pure rule checkers) or the DB; files over 300 lines warn. Two routes moved to a run service.
  - **Done when:** `pnpm lint` fails on a client file importing the LLM client.
- [ ] **PF-078 — Rotate secrets before real data** **(ask first)** · Depends on: —
  - Rotate the Supabase secret key, DB password and OpenAI key pasted in chat earlier (SEC-21); update
    `.env.local` and Vercel. Done by the user in the dashboards.
  - **Done when:** old keys are revoked and the app still signs in and runs discovery.
  - *2026-11-29:* the owner's call — rotate **after** development is finished, not now, so a key
    change cannot be confused with a code failure mid-build. The eu-west-1 project has been deleted,
    so its credentials are dead already; what remains is the Mumbai secret key, DB password and
    OpenAI key. Accepted risk while there is only test data (same reasoning as 2026-11-20).
- [x] **PF-080 — Minor findings from the UI and tests review (2026-11-22)** · Depends on: —
  - `app/dashboard/layout.tsx` disables `no-restricted-imports` to read `dataBackend()` from `src/db/scope`:
    expose it from `src/lib` (next to `authDriver`) and drop the suppression.
  - Add `expect(arr.length).toBeGreaterThan(0)` before each `.every(...)` in discovery-data, planning-data and
    backlog-data tests (an empty array passes vacuously).
  - The `*-data.test.ts` files depend on earlier `it`s (`changeId`, approvals): move shared setup to `beforeAll`
    or make each `it` build its own prerequisites, so `-t` and `.only` work.
  - `tests/unit/ai/budget.test.ts` and `route-matrix.test.ts` delete `AI_RUNS_PER_USER_PER_MINUTE` in `afterEach`:
    use `vi.stubEnv` and `vi.unstubAllEnvs()` so a value set by CI or `.env` is restored.
  - Tests still missing from the review: an inflating-entry zip test (header lies low, data is huge) and a
    prompt-injection test that source text stays inside the untrusted-data block; the `onFile` upload path in
    `sources-panel.tsx` (sends `FormData`).
  - **Done when:** each item above is done or has a reason noted here.
  - *2026-11-29:* first, second and fourth items done. `dataBackend()` moved to
    `src/lib/data-backend.ts` (re-exported from `src/db/scope.ts`), so the layout no longer pulls the
    database client into its graph and the suppression is gone. Length guards added before the three
    unguarded `.every(...)` calls (`discovery-data:77` already had one). `vi.stubEnv` /
    `vi.unstubAllEnvs` replace the `delete process.env...` in `budget.test.ts`, `route-matrix.test.ts`
    and `api-keys.test.ts` (the third had the same defect, added after the review).
    Third item, partly: the change-request group in `planning-data.test.ts` now builds its proposal in
    a `beforeAll`, so `-t` and `.only` work on any one of its four tests. The rest of the sequential
    shape in the three `*-data` files is left alone on purpose — each `it` advances one pipeline
    narrative, and making every one self-sufficient would re-run discovery, PRD and backlog generation
    per test, in the suites that are already the slowest.
    Fifth item done across two sessions. `tests/unit/ai/blocks.test.ts` covers the prompt-injection
    case — `block()` is the whole §7.8 mechanism and had no test. `extract.test.ts` gained the zip
    tests: the entry-count half of the bomb guard (1002 entries declaring 1014 bytes between them
    pass the size check and are stopped by the count), and one pinning that the guard sums *declared*
    sizes, so a header that lies low walks past it — which turned up **PF-088**.
    `tests/unit/components/sources-upload.test.tsx` covers the `onFile` path: multipart FormData, the
    right URL, no content type to break the boundary, and nothing sent when the chooser is dismissed.
    Every assertion that could be checked without vitest was run against the real implementation
    first; the jsdom ones could not be, so the suite run is their first real exercise.

- [x] **PF-081 — Deferred minors from the final review (2026-11-22)** · Depends on: —
  - `run-progress.test.ts:74`: `slice(lastIndexOf + 2)` misbehaves when there is no frame boundary (latent, can only cause a false failure).
  - `run-progress.test.ts:59`: the `started` promise is not awaited.
  - The `empty:hidden` wrapper never hides now (cosmetic, a few px).
  - `word-diff`: add tests for repeated words and punctuation.
  - History panel refetches on every reopen (acceptable; cache if it shows up in traces).
  - Judge: keep the "judge output invalid" reason for non-matches instead of reporting "missed".
  - Extract `tier2Status()` from `discovery.eval.ts` (QUICK/demo gating) and test it.
  - Add tests for the judge's phrase/index fallback paths.
  - ADR-010 token cap: add `EVAL_TOKEN_CAP` or correct the ADR, once the user decides.
  - **Done when:** each item above is done or has a reason noted here.
  - *2026-11-29:* all nine settled.
    `run-progress.test.ts` buffer trim: with a partial frame in the buffer `lastIndexOf` is -1, so
    `slice(1)` ate its first byte; guarded, and checked both ways first. The unawaited `started`
    promise must stay unawaited to run during the read, so a no-op catch marks it handled —
    otherwise a throw in the loop reported an unhandled rejection over the real failure.
    `empty:hidden`: deleted rather than worked around. `RunProgressNote` always renders its
    `<p role="status">`, so the wrapper was never `:empty` and the class never fired; the live region
    has to stay mounted for a screen reader to announce the message.
    `word-diff`: tests for repeated words and punctuation, expectations taken from running it.
    Judge: a non-match dropped the reason on the floor, so the report said a bare "missed" whether the
    judge had said no or its output was unusable — the reason is kept and printed now. Both fallback
    paths tested (position when the counts line up, giving up when they do not). `tier2Status()`
    extracted from `discovery.eval.ts` and tested.
    History panel refetch: left as it is, as the item allowed — correct, just not cached, and nothing
    in a trace has pointed at it. ADR-010 token cap: already settled by PF-082.

- [x] **PF-089 — Show a member's name on their API key** · Module 0 (platform) · Depends on: PF-083
  - Split out of PF-086, where it was filed as a minor and is not one. An owner or admin sees
    another member's key as `Member <first 8 of userId>` because nothing resolves a user id to a
    name: `ownerLabel` has no directory to ask.
  - Needs a server-side lookup of the workspace's members that respects RLS, then the panel can
    show it. Decide whether the name rides with the keys payload or comes from a members endpoint.
  - **Done when:** an admin sees another member's name on their key, and a member who has left, or
  - **Done 2026-11-29 (ADR-039):** a nullable `name` on `workspace_members`, written from the verified session,
    with a one-time backfill from `auth.users` in migration 0013. The existing select policy already shows a member
    their teammates' rows, so no new policy, no endpoint reading the auth schema and no RLS-bypassing read were
    needed, and the table-level grants mean PF-086's column list is untouched. Answered the open question: the name
    rides with the keys payload as `{ keys, members }`, holding only the ids on the list, and a caller who sees only
    their own keys skips the lookup. Rejected letting a member write their own row - RLS cannot restrict columns, so
    the `isMe` UPDATE policy that needs would also let them rewrite their own `role`.
    whom the viewer cannot see, still falls back to the short id.

- [x] **PF-088 — A zip entry that lies low defeats the unpack guard (SEC-11)** · Depends on: —
  - Found while adding the missing zip tests for PF-080, and verified against the real `zipEntries`:
    the guard in `extract.ts` sums the *declared* uncompressed sizes from the central directory, so an
    entry whose header declares 10 bytes over 2 000 real ones is accepted. A test now pins that
    behaviour (`extract.test.ts`, "goes by the size a zip header declares").
  - For a STORED entry the damage is bounded by `MAX_UPLOAD_BYTES` (10 MB), so this is not currently
    exploitable in a harmful way. For a **DEFLATE** entry it is not bounded: a 10 MB upload that lies
    low in its header can inflate to gigabytes inside mammoth, and nothing checks the inflated size.
  - Options to weigh: read the compressed size (central directory offset 20) and sum
    `max(declared, compressed)`; refuse an implausible declared/compressed ratio; or cap what mammoth
    is allowed to produce. The first two are cheap and partial; the third is the real fix.
  - **Done when:** a DEFLATE entry that lies low is refused, with a test that fails without the fix.
  - *2026-11-29:* done, by the third option — the two cheap ones were rejected in ADR-038 because an
    attacker only has to declare a believable number to walk past them. `unpackedBytesWithin()`
    inflates each entry with `maxOutputLength` set to the remaining cap, so the decompressor refuses
    to allocate past it. Red-green checked against the real logic before the test was written: the
    bomb (declares 10, compresses to 211, inflates to 200 000) was **accepted** by the declared-size
    sum and is **refused** now; honest stored and deflated entries still pass and report their real
    size. The 50 MB cap itself is exercised only through `unpackedBytesWithin` with a small cap, not
    through `extractSourceText` — a real fixture would mean a 50 MB string in a unit test.

- [x] **PF-082 — Eval token cap** · Depends on: PF-029
  - ADR-010's cost guard: one `EVAL_TOKEN_CAP` for a whole `pnpm eval` run, shared by every eval file; stops before
    the next model call once reached, reports what ran, then fails with how to raise it. Demo engine uncapped.
  - **Done when:** unit tests show the cap refuses the next call, holds across two eval files, and the report states
    usage and an early stop.
  - *2026-11-22:* built (`tests/ai-evals/token-cap.ts`, `global-setup.ts`); 11 unit tests, red-green checked.

- [x] **PF-091 — Attack the sprint close-out** · Module 5 (sprints) · branch `m5-sprint-closeout` ·
      Depends on: PF-055
  - The adversarial pass the owner asked for ("inject data bugs, attack") over close-out — not more happy-path
    tests. It needs a database (PGlite reaches the repository layer), which is why it is not part of PF-055.
  - Targets, each one a way the recorded velocity or the carry-over could be corrupted:
    - a `doneStoryCodes` entry naming a story in **another workspace's** sprint;
    - two closes of the same sprint **racing**: both pass the `closedAt` check, then both write;
    - closing sprint 3 while sprint 2 is still open — where does the carry-over land?
    - a story carried into a sprint that **already holds it**;
    - story points changed by a **new story version** between the load and the write, so `completed_points`
      records a total that was never true;
    - `doneStoryCodes` repeated, empty, or ten thousand long.
  - **Done when:** each target either provably cannot happen or has a failing case and a fix, and
    `sprints_closed_together` / `sprints_completed_points` are shown to hold under each.
  - *2026-11-30:* run against the real service layer and the demo seed (`tests/integration/sprints/close-out-attacks.test.ts`,
    13 cases). **Three findings, all fixed, all checked red first** (ADR-041):
    - **two closes landing together both succeeded** — the guard and the write were separate
      transactions, so the second discarded the first: one sprint recorded call B's points while a
      story call A had recorded as delivered was carried out of it. Two *different* sprints of one
      project were worse: no guard fired at all. Now one atomic `replacePlanOnClose`; the loser gets a 409.
    - **10 000 codes produced an 89 KB error**, the message naming every unknown code. Capped the
      array at 500 and the message at ten names: 89 KB → 41 bytes.
    - **a sprint that finished nothing reported "measured velocity: 1"**, which would become the
      capacity of every later sprint and admit nothing. Zero is now treated as no measurement.
    - Held up unchanged: another workspace's sprint id is a 404 and a code only in another
      workspace's sprint is a 400 (tenant scoping); duplicate codes count once; a re-plan that
      discards hand placements leaves a closed sprint exactly as it was.
    - Not covered: the Postgres path of the new write never ran — the suite uses the demo store, so
      the pg implementation rests on types and on the project lock it borrows from `moveStory`.
      `sprints_closed_together` / `sprints_completed_points` were verified on PGlite under PF-055,
      not re-checked per attack.


      Depends on: PF-064
  - From the PF-064 whole-branch review. The seed is exercised only in store mode and `scripts/db-seed.ts` has no
    test of its own, which is why a script that could not load passed every check.
  - A test for `scripts/db-seed.ts` itself (argument parsing, the `DATA_DRIVER` refusal, the unknown-email
    message) and one that imports it in a child process, so a module-resolution break fails a test rather than a
    deploy.
  - Tests for step-name wrapping and `AppError` code preservation when a step throws.
  - Exclude `REJECTED` stories from the backlog need-check, so a project with rejected stories stops re-running it.
  - Cover the resume branches that have no test: a PRD draft with no approval, and stories with no sprints.
  - **Done when:** each item above is done or has a reason noted here, and one test fails if the seed script
    stops loading.
  - **Done 2026-11-29.** `tests/integration/scripts/db-seed.test.ts` runs the real script in a child process, so a
    module-resolution break fails a test instead of a deploy - the script must stay CommonJS, and nothing else
    imports it, which is why a script that could not load passed every check. It covers the `DATA_DRIVER` refusal and
    argument parsing (no `--email`, `--email` with no value, `--email` after another argument).
  - Step-name wrapping and `AppError` code and `details` preservation are covered by failing a step through
    `sourceRepository.insert`, with the plain-`Error` case keeping the original as its `cause`.
  - The need-check now ignores `REJECTED` stories, as `stories/service.ts` already does. The bug needed a story
    added by hand (which carries no criteria or tasks) and then rejected - a generated story keeps its criteria when
    rejected, so it was never the trigger. A regression test builds exactly that state.
  - Both resume branches now have a test: a PRD generated but never approved, and stories with no sprints.
  - **Reason noted, not done:** the unknown-email message has no test. It is reached only after a successful
    `auth.users` lookup, so covering it needs a live database, like the rest of `tests/integration/db`. The argument
    parsing that guards it is covered above.

## Week 9 — Access control and abuse limits (2026-11-22)

> Why now: the pipeline is built and all of its data is in Postgres, so the remaining work is making the public
> URL safe to hand out. See ADR-036. Each task below is one module, one branch, one pull request.


- [x] **PF-093 — Attack the Jira export** · Module 5 (exports) · branch `m5-sprint-closeout` ·
      Depends on: PF-050
  - The export is where this app's data leaves for someone else's spreadsheet or issue tracker, so a story's own
    text is untrusted input to a file format. Same instruction as PF-091: attack it, don't add happy-path tests.
  - **Done when:** a hostile story title cannot change the exported file's shape or meaning, and each case is shown
    to fail without the defence that stops it.
  - *2026-11-30:* `tests/integration/exports/jira-csv-attacks.test.ts`, 8 cases, end to end through `exportJira`.
    **No bugs found — `csvCell` already defends both attacks**, which is worth recording as much as a fix: a
    formula leader (`=`, `+`, `-`, `@`, tab, CR) is prefixed with `'`, and a title carrying `","` and a CRLF is
    quoted, so it cannot inject a row. Checked by removing each defence in turn: without the formula guard 2 cases
    fail, without quoting 3 do and the row injection actually lands. Also covered: tenant isolation (another
    workspace's project is a 404), GET/POST parity for PF-087's read key, the refusal when nothing is approved, and
    a hostile `epicKeys` value from PF-054 landing in one cell rather than reshaping the file.
  - Not covered: the file is never given to a real Jira importer here — that is still PF-050's done-when.

- [x] **PF-094 — Attack the backlog invariants** · Modules 2-4 · branch `m5-sprint-closeout` ·
      Depends on: PF-040
  - CLAUDE.md §7's rules 5, 6 and 7 are the product's promise — a human-approved backlog, every item traceable, and
    nothing approved by a machine. They were asserted by code review and by the tests of the features that happen
    to touch them, never attacked on their own.
  - **Done when:** each rule has a case that tries to break it through a route a caller actually has, and each case
    is shown to fail without the defence that stops it.
  - *2026-11-30:* `tests/integration/backlog/invariants.test.ts`, 8 cases. **Nothing broken.** An approved story
    refuses an in-place edit ("approved and frozen"); `startStoryVersion` adds `v2/DRAFT` and leaves `v1/APPROVED`
    as it was, and a second call is refused rather than leaving one code with two competing drafts; a requirement
    code that is unknown, absent, or real only in another workspace is refused; regenerating an approved story is
    refused, and regenerating its draft leaves exactly one approved row. Red-checked: removing `requireDraft`
    fails the freeze case, removing `validateLinks` fails both traceability cases.
  - Committed on this branch rather than its own: GitHub is unreachable from here, so the local `main` is stale and
    a branch cut from it would read as reverting every merge since.

- [x] **PF-095 — An API key could clear a human-review flag** · Module 8 (impact) ·
      branch `m5-sprint-closeout` · Depends on: PF-083
  - Found by attacking module 8. `refuseApiKeyApproval` guards all four gates, but not
    `markReviewed`, so a `write` key could POST `/api/changes/:id/reviews` and tick off the "Needs
    review" flag a requirement change raises — the only signal that stops a story built from the old
    requirement going into a sprint — with the audit entry naming the key as the reviewer.
  - **Done when:** a key cannot decide a change request or clear its flags, a person still can, and
    each case fails without the guard that stops it.
  - *2026-11-30:* guard added to `markReviewed` and, as a judgement call, to `discardChange` —
    approving and discarding are two halves of one decision, and guarding only one leaves the rule
    defeated by the other route (ADR-042). A key may still *propose*, which the suite pins
    explicitly. `tests/integration/impact/api-key-decisions.test.ts`, 5 cases; red-checked by
    removing both new guards, which fails exactly those two cases and leaves the human path green.

- [x] **PF-096 — Pin what an API key is allowed to be** · Module 0 (platform) ·
      branch `m5-sprint-closeout` · Depends on: PF-083
  - Follows PF-095, which found one missing guard in this area. The scope model itself had no test the local runner
    could execute — `tests/unit/lib/api-key.test.ts` needs `vi.mock` — so none of it had ever run outside CI.
  - **Done when:** both layers of the scope model are pinned, a key cannot outlive the access it borrows, a bad key
    is told nothing useful, and each case fails without the thing that stops it.
  - *2026-11-30:* `tests/integration/api-keys/scope.test.ts`, 11 cases. **No bugs: the model holds, in two
    independent layers.** A read key is refused outright on a mutating request, *and* `effectiveRole` caps it to the
    weakest role whatever its owner holds — so even if the surface header were ever wrong, every manager-gated
    action still refuses it on role alone. Also pinned: revoked, expired, and owner-left-the-workspace all refuse;
    unknown prefix, wrong secret and malformed header give one identical message, so there is no oracle; a key can
    neither mint nor revoke a key; and `requestSurface` classifies by method, treating an unknown method as
    mutating and anything off `/api` as a page.
  - Checked by inspection as well: every `GET` handler under `app/api` writes nothing but an audit row, which is
    the carve-out `auth-gate.ts` documents ("anything beyond audit on a safe method is a defect: make the route a
    POST"). `recordExport` is audit-only.

- [x] **PF-097 — AI vs human tracking** · Module 6 (intelligence) · branch `m5-sprint-closeout` ·
      Depends on: PF-053
  - The Modules sheet has carried this as a "Later" item with no code. It answers the PRD's **AI artifact approval
    rate ≥ 80%**, which PF-045 recorded as not measurable from an eval: an eval grades output against fixtures,
    while this is about what people did with that output, so it can only be read off real projects. Every row
    already carries `origin` (`ai` | `human` | `ai_edited`) and a status, so nothing new is recorded.
  - **Done when:** a project shows what share of the AI's proposals a person approved, how much they edited first,
    and how much they wrote themselves, without double-counting versions.
  - *2026-11-30:* `src/modules/impact/origin.ts` (pure `tally`/`originMetrics` + a `getOriginMetrics` loader),
    `GET /api/projects/:id/origin`, and a report page linked from the project page. The counting rule is the whole
    job and is documented in the module: an artifact is a *code* (or the project's one PRD), so an AI draft a
    person edited and then approved counts **once**; who proposed it is the origin of its **first** version, so a
    later `ai_edited` does not move it out of the AI's column — that would flatter the rate exactly where the AI
    needed the most help; it counts as approved if **any** version reached APPROVED, because editing an approved
    artifact opens a fresh draft beside it (ADR-006).
  - **The rate divides by what has been decided**, not by everything proposed. Dividing by every proposal showed a
    project mid-review as failing the 80% target when nothing had been judged yet — caught by reading the output,
    not the types. Pending work is reported beside the rate instead, and the rate is null until something is
    decided, never 0, which reads as a verdict.
  - Verified by executing it: the seeded demo project reads 13/13 proposed and approved (100%, meets target), and
    after a person edits one approved story into v2 it reports `edited=1, takenAsIs=12` with the story still
    counted once. 8 cases over the pure rule cover pending, rejected, human-written, out-of-order versions, the
    empty project and the target boundary. **The UI is unverified** — no runner here can render a component.

- [x] **PF-098 — Release notes from approved changes** · Module 6 (intelligence) ·
      branch `m5-sprint-closeout` · Depends on: PF-053, PF-056
  - Listed under "Later (not scheduled)" and in the tracker's Modules sheet with no code. Built because it needs
    no model call and no blocked dependency: the facts are already recorded, so "what changed since we last agreed
    the spec" is a query rather than a generation. **Flagged for the owner:** this was unscheduled work; say if it
    should wait.
  - **Done when:** a project's changes read as a document a person can paste into a release, grouped by the PRD
    version that agreed them, with nothing listed twice and nothing silently dropped.
  - *2026-11-30:* `src/modules/impact/release-notes.ts` (pure `releaseNotes` + `releaseNotesToMarkdown`, and a
    loader), `GET /api/projects/:id/release-notes` with `?format=md` for the file. A span runs from one approved
    PRD version to the next, `(previous approval, this approval]`, and work agreed since the latest approval is
    **Unreleased** — real, agreed, not yet in an approved spec. Audited like every other export (SEC-06), which
    widened `recordExport`'s union by one word.
  - Two defects found by reading the generated document rather than the types:
    - **"PRD v1 — nothing was agreed in this span."** The original requirements are confirmed at Gate 1, not
      through change requests, so the version that first agreed the spec read as empty. Spans now carry the
      requirements whose first approval falls in them.
    - **A changed requirement was listed twice** in one span, once as agreed and once as changed — and it had
      vanished from the span that originally agreed it, because `listByProject` returns only current versions. Now
      uses `listVersions`, and a code any change in the span reports is reported there only.
  - Verified by generating a real document: PRD v1 lists the seven original requirements, NFR-01 among them at its
    original wording, and the Unreleased span shows NFR-01 v1 → v2 with its reason, FR-07 added, and the five
    stories approved since. No UI: release notes are a document to paste, so the route serves Markdown.

- [x] **PF-099 — Try duplicate detection without embeddings** · Module 6 (intelligence) ·
      branch `m5-sprint-closeout` · Depends on: PF-040
  - Duplicate detection is planned with pgvector embeddings and parked under "Later"; neither pgvector nor
    embedding calls are available here, and the repo's philosophy is rules-first, so the deterministic half was
    worth measuring.
  - **Done when:** either a detector good enough to show a person, or a recorded reason not to build one.
  - *2026-11-30:* **built, measured, not shipped** (ADR-043). Plain token overlap scored US-004 "View
    transactions" against US-005 "Filter transactions" at **0.75** — genuinely different stories, and the top pair
    in the project. Weighting terms by rarity within the project brought it to 0.60, still above any useful
    threshold, while a planted near-duplicate ("Export reports" beside "Download reports", sharing its
    requirement) scored **under 0.25 and was missed**. Titles alone ranked correctly but with a 0.25-against-0.18
    margin, which nothing can threshold.
  - The cause is not tuning: the generated stories reuse phrasing — US-004 and US-005 have **byte-identical**
    `soThat` text — so full-text overlap measures the generator's boilerplate, while a real paraphrase
    ("download" against "export") shares no tokens at all. The two failures pull opposite ways, so no threshold
    fixes both. The original plan's choice of embeddings is right, and now has numbers behind it.
  - The code was deleted rather than left behind a flag; the ADR is the artifact. If something is wanted sooner,
    the honest options are exact-title matching or a "most similar stories" list with no duplicate claim

- [~] **PF-083 — API keys for service-to-service calls** · Module 0 (platform) · branch `m0-api-keys` ·
      Depends on: PF-013, PF-015 · *(code finished 2026-11-23; the box stayed unticked — see the last bullet)*
  - Browsers keep their Supabase JWT session (ADR-021); anything that is not a browser authenticates with a
    workspace API key, and **every key acts as the member who created it**, so no policy changes (ADR-036).
  - `api_keys` table + RLS + migration 0010: `workspace_id`, `user_id` (issuer), `name`, `prefix`, `secret_hash`,
    `scope`, `created_at`, `last_used_at`, `expires_at`, `revoked_at`. The plaintext key is shown once and never
    stored; only a SHA-256 hash and the non-secret `prefix` (for display and log correlation) are kept.
  - *2026-11-23:* data layer done (`src/db/schema/api-keys.ts`, migration 0010, `src/modules/api-keys/`,
    PGlite policy tests). One `scope` per key, not a list: write subsumes read, and no scope approves.
    `expires_at` is mandatory and the table caps it at 366 days.
  - *2026-11-23:* verify path and enforcement done (`src/lib/api-key.ts`, `src/lib/request-key.ts`,
    `src/modules/api-keys/service.ts`, the gate, `currentContext`, both routes). Enforcement is by HTTP
    method, not by role: see the ADR-036 follow-up — member writes have no role check, so the ceiling alone
    could not hold a `read` key to reads.
  - *2026-11-23:* **done.** Settings screen, audit trail and architecture note finished; whole-branch review
    READY WITH FIXES (0 Critical), all three Important fixed: the route matrix now calls all 35 mutating routes
    with a `read` key and asserts 403 with the scope's own message; first use writes an `api_key.first_used`
    audit row (reads are not audited, so `last_used_at` alone left no trace a key had gone live); and a refused
    key is told *why* once it has proved possession of the secret, while the three pre-authentication failures
    stay byte-identical. See the two ADR-036 follow-ups. **Not run anywhere:** every test on the branch is
    unexecuted (vitest cannot start in Claude's VM) and nobody has seen the settings page render.
  - `src/modules/api-keys/{schema,service,repository,store-repository,pg-repository}.ts` in the usual shape.
  - `src/lib/auth-key.ts`: `Authorization: Bearer pf_…` → prefix lookup → constant-time hash compare → expiry and
    revocation check → membership re-read → context via the existing `actAs(user_id)` path, with the key's
    effective role the **lower** of its scope and the member's current role. Touches `last_used_at`.
  - Scopes are `read` and `write` only. A key is refused (403) on every approve/confirm route whatever its owner's
    role, because approval is a human action (CLAUDE.md §7.7).
  - On `/api/*` a bearer key authenticates the request and the cookie is ignored; `/dashboard/*` never accepts a key.
  - Settings → API keys: create (name, scope, expiry), the key shown once, list with prefix and last used, revoke.
  - Audit entries for create, revoke and first use. `docs/ARCHITECTURE.md` gains the auth model section.
  - **Done when:** a key made in the UI reads `GET /api/projects` from `curl`; the same key is refused on an
    approve route, after revocation, after expiry, and once its member is removed from the workspace; the route
    matrix test calls every write route with a `read` key and gets 403; no test or log line ever contains a
    plaintext key.
  - *2026-12-13:* **status corrected to `[~]`, and what is left is one empirical check.** Every code and test
    clause is met: the suites exist for the refusals and the route matrix, and the leak clause holds by
    construction — `src/lib/logger.ts`'s `SECRET_VALUE` redacts `pf_(live|test)_<prefix>_<secret>`, the exact
    format `mintApiKey` produces, and `SECRET_KEY` redacts any field named like a key. What nobody has done is
    the live half: make a key in the settings UI and read `GET /api/projects` with it from `curl`. That needs a
    running app, so it belongs with PF-060/PF-064.

- [x] **PF-086 — PF-083 follow-ups from the final review** · Module 0 (platform) · branch `m0-api-key-polish` ·
      Depends on: PF-083
  - The eleven minors the whole-branch review triaged to backlog, none of which block the merge:
    column-level `SELECT` grant so `secret_hash` never rides along on a `select *` (needs
    `pg-repository.ts`'s three `select *` calls turned into explicit column lists first); the PGlite suite's
    exact-count assertions and shared-database ordering; `expectRlsRefusal` accepting any 42501 so a policy
    denial and a missing column privilege look alike; the non-atomic `refreshEpics` backstop; the 490-line
    `api-keys.test.ts`; four Task 3 test gaps (revoked rows keeping no Revoke button, the plaintext on a second
    create and on unmount, the empty-state wording); client-clock expiry refusing 366 days when the clock runs
    ahead; `ownerLabel`'s dead branch; and date hydration.
  - **A key shares its owner's 5-open-stream cap** on `GET /api/projects/:id/runs/live`, so a busy key can lock
    the human out of their own dashboard. **Done in PF-084** by re-keying the cap on the principal; it stays a
    concurrency cap and is not folded into the counters (ADR-037).
  - **Member names:** an owner or admin sees another member's key as `Member <first 8 of userId>`, because no
    member directory exists. Needs a backend lookup before the UI can show a name.
  - **Done when:** each item is done or has a reason noted here.
  - *2026-11-29:* **the column grant is done** — the one security item of the eleven. The three
    `select *` calls and both `.returning()` calls in `pg-repository.ts` now name their columns,
    `toApiKey` takes a row without `secretHash` so the type forbids it too, and migration 0012
    revokes the member's table-level SELECT and re-grants it over the ten columns that are not
    `secret_hash`. RLS chooses rows, never columns, so this is what keeps the hash in the verify
    path. The verify path reads it through `adminDb()` and is unaffected. `rls-grants.test.ts`
    expects `api_keys: ["INSERT"]` now and asserts `secret_hash` is not in the member's column
    privileges. the rest followed the same day.
  - **`expectRlsRefusal`** accepted any 42501, and a missing GRANT raises 42501 too — which the
    column grant above made load-bearing, since an ungranted column then looked exactly like a
    policy working. Split into `expectRlsRefusal` (policy) and `expectPrivilegeRefusal` (grant); the
    three callers that really meant a privilege say so. `scope.ts` keeps the driver error as `cause`
    on its FORBIDDEN, so a mapped one stays tellable apart; `cause` is not in the API error shape.
  - **Clock-skew expiry:** the form works the date out from the browser's clock while the table
    checks it against the server's `created_at`, so a clock a second fast refused the documented
    366-day maximum. Inside five minutes it is brought back to the latest allowed; past that it is
    still refused.
  - **`refreshEpics`** refused an API key's approval mid-loop, leaving epics it had already moved.
    The sweep is decided before the first write now.
  - **Date hydration:** `Intl.DateTimeFormat` was left to the runtime's zone, so the server and the
    hydrated page disagreed — verified as a real off-by-one-day (23 Nov UTC vs 24 Nov IST). Both
    formatters pinned to UTC and the timestamp says so. Appended rather than asked of Intl:
    `timeZoneName` cannot be combined with `dateStyle`/`timeStyle` and throws at construction.
  - **`ownerLabel`**'s "Yours" branch was unreachable (both callers sit inside `!mine`) and would
    have read "Yours's key". Removed, with the argument it needed.
  - **Three Task 3 gaps** covered: no Revoke on a revoked or expired key, the first plaintext
    replaced rather than stacked on a second create, none brought back after unmount. The fourth,
    the empty-state wording, was already covered by "acts as you".
  - **Deliberately not done.** *The PGlite suites' exact counts and ordering* — the same shape as
    PF-080's third item, left for the same reason. *Splitting the 698-line `api-keys.test.ts`* —
    churn with no behaviour change on an unmerged branch; the conflict risk outweighs it.
    *Member names* — not a minor: it needs a member-directory lookup on the server. Raised as
    **PF-089**.

- [x] **PF-087 — Let the Jira sync use a read key** · Module 5 (sprint & export) · branch `m5-export-read-key` ·
      Depends on: PF-083
  - ADR-036 names the Jira sync as a motivating case for API keys, but it cannot use a `read` key: generating
    the export is `POST /api/projects/:id/exports/jira` (it takes options in a body), and enforcement is by HTTP
    method, so a POST demands `write`. Generating an export file reads data and changes none.
  - Two routes out, neither free: exempt that path from the method rule, which weakens the one invariant all
    enforcement rests on; or offer a GET form that takes its options as query parameters, leaving the POST alone.
  - Until this landed the sync had to run with a `write` key — over-privileged for what it does, though still
    capped at its owner's role and still unable to approve anything.
  - **Done 2026-11-29:** took the GET form, not the exemption (ADR-036 follow-up). `GET /api/projects/:id/exports/jira`
    takes the same options as query parameters; the POST is untouched for the export page's form. No new exemption was
    needed - appending an audit row on a safe method is the one already documented in `src/lib/auth-gate.ts`, which the
    PRD/backlog Markdown and traceability CSV routes use. `JiraExportQuery` converts query strings before validating and
    takes only `true`/`false` for `includeTasks`, so an unrecognised value is a 400 naming the field, not a silent
    default. Covered by `tests/unit/exports/jira-query.test.ts` and a read-key test in `api-keys.test.ts` that also
    pins the POST still refusing a read key.
  - **Done when:** the Jira export can be driven by a `read` key, or this is closed with the reason recorded.

- [x] **PF-084 — HTTP rate limits and `Retry-After`** · Module 0 (platform) · branch `m0-rate-limit` ·
      Depends on: PF-083 · *(finished 2026-11-23; box ticked 2026-12-13, see the last bullet)*
  - Today only AI runs, sign-in and live views are metered (PF-062); the other 42 routes are not, and no 429
    anywhere sets a `Retry-After` header, so a well-behaved client cannot back off.
  - `src/lib/rate-limit.ts`: fixed-window counters in Postgres keyed by principal (user id or API key id) and route
    class, with the limits in env. Postgres rather than memory because Vercel runs many instances and the AI budget
    already proved the pattern (ADR-035).
  - Route classes and starting limits: upload 10/min, export 20/min, generate 12/min (on top of the run budget),
    other writes 60/min, reads 240/min.
  - Unauthenticated paths (`/login`, `/auth/*`) get a per-IP guard in `proxy.ts`: in-memory, per-instance and
    therefore approximate — a speed bump in front of Supabase's own sign-in limit, not the real control.
  - `errorResponse` sets `Retry-After` on every `RATE_LIMITED` response, including the existing AI budget 429.
  - **Done when:** a unit test shows a window counting and resetting; an integration test gets 429 with a
    `Retry-After` header on the 11th upload inside a minute; two separate contexts share one counter (PGlite);
    the AI budget's 429 carries the header.
  - *2026-12-13:* **box ticked against the clauses, each with the test that meets it.** Windows floor and roll
    over (`tests/unit/lib/rate-limit.test.ts`, including the last millisecond of a minute and the first of the
    next); `Retry-After` is asserted on the limiter's own 429 and on both of the AI budget's, per-minute and
    monthly (`tests/unit/ai/budget.test.ts`); the shared counter, the refusal with how long to wait, and the
    first call of the next window are asserted against PGlite (`tests/integration/db/rate-limit-data.test.ts`);
    the upload route's 11th call is in `tests/integration/api/rate-limit.test.ts`. The last two use `vi.mock`,
    so they run in CI and not in Claude's VM.
  - *2026-11-23:* counter done (ADR-037): `rate_limit_hits` + migration 0011 + `src/lib/rate-limit.ts`,
    admin-written with every grant revoked, a one-statement upsert (25 concurrent calls → exactly 10 allowed),
    failing open with `logger.error`, and `Retry-After` on every `RATE_LIMITED` — including the AI budget's
    monthly 429, which had been inheriting a misleading 60 seconds when that budget resets on the 1st.
    Left: classifying each request and applying the limit (Task 2).
  - Follow-up noted, not in scope: the live-view cap stays an in-memory **concurrency** cap, re-keyed by
    principal so a key no longer consumes its owner's five slots. It is deliberately *not* moved onto the
    counters: a fixed-window counter counts opens per minute, which is not what that cap means (ADR-037).
  - Follow-up: a pool-level `statement_timeout` on the admin client in place of the 2 s client-side race, so an
    abandoned counter query cannot retain its pooled connection. Needs a run to see what a cap would do to
    `db:audit` and `db:check`, which share that pool.
- [x] **PF-090 — Scan the client bundle for secrets in CI (SEC-04)** · Module 0 (platform) · branch `m0-bundle-scan` ·
      Depends on: PF-016
  - SEC-04 asks that AI and service keys never reach the browser, checked by a CI step that scans the client bundle.
    The architecture already keeps server-only code out of the client graph, but nothing checked the result: one
    mis-named `NEXT_PUBLIC_`, or an import dragging a server module into a client component, would ship a key to
    every visitor and no test would notice.
  - `pnpm scan:client` walks `.next/static` after `pnpm build` and fails on key-shaped values: OpenAI keys, JWTs,
    ProductForge keys, Supabase secret keys, database URLs carrying a password, and the `service_role` role name.
    Source maps are scanned too, since they are served and carry the original text.
  - Values only, never variable names: a bundle legitimately mentions `OPENAI_API_KEY` in a thrown message, while the
    value has no reason to be there. Each pattern is guarded so it cannot fire inside a longer identifier — a
    minified `.disk-aaaa…` class is not an OpenAI key. Findings are reported masked, with the file and line.
  - No allow-list: this codebase has no browser Supabase client (ADR-023), so even a public anon JWT in the bundle is
    worth a look. An empty or missing `.next/static` fails the step rather than passing silently, so a broken build
    cannot look like a clean one.
  - **Done when:** CI fails if a key-shaped value is in the client bundle, and the detector has tests. Both done
    2026-11-30; the scanner was also run against a real local build (27 files) and reported nothing.

- [x] **PF-102 — The stand-in runner ran `beforeAll` before every test** · Module 0 (platform) ·
  branch `m5-sprint-closeout` · Depends on: —
  - Found while checking why `prd-data` (2/7) and `agent-runs-data` (6/8) failed under
    `scripts/run-ts.mjs` while both are green in CI. `beforeAll` was pushed onto the same list as
    `beforeEach`, and `afterAll` onto `afterEach`, so a PGlite suite built a **fresh empty database
    before every test and closed it after**. The first test wrote a PRD draft and passed; the second
    looked for it in a database that had been created a moment earlier.
  - **Fix:** the hooks keep sharing the per-test lists, so each keeps the scope it was registered in,
    and two sets mark the ones that run once — before the first, and after the last, test carrying
    them. `tests/unit/tooling/hook-lifecycle.test.ts` is the regression test; it is near-tautological
    under vitest, which is the point — it guards the stand-in runner.
  - **Effect:** every PGlite suite now runs in this environment — 126 tests across 12 files, all
    green, including the real row-level-security suites. The 13 files using `beforeAll` were each
    re-run to confirm nothing depended on the old behaviour.
  - No false greens came of the bug: re-running setup makes tests *more* isolated, so a suite
    depending on earlier state failed loudly rather than passing wrongly.
  - **Left:** `vi.mock` is still unshimmed, so `api-keys-data`, `rate-limit-data` and
    `integration/api/rate-limit` cannot start here. Faithful `vi.mock` needs transform-time hoisting
    (plain ESM evaluates imports before the call runs), which is more machinery than it is worth
    today — those three stay CI-only. One known divergence is recorded in the shim: it clears env
    stubs after each test, where vitest leaves them standing.
  - **Done when:** the hook-lifecycle test passes, and the suites that exposed the bug do too. ✅
- [x] **PF-103 — Attack the provenance rule in the database (§7.3)** · M3 Stories / M0 Platform ·
  branch `m3-provenance` · Depends on: —
  - Rules 5, 6 and 7 were attacked at the service layer by PF-094. This asks the other question: what would
    the **database** accept from a path that forgets? `tests/integration/db/provenance.test.ts`, under real RLS
    on PGlite, 6 cases.
  - **Held already:** rule 5 is a real constraint (`cardinality(requirement_codes) >= 1`), and the composite
    foreign keys refuse a run or a parent story belonging to another workspace.
  - **Found:** `origin = 'ai'` with `agent_run_id` null inserted happily. Rule 3 was the service layer's habit,
    not an invariant — the next bulk write or repair script would leave rows nothing can trace to a run.
  - **Fixed:** migration 0014 adds `origin = 'human' or agent_run_id is not null` to all six tables carrying
    both columns, with `ai_edited` on the strict side (ADR-046). Controls pin that a hand-written row, which has
    no run by definition, is still accepted. All 132 database tests pass unchanged.
  - **Known gap, left open deliberately:** `requirement_codes` are free text; the database checks only that the
    list is non-empty, not that the codes resolve to requirements of that project. The service checks it.
  - **Numbering:** this is `0014` on this branch, and PR #23 also has an `0014`. Whichever merges second
    renumbers and re-runs `pnpm db:generate`. Each chain is internally correct meanwhile.
  - **Done when:** the attack is refused, a human row is still accepted, the database suite is green. ✅

- [x] **PF-104 — Attack the Idempotency-Key promise (§8)** · AI Core · branch `m3-provenance` · Depends on: —
  - `tests/integration/ai/idempotency-race.test.ts`: two controls (the same key twice in sequence replays; two
    keys are two runs) and the attack — the same key on two requests in flight.
  - **Found:** both requests read "no record", both generated. `runStage`'s already-running guard (ADR-027)
    masks this with a slow model by failing the second with CONFLICT, but a quick stage or a second instance
    produces a real second run. The contract — a repeated key returns the first result — held in neither case.
  - **Fixed** for discovery and the PRD with `withReservedIdempotency`: the key is reserved first, carrying the
    id the run will be created with, so the primary key decides the race and the loser gets the winner's run
    back, in flight or done (ADR-047).
  - **Also:** the memory store now refuses a duplicate `agent_runs.id`, as the primary key always did in
    Postgres. Without it the race passed on the memory driver — a stand-in that is laxer than the real thing
    makes its tests prove less than they look like they prove.

- [x] **PF-105 — Reserve idempotency for the backlog pipeline and change proposals** · AI Core ·
  branch `m3-provenance` · Depends on: PF-104
  - PF-104 assumed these needed a nullable `result_id` and a migration, because neither can name its result
    id before doing the work. Checking rather than assuming found a cheaper route: `RequirementChange` already
    takes a caller-supplied `id`, and the pipeline can reserve one run id per stage it *may* run, because
    `load` already drops ids with no row behind them — a stage that never runs costs nothing.
  - So `withReservedIdempotency` gained a `makeId` hook. The pipeline reserves three ids and joins them, the
    change proposal reserves the id its row will be inserted with. No migration.
  - One care point: the pipeline's `load` now returns **null** until a run exists, rather than an empty
    result. Telling "nothing yet" from "nothing to do" is what lets a loser wait instead of reporting that
    nothing happened. A pipeline with no stage to run is a no-op, so repeating that costs nothing.
  - Red-checked: both new cases fail against the old code and pass against the new.
  - **Done when:** the race test passes for `generateBacklog` and `proposeChange`. ✅

- [x] **PF-106 — Attack the failed-run path (§7.2)** · AI Core · branch `m3-provenance` · Depends on: —
  - §7.2 hides three promises in one sentence: nothing is written, the retry is *told what was wrong*, and the
    run is marked failed. `tests/integration/ai/failed-run.test.ts` drives the **real** discovery stage with a
    stubbed model, so the real business rules decide, 5 cases.
  - The sharp one: a requirement labelled `EXPLICIT` whose `sourceQuote` appears in no source. It is valid
    JSON and a lie about evidence, which is the product's whole claim. Refused twice, nothing written, and the
    retry's feedback names the rule that failed.
  - **No defect found.** The controls make that mean something: the same output with a quote really in the
    source is saved; a retry that lands writes once, not twice; and a fresh run after a failed one still works,
    so a failure leaves nothing poisoned behind it.
  - **Done when:** 5 cases pass with their controls. ✅

- [x] **PF-107 — Measure the traceability matrix at size** · M6 Intelligence · branch `m3-provenance` ·
  Depends on: —
  - The Performance sheet's "Traceability query (200 stories) ≤ 500 ms" had sat unmeasured since it was
    written, and 16 of its 17 rows still do. `tests/integration/traceability/scale.test.ts` clones the seeded
    backlog to 50 and then 200 stories and times the real `getTraceability`.
  - **Measured: 2.6 ms at 50 stories, 11.1 ms at 200 — a 4.2x cost for 4x the data, so linear.** The test
    asserts the ratio, not the milliseconds: shape travels between machines, absolute times do not.
  - **What that settles:** the matrix itself is not the risk. `loadBacklog` issues a fixed five reads whatever
    the backlog's size and then runs a pure function over the result, so nothing here scans per story. What is
    left of the 500 ms is database round-trips, five of them, which PF-064 can measure for real.
  - **Done when:** a 200-story matrix builds and growth is no worse than linear. ✅

- [x] **PF-108 — Check the security headers against a running server** · M0 Platform ·
  branch `m3-provenance` · Depends on: —
  - SEC-18 and PF-019 had only ever been asserted in-process. The dev server was running on the developer's
    Mac and the browser pane could reach it, so the headers were read off a real response for the first time.
  - **Measured on `GET /login`:** a CSP carrying a per-request nonce with `strict-dynamic`, `object-src 'none'`,
    `base-uri 'self'`, `frame-ancestors 'none'`; `X-Frame-Options: DENY`; `X-Content-Type-Options: nosniff`;
    `Referrer-Policy: strict-origin-when-cross-origin`; `Permissions-Policy`; `Cross-Origin-Opener-Policy`.
    Three loads gave three different nonces, so PF-019's nonce is genuinely per request and not a constant
    that merely looks like one.
  - **Two things that look like gaps and are not:** `script-src` carried `'unsafe-eval'` and there was no HSTS.
    Both are dev-only by construction — `src/lib/csp.ts` adds `'unsafe-eval'` and `ws: wss:` only when
    `NODE_ENV !== "production"`, and `next.config.ts` adds
    `Strict-Transport-Security: max-age=63072000; includeSubDomains` only when it is. Checking the code rather
    than reporting the live response was the difference between a finding and a false alarm.
  - **Left for SEC-18:** the same read against the production URL, which is what the row asks for and what only
    the deploy can give. `preload` is deliberately absent from HSTS — it is a one-way door.
  - **Done when:** the headers are read from a real response and every absence is explained. ✅


- [x] **PF-101 — Attack the traceability reads across two workspaces (SEC-17)** · M6 Intelligence ·
  branch `m6-traceability-attacks` · Depends on: —
  - Traceability is the widest single read in the product — it walks requirements, PRD, stories, criteria, tasks
    and change reviews at once — and SEC-17 had sat Pending since the row was written.
  - Two suites, 11 cases: `tests/integration/traceability/cross-workspace.test.ts` (service layer, memory
    driver) and `tests/integration/db/traceability-isolation.test.ts` (real Postgres RLS on PGlite with the
    real migrations). The matrix, the coverage score, the gap count and the CSV export are each refused to a
    neighbouring workspace, and the four repositories behind them return nothing on their own, not only behind
    `getProject`.
  - **No defect found.** Recorded as a negative result on purpose: every attack is paired with a control that
    makes the empty answer mean something — the same call, the same project id, a session inside the workspace,
    returning rows; a QA member still reading the matrix, so the refusals are about the workspace and not the
    role; and a real export appearing through the same reader that saw nothing after the refused one.
  - **Found along the way:** the PGlite suites *do* run in this environment. `rls`, `rls-grants`, `rls-members`,
    `rls-writes`, `repositories` and `data-audit` are 82/82 green under `scripts/run-ts.mjs`. The standing note
    that database tests cannot run here was about vitest's native binary, not the database. `prd-data` (2/7) and
    `agent-runs-data` (6/8) fail on shared state between cases and `vi.mock` is unshimmed — harness gaps, not
    product defects; both are green in CI under vitest.
  - **Done when:** 11 cases pass with their controls, `tsc` and `eslint` clean. ✅

- [x] **PF-100 — Attack the untrusted-data boundary** · AI Core (prompts) · branch `m1-prompt-injection` ·
  Depends on: —
  - CLAUDE.md §7.8 had never been attacked. Six attacks drive the real `renderPrompt` of the discovery, PRD and
    QA stages; five landed (`tests/integration/ai/prompt-injection.test.ts`).
  - **Found and fixed:** a project name with a line break added top-level lines in all six stages; a source's
    file name closed its tag and opened a second `<source>`; a clarifying question closed `<answers>` early; a
    story title forged a `<note>` the reviewer never wrote; the PRD's Gate 1 rejects were printed outside every
    block. One escape list now covers every delimiter, plus `attr` and `headerValue` (ADR-045).
  - A unit test asserted the forged-note hole was intended behaviour ("leaves an unrelated tag alone"); reversed.
  - **Done when:** the six attacks pass, benign input renders byte for byte as before (pinned, so the evals stay
    comparable and the prompts stay at v1), `tsc` and `eslint` clean. ✅


## Later (not scheduled)

- Jira API sync · team collaboration / comments · domain templates · analytics · queue worker for long
  jobs (Redis/BullMQ) · duplicate-story detection with embeddings (**PF-099 already did the
  deterministic half**; only the pgvector part is left)
- Release notes came off this list and were built — see PF-113. Keep this line honest: it is read as
  the list of what does not exist yet, and a stale entry gets finished work re-proposed as new.

- [x] **PF-109 — Reject unknown keys at the export boundary** · Module 5 (exports) ·
  branch `m5-export-strict-options` · Depends on: —
  - A key the schema does not declare was stripped in silence, so a typo'd option produced a successful export
    that ignored it — and let a test ask for a `step` the enum never had and pass for three weeks (ADR-048).
  - **Done:** `JiraExportOptions` is a `z.strictObject`; an undeclared key is a 400 naming the field.
    `JiraExportQuery` stays lenient so junk URL parameters are still ignored, and the GET/POST parity test
    still passes. Red-checked: the new assertion fails with `z.object` restored.
  - **Left, deliberately:** the other thirteen `parseOrThrow` sites at the request boundary (projects,
    requirements, sources, sprints, prd, impact, api-keys) still strip. Each needs checking that no caller
    relies on a key being dropped — a PATCH body echoed back from a GET is the case to look for — so they are
    not worth one sweeping change.

- [x] **PF-110 — A replayed pipeline can hand back fewer run ids than it will create** · AI Core ·
  branch `m3-idempotency-completed-at` · Depends on: —
  - **Done (ADR-049):** `idempotency_records.completed_at`, set once the work behind the key returns. The
    pipeline's replay trusts a short list only when the marker is set; until then it waits, and after ~2s it
    answers with the runs that exist — the behaviour it had before — so a duplicate request can be delayed
    slightly but never fails where it used to succeed.
  - **Least privilege:** 0005 revoked UPDATE on this table, so 0017 grants it back for `completed_at` only,
    with a policy that lets just the record's creator set it. A member who could set someone else's marker
    early would cause the very partial replay this prevents. Three tests in `rls-writes` cover it, each
    red-checked: pull the grant and the creator is refused; widen the policy and the other member succeeds.
  - **Left, and recorded in ADR-049:** a pipeline that runs longer than the wait can still hand a duplicate a
    short list. The marker makes a finished pipeline trustworthy, not a running one visible. Closing that
    means following a stage by id before its row exists, which changes a type the UI reads.

- [x] **PF-111 — Repair the migration journal after the 0014/0015 renumbering** · M0 Platform ·
  branch `m0-migration-repair` · Depends on: —
  - `pnpm db:migrate` failed with `column "closed_at" of relation "sprints" already exists`. The cause was
    the renumbering in PR #23: the database recorded the close-out migration at `1795250000000` under its old
    number 0014, a timestamp the renumbered journal no longer held.
  - **The serious half:** `0014_origin_has_run` carried an earlier `when` than that record, so the timestamp
    rule counted it as applied. It never ran — `db:state` found 0 of its 6 provenance checks in production.
    Every generated row was free to carry no `agent_run_id`, which is the invariant CLAUDE.md §7.3 asks for.
  - **Done (ADR-050):** the journal now matches the record — close-out at `1795250000000`, `origin_has_run`
    at `1795250000001` so it applies. `db:migrate` refuses to run when the database records a timestamp the
    journal lacks, with the pure part of that check unit-tested and red-checked. New `pnpm db:state` reports
    what is recorded against what is actually present, including rows that would break a pending CHECK.
  - **Done when:** `pnpm db:state` shows every entry recorded and every probe satisfied. Until `db:migrate`
    runs, 0014 and 0017 are still missing from the database.

- [ ] **PF-112 — Validate the provenance checks against the rows already there** · M0 Platform ·
  Depends on: PF-111
  - 0014 went on `NOT VALID` (ADR-051) because 12 production rows break it: `origin` is `ai` or
    `ai_edited` with no `agent_run_id`. New writes are enforced from now on; these are not covered.
  - **First, facts:** `pnpm db:state` now counts them per table. The failure named `requirements`, so
    at least some are there. Check whether they sit in the demo project or in real work, and whether
    their project's `discoveries.agent_run_id` plausibly wrote them.
  - **Then one decision, deliberately not taken in a migration (ADR-051):** backfilling the run id
    attributes a row to a run that may not have written it; `origin = 'human'` claims a person wrote
    it; deleting loses work. If they are demo rows, re-seeding is honest and cheapest.
  - **Done when:** no row breaks the checks, and `ALTER TABLE ... VALIDATE CONSTRAINT` has run for all
    six, so the rule covers every row and not only the new ones. No snapshot change is needed.

- [x] **PF-113 — Cover the release-notes builder** · Module 6 (intelligence) ·
  branch `m6-release-notes-tests` · Depends on: —
  - 270 lines and a public route with no test of any kind. The two defects it has already had were found
    by reading a generated document, so nothing protected them from coming back.
  - **Done:** eight cases over `releaseNotes`, which is pure, so every claim its comments make is checkable
    without a database. Both defects are now regressions — PRD v1 carries the requirements confirmed at
    Gate 1 rather than reading empty, and a requirement a change request carried is reported once, under
    that change. Also the span boundary `(from, to]`, the open span appearing only when it holds something,
    spans newest first, undated records counted rather than dropped, a story dated by its first approval,
    and drafts ignored.
  - **Red-checked, all three that matter:** drop the Gate 1 originals and the first test fails; remove the
    double-report guard and only the second fails; make the span end exclusive and only the boundary fails.
  - **Left:** nothing — PF-119 closed this out.

- [x] **PF-118 — Give the QA stage a suite of its own** · AI Core · branch `m1-csv-pinned` ·
  Depends on: —
  - Found during the Module 4 review: `src/ai/stages/qa.stage.ts` was the only stage with no direct
    test. It was reached through `prompt-injection.test.ts`, which calls `renderPrompt` and never runs
    the stage, and through `backlog.eval.ts`, which needs a model key, so CI never ran it.
  - **Why it mattered:** `persist` filters the model's criteria by story code, so a criterion addressed
    to a story that was never in the input is dropped without a word. `qaRules[0]` is the only thing
    turning that silent loss into a failed run, and nothing was holding it in place.
  - **Done:** six cases in `tests/integration/ai/qa-stage.test.ts` driving the real `qaStage()` with a
    stubbed `LLMClient` — a control (criteria saved as DRAFT, `origin = 'ai'`, linked to the run), the
    unknown-story attack, a story left with one criterion, criteria that are all happy-path, the
    CONFLICT when no draft needs criteria, and `storyIds` narrowing the run.
  - **Red-checked, both rules:** remove `qaRules[0]` and the run *succeeds* with the criterion silently
    dropped — exactly the failure the rule exists to prevent — and only that test fails; remove the
    `missingCriteria` rule and only the two shape tests fail.
  - **Then the seventh case, the one left open at first:** an approved story cannot be handed back to the
    stage even by explicit id — `selectStories` filters to drafts before it reads `storyIds`, so the request
    is refused with CONFLICT (CLAUDE.md §7.6). Setting it up needed the whole chain, since Gate 3 will not
    take a story without criteria and tasks. **Red-checked:** drop the draft filter and the stage accepts it
    with no refusal, and `replaceChildren` would overwrite a frozen story's criteria.
  - **Left:** the stage's prompt rendering stays covered only by the prompt-injection suite.

- [x] **PF-119 — Cover the release-notes document and its wrappers** · Module 6 (intelligence) ·
  branch `m1-csv-pinned` · Depends on: PF-113
  - PF-113 left three things untested: the markdown renderer, which is the part a person actually reads
    and where both of the builder's known defects were found, and the two service wrappers.
  - **Done, renderer (7 cases, in the same unit file so they render the real builder's output rather than
    a hand-built shape):** the dated sections newest first, the day alone and never a timestamp, a change
    rendered as the versions it moved between, the "Nothing was agreed in this span" line, the
    before-first-approval message, and the open span's heading naming the **newest** approved version —
    it reads `find` over a list that was just reversed, so an un-reversed list would misdate the section.
  - **Done, wrappers (3 cases):** the v1 span assembled from the four repository reads rather than a
    fixture, the filename slug (including punctuation), and **the export's audit entry (SEC-06)** with its
    `spans`/`undated` details. Red-checked: drop `recordExport` and only that test fails.
  - **One defect found and fixed:** the undated-records line read "_1 record carry no decision date_" in
    every exported document. Now "record carries" / "records carry" by the count. One line, and the test
    that found it failed on the old text first.
  - **Left:** the `|| "project"` slug fallback is unreached — a project whose name has no alphanumeric
    character at all would be needed, and `createProject` validation makes that awkward to set up.

- [x] **PF-120 — The AI-vs-human metric counted a refined requirement as human-written** · Module 6
  (intelligence) · branch `m1-csv-pinned` · Depends on: —
  - Found by sweeping for source files no test names: `src/modules/impact/origin.ts`, 171 lines behind an
    API route and a dashboard page, answering the PRD's "AI artifact approval rate >= 80%", with no test of
    any kind. The sweep's other hit, `traceability/matrix.ts`, is covered end-to-end and is left for later.
  - **The defect:** `getOriginMetrics` passed `listByProject` (current versions only) to a function built to
    fold versions by code. A change request writes its new requirement version with `origin: "human"`
    (`impact/decide.ts`), so an AI requirement a person later refined counted as human-written and left the
    AI denominator — the exact failure the file's comments forbid. Proven before the fix: `aiProposed` fell
    from 9 to 8 across one approved change request.
  - **Done:** `listVersions`, plus `edited` recognising both ways a person changes the AI's work — an
    in-place `ai_edited` draft and a later `human` version. ADR-052. 10 unit cases over `tally` and
    `originMetrics` (the four counting rules, the pending/decided division, the PRD folded into one
    artifact) and 2 integration cases driving a real change request through the services.
  - **Red-checked:** the integration test fails on the old read (9 → 8); the in-place-edit unit test fails on
    a first attempt at `edited` that looked only at later versions, which is how that regression was caught
    before it was committed.
  - **Also:** `toBeCloseTo` added to `scripts/lib/vitest-shim.mjs`, which had no shim for it, so the local
    runner silently could not check that assertion. Red-checked against a wrong expected value.
  - **Left:** `tally`'s rejection branch reads the last version's status, so an artifact rejected at v2 and
    re-drafted at v3 counts as pending — correct, but untested against a real re-draft flow.

- [x] **PF-121 — Cover the traceability matrix's middle ground** · Module 6 (intelligence) ·
  branch `m1-csv-pinned` · Depends on: —
  - The sweep's second hit. Unlike PF-120 this one turned out to be **well covered under another name**:
    the API suite drives the full chain (80 → 100), a rejected story, stale stories and the CSV export, and
    `scale.test.ts` pins its shape at 200 stories. No new suite was warranted — only the branches none of
    them reach.
  - **Done, three cases:** a requirement whose only story loses its criteria reads `incomplete` rather than
    `in_review` (score 3/5, `coverage.testable` down one, a `no_criteria` warning naming the story); a story
    pointing at a requirement that was never approved is an `orphan_story` **blocker**; and the matrix's
    choice to judge each step per requirement rather than per story.
  - **That third one is a reading, not a bug, and is pinned as such:** a step is met if ANY live story
    carrying the requirement meets it, so a requirement can read testable *and* estimated while no single
    story is both. The test asserts the compensating half too — each unfinished story is still named in the
    gap list — because that is what a reader relies on. Worth knowing before anyone "tidies" `some` to
    `every`.
  - **Red-checked, each failing only its own test:** `&&` → `||` in the status ladder, `unknownCodes` forced
    empty, and `some` → `every` on the criteria step.

- [x] **PF-122 — `findGaps` only knows DRAFT, but the status enum has five values** · Module 6
  (intelligence) · branch `m1-csv-pinned` · Depends on: —
  - `ARTIFACT_STATUS` is `DRAFT | REVIEW | APPROVED | REJECTED | NEEDS_REVIEW`. In `matrix.ts`, `live` and
    the orphan and stale gaps correctly use "not REJECTED", but the missing-criteria, missing-tasks and
    "not approved yet" gaps all test `status === "DRAFT"`. A story in `REVIEW` or `NEEDS_REVIEW` would
    therefore produce **no gap at all** — the matrix would report nothing left to do while an unreviewed,
    unfinished story sat in the backlog.
  - Nothing in `src/` or `app/` writes either status today (grepped), so this is not a live defect and was
    not "fixed" on a guess. It becomes one the day a review state is introduced — PF-053's "needs review"
    is tracked separately, in `reviews`, which is why it has not bitten.
  - **Done:** one named predicate, `unfinished` — not APPROVED and not REJECTED — behind all three gaps,
    rather than the same status literal written out three times. Taken over the enum rather than trimmed from
    it, because `REVIEW` and `NEEDS_REVIEW` are a review state the product may yet want, and the matrix should
    not be what has to change when it arrives.
  - Behaviour today is **identical**, which is the point: nothing writes those statuses, so the whole existing
    traceability suite passes unchanged (incomplete 3/3 → 4/4, api/traceability 5/5). The new case parks a
    story in `REVIEW` with no criteria and asserts it is still named — `no_criteria` and `not_approved` — and
    still carries its requirement, since it is not rejected.
  - **Red-checked:** put the predicate back to `status === "DRAFT"` and only that case fails.

- [x] **PF-123 — Production could serve demo output with nothing to say so** · M0 Platform ·
  branch `m1-csv-pinned` · Depends on: —
  - Found by auditing `docs/DEPLOY.md` against the code before PF-064 runs it, the way PF-117 audited the
    manual. Six variables in `.env.example` were absent from the guide; five were correctly absent, and
    `AI_PROVIDER` was the one that mattered.
  - **The risk:** ADR-011 makes the presence of `OPENAI_API_KEY` the switch between the model and the demo
    engine, so a key that is missing, misspelled or set in the wrong Vercel environment reads as "no key" and
    the demo engine answers. It invents requirements carrying evidence labels and source quotes — the exact
    shape of real analysis of the customer's brief — and neither the page nor the response says which engine
    produced it. `DEPLOY.md` listed `OPENAI_API_KEY` under "optional".
  - **Done:** `getLLMClient` refuses in production unless a key is set or `AI_PROVIDER=demo` asks for the demo
    engine. 500 with "The AI service isn't configured"; the variable to set goes to the log, not the user.
    Nothing changes outside production. ADR-053, and `DEPLOY.md` now states the requirement, plus the
    rate-limit variables and `DATABASE_CA_CERT_FILE` that it had never mentioned.
  - **Red-checked:** remove the guard and the first of five cases fails — production with no key hands back a
    demo client. The other four pin that `AI_PROVIDER=demo` still works, that a key still wins, that
    `AI_PROVIDER=demo` beats a key, and that development is untouched.
  - **Then the half the guard alone does not cover, the two people who meet it:** 2 API cases. The user gets
    the error envelope the page already renders verbatim (`useAction` → `action.error`), worded as something
    they can act on — tell someone — with the variable to set kept out of it and in the log. No `agent_run`
    is written, so nothing in the run log pretends the model was asked. The operator fixes the variable and
    presses the same button, which sends the same `Idempotency-Key`: the retry does the work, under the id
    the key reserved, leaving one key and one run rather than a second piece of work beside it.
  - **That recovery was already correct, and not by luck:** `withReservedIdempotency`'s "reserved but never
    created" branch was written for a crash between reserving and inserting, and a missing env var lands in
    exactly the same place (PF-104). Now pinned — point that branch at a fresh id and the test fails.
  - **The second red-check is the clearest statement of the risk:** with the guard removed the first request
    returns **200**, the demo engine having quietly done the user's work, and the retry replays it.
  - **Not done, deliberately:** no startup check. It would take the whole app down for a fault that only
    affects generation, while reading existing work stays useful. ADR-053 records that.

- [x] **PF-124 — Cross-check policies against grants, and revoke two that were dead** · M0 Platform ·
  branch `m1-csv-pinned` · Depends on: —
  - The audit question: what class of defect does the existing security coverage not see? `rls-grants` pins
    table-level grants as a snapshot and `rls-writes` pins row behaviour in 58 cases, but nothing checked that
    the two **agree** — and that gap already cost a bug. 0017's UPDATE policy on
    `idempotency_records.completed_at` met an UPDATE that 0005 had revoked, which Postgres reports at runtime
    on the one request that needs it. The snapshot could not see it because the fix is a *column* grant.
  - **Done:** `tests/integration/db/rls-policy-grants.test.ts` reads `pg_policies`,
    `role_table_grants` and `column_privileges` and asserts both directions — no grant without a policy to
    use it, and no single-command policy without the matching grant. `FOR ALL` policies are exempt from the
    second, since narrower grants beside one are how this schema says "read but never delete". A third case
    asserts the catalogue was actually found, so the suite cannot pass on two empty queries.
  - **Found two dead grants, both unused by any code:** UPDATE on `source_documents` (written once, removed
    whole — the repository has no update at all) and DELETE on `discoveries` (inserted and updated in place;
    the deletes in that repository target `requirements` and `clarifying_questions`). Both were already inert
    under RLS, and both would have become live the day a permissive policy arrived. **Migration 0018**
    revokes them; ADR-054; `rls-grants`'s snapshot narrowed to match; `pnpm db:state` probes both.
  - **Red-checked against the real bug:** delete 0017's `GRANT UPDATE ("completed_at")` and direction B fails
    with `idempotency_records: UPDATE policy, no grant`. Every PGlite suite re-run green afterwards:
    rls-grants 4/4, rls-writes 58/58, rls 8/8, rls-members 5/5, provenance 6/6, repositories 7/7.
  - **Needs the owner:** `pnpm db:migrate` for 0018, then `pnpm db:state` should show both probes at 0.

- [x] **PF-125 — Duplicate story detection** · Module 6 (intelligence) · branch `m1-csv-pinned` ·
      Depends on: — *(Release: Later — the last component on the Modules sheet with no code behind it)*
  - The Modules sheet has carried "Duplicate detection · Story similarity with pgvector embeddings · Later"
    since the plan was written, and it is the only row there that has never had a task. Filed now so it is
    tracked rather than remembered: nothing in `src/` mentions embeddings, pgvector or similarity.
  - **Why it is not built yet, plainly:** it needs `create extension vector` in a migration the owner runs, an
    embeddings call per story (so a model key and a budget line of its own — the run budget in ADR-035 counts
    tokens, and embeddings are cheap but not free), and a similarity threshold that can only be chosen by
    looking at real backlogs. None of those can be settled in Claude's VM, which has no network.
  - **Shape, when it is picked up:** embed a story's title plus its as-a/I-want/so-that at approval time, not
    at generation (approved stories are the ones worth comparing, and the row is frozen, so the vector never
    goes stale); store it beside the story, not in a new table; compare a new draft against approved stories in
    the same project only; surface a match as a `warning` gap in the traceability matrix, the same shape as
    `orphan_story`, rather than as a blocker, because two stories sharing a requirement is normal and the call
    is the PM's.
  - **Done when:** two near-identical approved stories in one project produce one warning naming both codes;
    an unrelated story produces none; the threshold is in env with its default recorded in an ADR; and the
    embedding call is behind `src/ai/llm-client.ts` like every other model call (CLAUDE.md §7.1).
  - *2026-12-13:* **built, and smaller than the plan.** ADR-055 records the four decisions: no pgvector (a
    project compares tens of vectors, and ordinary rows keep the code identical on the memory driver, so the
    demo and every suite run the real path); embedded at **approval**, so reading the matrix never calls a
    model and a frozen row's vector never goes stale; `LLMClient.embed` **optional** and the write **best
    effort**, because approval is the human action the product exists for and must not wait on a model; and
    the threshold measured rather than guessed.
  - **The measurement is the part worth keeping:** on the demo backlog the closest pair of genuinely
    *different* stories scores **0.906**, so the 0.9 default I first wrote would have cried duplicate over
    honest work. It is 0.95, `STORY_DUPLICATE_THRESHOLD` overrides it, and a calibration case prints the
    number so it can be re-measured against a real embedding model.
  - **Found while testing my own code:** one gap per pair meant a backlog generated twice produced pairs by
    the thousand — 200 such stories is 19,900 — burying the blockers above them. Capped at five plus a count.
  - 17 new cases: 10 unit over the arithmetic (including vectors of different lengths, which is what a
    provider switch leaves behind, and a story with no embedding being *skipped* rather than scored 0) and 7
    integration end-to-end (embedding written only at approval, the clean backlog staying silent, the
    duplicate reported as a `warning` last in the list, the cap, approval surviving a **broken** embedder,
    and a provider with no `embed` method at all).
  - **Red-checked:** stop writing the embedding at approval and three cases fail; drop the matrix mapping and
    only the matrix case fails. Regression sweep green: api/traceability 5/5, incomplete 4/4, cross-workspace
    6/6, scale 2/2, invariants 8/8, api/backlog 4/4, api/sprints 9/9, origin-metrics 2/2, release-notes 3/3,
    jira-csv-attacks 8/8, and the RLS suites after 0019 (policy-grants 3/3, grants 4/4, writes 58/58).
  - **Needs the owner:** `pnpm db:migrate` for **0019**, which adds `stories.embedding jsonb`. No grant is
    needed — UPDATE on `stories` is table-level (ADR-023) — and PF-124's cross-check confirms it.
  - **Left:** no UI beyond the matrix warning, and nothing re-embeds a story approved before 0019, so a
    duplicate is only found among stories approved from here on.

- [x] **PF-126 — `pnpm format:check` fails on a clean checkout** · M0 Platform · branch `m0-format`
      (stacked on `m1-csv-pinned`) · Depends on: —
  - Six files have drifted out of Prettier's style on `main`: `demo-deploy/index.html`,
    `src/lib/data-backend.ts`, `tests/ai-evals/report.ts`, `tests/helpers/documents.ts`,
    `tests/integration/exports/jira-csv-attacks.test.ts`, `tests/unit/db/ssl.test.ts`. None is a formatting
    *error* — the code is fine — but `pnpm format:check` reports all six, so the script is useless as a gate
    and nobody can run `pnpm format` without an unrelated diff.
  - It drifted because nothing enforces it: `ci.yml` runs `lint`, `typecheck`, `test` and the client scan, and
    never Prettier. That is also how it went unnoticed.
  - **Found by walking into it:** `pnpm format` would have reformatted all 17 Drizzle snapshots too, because
    `.prettierignore` did not cover `src/db/migrations/meta/`. That part is fixed here — Drizzle owns those
    files and they are now ignored, like `*.md` already was.
  - **Done when:** `pnpm format` has been run once on those six files, `pnpm format:check` is clean, and CI
    runs it beside `lint` so the next drift fails a PR rather than accumulating. One command and a CI line;
    kept out of this branch because six unrelated files do not belong in a PR about the database.
  - *2026-12-17:* **done, on its own branch stacked on `m1-csv-pinned`** — five files reformatted (4 to 8 lines
    each), `pnpm format:check` clean, and `pnpm format:check` added to `ci.yml` beside `pnpm lint`.
  - **The sixth file is ignored, not formatted:** `demo-deploy/index.html` is **unstable** under Prettier —
    every `--write` changes it again, and the first one was a 3,176-line diff. It is a hand-written static
    page, so it joins `*.md` and Drizzle's `meta/` in `.prettierignore` rather than being fought. Checked by
    writing it twice and comparing, not assumed.

- [x] **PF-127 — A migration's timestamp is immutable once applied** · M0 Platform · branch
  `m1-csv-pinned` · Depends on: —
  - **What happened:** the owner ran `pnpm db:migrate` after PF-124, so 0018 was applied with journal
    timestamp `1797140989869`. The next turn restored Drizzle's files from the merge base to undo a Prettier
    reformat, which rebuilt `_journal.json` and re-appended 0018 with a **new** timestamp. The next
    `db:migrate` refused: "records 1 migration(s) this journal does not contain".
  - **The guard worked** — that refusal is ADR-050's own check, and it stopped before touching anything — but
    it fired on a production database, which is the wrong place to learn this.
  - **Done:** 0018's entry is back to `1797140989869`, so 0019 alone is pending. And
    `tests/unit/db/journal-timestamps.test.ts` pins every entry's `when` by tag, with ADR-050's deliberate
    0014/0015 inversion encoded as the one exception. Adding a migration adds a line; changing an existing
    line is the mistake.
  - **Red-checked against the real thing:** set 0018's `when` back to the wrong value and the test fails
    naming both numbers.
  - **Second time in this class** (PR #23's renumbering was the first, ADR-050). The rule is now written
    down: restoring a generated file is not an exemption, because the journal carries history, not schema.

- [x] **PF-128 — A deployment that cannot say why it is broken** · M0 Platform · branch
  `m1-csv-pinned` · Depends on: —
  - **The outage:** the first production deploy answered **500 on every signed-in page** —
    `/dashboard`, `/dashboard/projects/new`, `/api/projects` — while `/` rendered. The body was the masked
    envelope, which `toErrorBody` only produces for a **non-`AppError`** throw, so the cause was never ours to
    read: it went to the platform log and nowhere else.
  - **Diagnosed by reading the path, not the logs** (which needed an account Claude could not reach):
    `currentContext` meters first, and `checkRateLimit` **fails open** by design, so the counter was not it. The
    next step is `dataBackend()`, which **throws a plain `Error`** when `DATA_DRIVER=postgres` meets an
    `authDriver` of `demo` (ADR-021). `authDriver` returns `demo` whenever `AUTH_DRIVER` is unset **and** either
    `NEXT_PUBLIC_SUPABASE_*` value is missing — and those are inlined **at build time**, which `DEPLOY.md`
    already warned about. The giveaway: a browser pane that never signed in appeared to have a session, which
    only demo auth does.
  - **Done:** `GET /api/health`, unauthenticated because it must answer when authentication is what is broken.
    It reports the two driver names, whether the database answers, how many migrations it records, and a
    SQLSTATE on failure — no secrets, no table names, no error strings. 503 when unhealthy. `DEPLOY.md`'s smoke
    test now starts there, with a table mapping each answer to its fix.
  - **4 cases, and the one that matters reproduces the outage exactly** — `DATA_DRIVER=postgres` with
    `AUTH_DRIVER=demo` gives 503 and `problem: "drivers_disagree"` — plus an invalid `AUTH_DRIVER`, the store
    driver, and an assertion that no secret or connection string appears in the body.
  - **The fix to the deployment itself is the owner's:** the Vercel project has **no environment variables at
    all** (read from its settings on 17 December), so every variable in "Production variables" has to be added
    and the site deployed again.
  - *2026-12-17:* **the first diagnosis was right about the symptom and wrong about the mechanism, and the
    health route was wrong with it.** With *no* variables, `DATA_DRIVER` is unset, so `dataBackend()` never
    reaches its throw — it returns `store`, and `defaultStore()` picks the **file** driver outside tests
    (`src/db/store.ts:21`). A serverless filesystem is read-only outside `/tmp`, so the first write in
    `ensureWorkspace` throws EROFS and every data-touching request answers the masked 500, while `/` renders.
    The phantom session is the same root cause: no Supabase variables means `authDriver` reads `demo`.
  - **So the route would have called the broken deployment healthy** — `dataDriver: "store"` was a 200. In
    production the fallback store *is* the fault, and it now answers 503 with
    `problem: "store_driver_in_production"`. The case is pinned by a test that sets no variables at all under
    `NODE_ENV=production`, which is the deployment as it stands.

- [x] **PF-129 — Two Vercel projects, and a diagnosis read off the wrong one** · M0 Platform · branch
  `m0-deploy-git-step` · Depends on: —
  - **The mistake, first.** Chasing the production 500 I opened
    `vercel.com/glorybaranwals-projects/productforge/settings/git`, read "This Project is not connected to a Git
    repository" and "No Environment Variables Added", and concluded the site had never been wired up. The live
    site is **`productforge-l5ep`**. The project I audited is a **stale duplicate**, one path segment away with
    an identical settings page. The owner caught it with a screenshot.
  - **What is actually true of `productforge-l5ep`:** connected to `Glorybaranwal/productforge` since
    20 November, and it builds every push — deployments exist for `202fc44`, `4eb4eb7`, `b290b88`, `bae7630`
    and `1a1b707`. Git was never the problem.
  - **What survives from PF-128, unchanged:** the live project has **no environment variables either**, so every
    build runs with `authDriver` reading `demo` and the data layer on the **file** store, which cannot write on
    a serverless filesystem — 500 on every signed-in page while `/` renders.
  - **`/api/health` 404s for a different reason than I gave:** PR #39 merged `894e5cb`, an older snapshot, so
    PF-125, PF-127 and PF-128 are pushed but not on `main`. The route is missing from the live build because it
    is missing from `main`.
  - **Done:** `DEPLOY.md` gains a step 0 naming both projects and which one is the site, and the smoke test's
    404 row now says to check which commit is live rather than blaming the Git connection.
  - **The lesson, corrected:** check that you are reading the project that serves the domain before reasoning
    about anything else. Two rounds of careful reasoning went into a page belonging to something else.