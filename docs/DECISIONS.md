# Architecture Decision Records

Format: **ADR-NNN — Title** · Status (ACCEPTED / OPEN / SUPERSEDED) · Date · Decision · Why · Consequences.
Add new entries at the bottom. Never delete; mark superseded ones instead.

---

### ADR-001 — Modular monolith on Next.js
**Status:** ACCEPTED · 2026-11-18
**Decision:** One Next.js app with domain modules (`src/modules/*`) and service/repository layers. No microservices.
**Why:** Faster to build, debug and demo; a solo developer can hold it in their head.
**Consequences:** The AI worker can be extracted later (Phase 2) if long jobs exceed serverless limits.

### ADR-002 — Fixed pipeline of AI stages, not autonomous agents
**Status:** ACCEPTED · 2026-11-18
**Decision:** One orchestrator runs specialist stages in a fixed order: Discovery → PRD → Stories → QA → Tasks → Sprint.
Each stage is a function with its own prompt, input schema and output schema.
**Why:** Deterministic, testable, easy to evaluate. Human gates sit between stages.
**Consequences:** Stages can be promoted to independent agents with tools later without changing the data model.

### ADR-003 — Zod as the single source of truth for types
**Status:** ACCEPTED · 2026-11-18
**Decision:** Domain types are Zod schemas. The same schemas generate the JSON Schema sent as the model's structured
output format, validate API input, and type the repositories.
**Why:** One definition; AI output, API and DB cannot drift apart.

### ADR-004 — LLM provider behind an interface
**Status:** ACCEPTED · 2026-11-18
**Decision:** All model calls go through `LLMClient` (`src/ai/llm-client.ts`). v1 implementation: OpenAI Responses API
with Structured Outputs.
**Why:** Swap or compare models in evals without touching stages.

### ADR-005 — ORM: Drizzle
**Status:** ACCEPTED · 2026-11-18 · decided by Claude acting as PM, at the user's request (2026-11-18)
**Options considered:** Drizzle · Prisma 7 (stable) · Prisma 8 / "Prisma Next" (Early Access).
**Decision:** Drizzle ORM with the `postgres` (postgres-js) driver. Schema in `src/db/schema/`; `drizzle-kit` generates
plain SQL migrations into `src/db/migrations/`; RLS policies are declared next to their tables with `pgPolicy` and the
`drizzle-orm/supabase` helpers.
**Why (PM view):**
- Tenant isolation is the product's trust promise, and PF-012 is the riskiest Week 1 task. Drizzle has stable,
  documented RLS support: policies live in the schema, are emitted into reviewable SQL migrations, and there is a known
  Supabase pattern for running queries as the signed-in user. Stable Prisma needs hand-written policy SQL plus a client
  extension; the Prisma line with schema-level RLS and a Supabase extension is Early Access — too risky for a 6-week MVP.
- Append-only versioning (ADR-006) leans on SQL features — `max(version) + 1` inserts, partial unique indexes, JSONB —
  which Drizzle expresses directly.
- No client-generation step and a small runtime: simpler CI and Vercel builds for a solo developer.
**Trade-offs accepted:** smaller ecosystem than Prisma; Drizzle's API still moves between releases; no Prisma Studio
(use Supabase Studio or `drizzle-kit studio`).
**Consequences:**
- Only repositories and `src/db/` import `drizzle-orm`, so a later switch stays contained.
- `src/db/client.ts` exposes `withUser(session, fn)` — runs `fn(tx)` in a transaction that sets role `authenticated`
  and `request.jwt.claims`, so RLS applies — and `adminDb`, which bypasses RLS and is allowed only in migrations, seed
  and system jobs, never in route handlers. Request handling always goes through `withUser`.
- Runtime connects through Supabase's transaction pooler with `prepare: false`; migrations use the direct or session
  connection (env var added in PF-010, with `.env.example` updated).
- Zod stays the source of truth for domain types (ADR-003): repositories map rows to Zod-inferred types; domain schemas
  are not generated from tables.
- Pin exact `drizzle-orm` / `drizzle-kit` versions when they are added in PF-011; upgrade as a deliberate task.
- Revisit only if Prisma's schema-level RLS reaches general availability and Drizzle becomes a bottleneck.

### ADR-006 — Append-only versioning for approved artifacts
**Status:** ACCEPTED · 2026-11-18
**Decision:** Requirements, PRDs and stories have a `version` column. Editing an approved row inserts version n+1.
Trace links reference a specific version. "Needs review" is derived when a linked requirement has a newer approved version.
**Why:** Enables audit, version compare and change-impact analysis.

### ADR-007 — REST + SSE
**Status:** ACCEPTED · 2026-11-18
**Decision:** Resource-oriented REST endpoints; generation progress streamed with Server-Sent Events.
GraphQL only if aggregated dashboard queries become painful.

### ADR-008 — Supabase for DB, auth and storage
**Status:** ACCEPTED · 2026-11-18
**Decision:** Supabase Postgres with RLS for tenant isolation, Supabase Auth, Supabase Storage for uploads.
**Why:** One managed platform; RLS gives database-level multi-tenancy.

### ADR-009 — Tooling baseline
**Status:** ACCEPTED · 2026-11-18
**Decision:**
- Path alias `@/*` → repo root, so imports read `@/components/ui/button`, `@/src/lib/utils`, `@/src/modules/...`.
  `components.json` points shadcn at the same aliases.
- TypeScript pinned to `^5.9` (not 6.x) and ESLint to `^9` (not 10) for compatibility with `eslint-config-next` and
  typescript-eslint. Revisit when those support the newer majors.
- Vitest runs in Node by default; component tests start with `// @vitest-environment jsdom`. `globals: true` only so
  Testing Library auto-cleans up; tests still import from `vitest` explicitly.
- Prettier formats code only; `*.md` is ignored so hand-written docs keep their table layout. Prettier is not part of
  `pnpm lint` (`eslint-config-prettier` just disables conflicting rules); use `pnpm format:check`.
- No web fonts yet (system font stack), so `pnpm dev`/`build` don't need Google Fonts access.
**Why:** Predictable imports across `app/`, `components/` and `src/`; fast server-side tests; fewer moving parts.
**Consequences:** Upgrading TypeScript/ESLint majors is a deliberate task, not a drive-by.

### ADR-010 — Eval scoring and CI gating
**Status:** ACCEPTED · 2026-11-18 · decided by Claude acting as PM, at the user's request (2026-11-18)
**Context:** The fixture README left "substring or LLM judge" open until PF-028.
**Decision:**
- **Two-tier matching.** Tier 1 (deterministic): an expected phrase matches an output item when all its content words
  (lower-cased, punctuation and stop-words removed, simple plural folding) appear in that item. Tier 2 (LLM judge): only
  for expected phrases Tier 1 missed, only in full `pnpm eval` runs; versioned prompt `tests/ai-evals/judge.v1.md`,
  temperature 0, JSON verdict `{ match, outputItemId, reason }`. Reports show which tier matched each item.
- **`mustNotInvent` is a hard check:** a listed item appearing with evidence `EXPLICIT` fails that fixture.
- **CI (`pnpm eval:quick`, 5 fixtures, Tier 1 only)** runs on PRs that touch `src/ai/**` or `tests/ai-evals/**`.
  Blocking: schema-valid ≥ 95 % and ≥ 1 clarifying question per fixture (objective, from PF-024). Recall and coverage are
  reported in the PR but non-blocking until the first full baseline report (PF-028); after that they block at
  baseline − 5 points, ratcheting toward the PRD targets.
- **Cost guard:** each eval run has a token cap (env var added in PF-028) and fails fast when it is exceeded.
**Why:** Deterministic CI keeps PRs fast, cheap and non-flaky; the judge catches paraphrases that keyword matching
misses ("notify when a transaction fails" vs "notify on failed transactions"). Gating on a measured baseline catches
regressions without blocking on targets we haven't yet shown are reachable.
**Consequences:** PF-028 builds both tiers, the report and the path-filtered CI job; judge prompt changes bump its
version like stage prompts.
**Follow-up (2026-11-22, PF-029):** the judge sends `temperature: 0` except to models that reject it (ids starting
`gpt-5` and the o-series, which accept only the default; `supportsTemperature` in `src/ai/openai-client.ts`). One judge
call per fixture and list (requirements, question topics, conflicts, vague terms) carries all of that list's Tier 1
misses; an invalid verdict counts as no match (an over-long reason is cut to 200 characters, and each verdict is
validated alone), so the judge can only lower recall, never crash a run. On gpt-5 and o-series models (the default
model gpt-5-mini included) the judge therefore runs at the model's default temperature, so verdicts may vary between
runs; the report states the temperature actually used.
**Follow-up (2026-11-22, PF-082 — the cost guard above, decided by the user: "build the cap"):** `EVAL_TOKEN_CAP`
(default 1,000,000 tokens in + out) covers a whole `pnpm eval` run: a global setup creates one usage log that every
eval file appends to, so the cap holds across Vitest's parallel workers. A call is refused once the run has reached the
cap; calls already in flight finish, so a run can pass it by at most one call per worker. The discovery eval then
writes a report of the fixtures that ran, marked "Stopped early", and fails with how to raise the cap. Every report
states the tokens used against the cap. The demo engine is never capped (it costs nothing), so `eval:quick` in CI is
unaffected. The default is an estimate; tune it from the token line of the first real reports.

### ADR-011 — Demo mode first, real services behind the same interfaces
**Status:** ACCEPTED · 2026-11-18 · decided by Claude acting as PM, at the user's request
**Context:** The user asked for each module to be fully working and launchable one by one. Supabase, OpenAI and auth
need accounts and keys that aren't set up yet, and blocking every module on them would stall delivery.
**Decision:**
- Every module ships working in **demo mode** with zero setup: a single local user (`DEMO_USER`) with an auto-created
  workspace; data in one JSON document (`src/db/store.ts`) with drivers for a file (`pnpm dev`), memory (tests) and
  browser localStorage (hosted preview). AI stages (from Module 2) run on a deterministic demo engine behind
  `LLMClient`; the OpenAI implementation switches on when `OPENAI_API_KEY` is set.
- Layering is unchanged (CLAUDE.md §6): route handlers → services → repositories. Only repositories touch the store, and
  every query is scoped by `workspaceId`, mirroring RLS. Swapping in Drizzle/Supabase (ADR-005, PF-010–PF-013) replaces
  repositories and `getSession()` only.
- **Module order:** 1 Projects & workspace → 2 Discovery & clarification → 3 PRD → 4 Stories, criteria & tasks →
  5 Traceability → 6 Jira export → 7 Sprint planning → 8 Change impact. Then real infrastructure and deploy.
- Each module is verified end to end in a real browser and published as a clickable preview: https://claude.ai/artifact/UAKA9Kf7A8vRiXNyGbhkWo
**Why:** Working software at every step, a usable demo for stakeholders now, and no rework later because the
interfaces are the production ones.
**Consequences:** Demo-mode writes are not multi-statement transactions (audit entries are a second write); the
Drizzle repositories wrap service operations in one transaction. Demo mode is for local use and previews only — never
deploy it with real customer data.

### ADR-012 — Discovery flow rules (Module 2)
**Status:** ACCEPTED · 2026-11-19 · decided by Claude acting as PM, at the user's request
**Decision:**
- Inputs are text sources: pasted notes or .txt/.md/.csv files, up to 50,000 characters each. PDF/DOCX extraction
  waits for PF-023 because it needs new dependencies.
- Re-running discovery replaces only untouched AI drafts. Edited, hand-added, rejected and approved requirements, and
  every resolved question, are kept; new items that duplicate them are skipped.
- Answered questions become EXPLICIT requirements that quote the answer (source `answers`); assumptions become
  ASSUMPTION requirements; skipped questions add nothing.
- Gate 1 is blocked while any question is open. Confirming approves every draft and locks discovery: no re-runs and no
  in-place edits (versioned changes arrive with change management, PF-053).
- A failed AI run is a result, not an HTTP error: `POST /api/projects/:id/discovery` returns 200 with
  `status: "failed"` and the message.
- API paths are project-scoped (`/api/projects/:id/discovery`, `/discovery/confirm`, `/sources`, `/requirements`)
  instead of `/api/requirements/analyze|clarify|confirm`; ARCHITECTURE.md updated.
- Live progress (SSE, PF-027) waits until real model latency matters; each run's step log is stored and shown.
- The demo engine is rule-based and deterministic. It is the eval baseline, not a quality claim; with OpenAI the same
  eval measures the model.
**Why:** User work survives re-runs, Gate 1 means something, and no new dependencies are needed yet.

### ADR-013 — PRD generation, editing and Gate 2 (Module 3)
**Status:** ACCEPTED · 2026-11-19 · decided by Claude acting as PM, at the user's request
**Decision:**
- The PRD is built only from requirements approved at Gate 1. The stage refuses to run before Gate 1 (409).
- Every functional and non-functional item links to ≥ 1 approved requirement code (`FR-01`, `NFR-01`); assumptions
  and open questions may link codes too. Items inherit their evidence label from the linked requirements instead of
  carrying their own, and the editor colours each link chip by that label.
- Rejected requirements go to out of scope, ASSUMPTION requirements to assumptions, and OPEN_QUESTION requirements
  plus questions skipped during clarification to open questions.
- Gate 2 is blocked while any link points to a code that doesn't exist or any approved requirement is not covered.
  Only the latest version can be approved.
- Approved versions are frozen (ADR-006): edits return 409. "Edit as version n+1" copies the approved content into a
  new draft with `basedOnVersion`; there is at most one open draft.
- Regenerating replaces the open draft (with a confirmation if it has been edited); after approval, generating
  creates the next version.
- Editing is per section with autosave; the first edit sets `origin: ai_edited`, and every save is audit-logged with
  section and version.
- The UI exports with "Copy as Markdown"; `GET /api/prds/:id/markdown` serves the same text as a file. Jira and
  other exports stay in PF-050.
- The problem statement and success metrics are drafted from the requirements and flagged as an assumption for
  stakeholders to confirm, because briefs rarely state metrics.
**Why:** Gate 2 then guarantees the PRD claims nothing the requirements don't support and leaves no approved
requirement behind, which is the product's traceability promise. Frozen versions keep an audit trail.
**Consequences:** Changing an approved requirement needs change management (PF-053) before the PRD can follow.
Regenerating discards edits to the open draft, hence the confirmation step.

### ADR-014 — Backlog generation and Gate 3 (Module 4)
**Status:** ACCEPTED · 2026-11-19 · decided by Claude acting as PM, at the user's request
**Decision:**
- One story per capability requirement. Rules, limits, assumptions and answers that name no user ("returns are
  only allowed within 30 days") attach to the story they constrain and become acceptance criteria — rules as
  negative criteria. Each non-functional requirement gets its own story (in "Quality & compliance", or "Accounts &
  access" for access rules) with the requirement itself as the positive check.
- Requirements still marked `OPEN_QUESTION` get no story: they show as "waiting on an answer" and don't count
  against coverage.
- "Generate" only fills gaps and never replaces or deletes anything: stories for uncovered requirements, then
  criteria and tasks for draft stories without them. The pipeline is story → QA → task and stops at the first
  failed run.
- "Regenerate with note" rewrites one draft or rejected story with its criteria and tasks (with a warning when it
  has been edited). A rejection reason guides the next draft.
- A story can be approved when it links ≥ 1 approved requirement, has ≥ 2 criteria including a negative or edge
  case, has ≥ 1 task, every task is estimated, and it depends on no rejected story. Vague criteria, tasks over
  16 h, unapproved dependencies, assumption-based stories and missing or 13-point estimates are warnings only.
- Gate 3 is derived, not a separate button: it passes when every live story is approved, every requirement
  (except open questions) has an approved story, and there are no dependency cycles or duplicate codes.
  "Approve all ready" approves every draft without blockers.
- Approved stories are frozen with their criteria and tasks (ADR-006); "Edit as version n+1" copies all three.
  The current story is the highest version of its code.
- In demo mode links are stored as codes (`FR-01`, `US-001`); the Drizzle `story_requirements` (with
  requirement version) and `story_dependencies` tables come with PF-011.
- Priority is MoSCoW (Must / Should / Could; "won't" means rejected); story points are Fibonacci; tasks are
  estimated in hours.
- Only approved stories are exported (Markdown now, Jira in PF-050).
- Generating, approving, rejecting, restoring, regenerating, adding and versioning need Owner, Admin or PM;
  editing drafts is open to every member (role tests in PF-061).
**Why:** Rules belong in acceptance criteria, not in stories of their own, and a backlog people have worked on
must never be overwritten by a re-run. Per-story approval matches how teams refine a backlog; the derived gate
keeps the traceability promise.
**Consequences:** A requirement covered only by a rejected story shows as a gap until it's regenerated or
re-covered. Changing an approved requirement still needs change management (PF-053).

### ADR-015 — Traceability score and gaps (Module 5)
**Status:** ACCEPTED · 2026-11-19 · decided by Claude acting as PM, at the user's request
**Decision:**
- Each approved requirement needs 5 links: it's in the approved PRD, it has a draft or approved story, a linked
  story has testable criteria (≥ 2, including a negative or edge case), a linked story has estimated tasks, and a
  linked story is approved. Rejected stories don't count.
- The traceability score is the average share of those links over requirements that need a story. Open questions
  are left out and shown as "waiting on an answer".
- Statuses: Traced, In review, Incomplete, Story rejected, No story, Waiting on an answer.
- Every gap has a severity (fix first, to do, FYI) and a link to where it is fixed. Story links
  (`/backlog?story=US-003`) open and scroll to that story. Open questions have no fix link yet: discovery is locked
  after Gate 1, and answering later comes with change management (PF-053).
- A story written from an older approved PRD version is flagged (not blocked) once a newer PRD is approved — the
  first step towards "Needs review" (PF-053).
- "Approved stories linked only to approved requirements" is reported as the PRD's success metric (target 100 %).
- The matrix is computed on every read from the existing tables; nothing extra is stored, so it can't drift.
- CSV export is built on the server, neutralises spreadsheet formulas (`=`, `+`, `-`, `@` are prefixed with `'`)
  and is audit-logged as `traceability.exported`; "Copy" and "Download" both go through the API.
**Why:** One number tells a PM how far the backlog is from "every requirement is built, tested and approved", and
the gap list says exactly what to do next. Auditors get a CSV they can open safely.
**Consequences:** Reading the matrix costs one pass over the project's rows per request (fine at demo scale; cache
or a SQL view with Drizzle if projects grow large). Earlier Markdown copies (PRD, backlog) are client-side and not
audit-logged yet — PF-050 brings all exports under the audit log.

### ADR-016 — Jira export (Module 6)
**Status:** ACCEPTED · 2026-11-19 · decided by Claude acting as PM, at the user's request
**Decision:**
- Two Jira editions. **Jira Cloud** (default): `Issue ID` + `Parent` in one file link stories to epics and sub-tasks
  to stories — Atlassian deprecated Epic Link and Epic Name in Cloud in 2024. **Jira Data Center**: `Epic Name` +
  `Epic Link` (by epic name) for stories, `Issue Id` + `Parent Id` for sub-tasks. This replaces the original
  "Epic Link" column in PF-050.
- Approved stories only, with the epics that contain them and their tasks; drafts and rejected stories never leave.
  A partial export (Gate 3 not passed) is allowed and says so.
- Mapping: summary = title (≤ 255 characters); description = story sentence, numbered acceptance criteria,
  linked requirements, dependencies and a source line (project, story code and version, PRD version, approver),
  written as plain text so it reads the same whether or not Jira renders wiki markup; priority Must/Should/Could →
  High/Medium/Low; story points as-is; labels = `productforge` + requirement codes (one `Labels` column each);
  tasks → sub-tasks with Original Estimate in seconds. The sub-task type name is configurable.
- Rows go parent-first with sequential ids. Recommended maximum 1,500 items per file (Atlassian); bigger exports
  warn.
- JSON uses Jira REST API v3 shapes (`fields` with an Atlassian Document Format description), nested
  epic → story → sub-task, without `project`/`parent` keys or the story-points field id, which differ per site;
  `notes` explains how to fill them in. Syncing to Jira through its API stays out of scope (PRD).
- The import guide in the app targets company-managed projects: team-managed projects can't set epic parents through
  CSV import and use a different story-points field.
- Cells starting with `=`, `+`, `-` or `@` are prefixed with `'` so the file is safe to open in a spreadsheet first.
- Every export is audit-logged as `<thing>.exported` (Jira, PRD Markdown, backlog Markdown, traceability CSV); the
  export history and activity feed read from the audit log, so nothing extra is stored. Copy buttons go through
  the API for that reason.
**Why:** Atlassian's current documentation and known issues; one file per edition keeps the import to a single
wizard run, and the audit trail covers every way data leaves ProductForge.
**Consequences:** PF-050's done-when needs a Jira admin and a test project. Some Cloud sites have reported epic
links failing within one file; PF-054 adds a two-step fallback.

**Follow-up — the two-step split (PF-054, 2026-11-29):** ADR-016 picked `Issue ID` + `Parent` for Cloud, which is
right, but some sites still will not link a story to an epic created in the same file: the importer resolves the link
on the issue key, which an epic in the same CSV does not have yet. Atlassian's own guidance is to import the top-level
issues first and the rest in a second file, JRACLOUD-92272 is open on parent linking, and a team-managed project
cannot make the epic/child link by CSV at all. So the export takes a `step`: `all` stays the default and is
byte-identical to before, `epics` writes the epics alone, and `children` writes the stories and sub-tasks with each
story's Parent set to the epic's real Jira key — from an optional `epicKeys` map, or blank beside an unmapped
`ProductForge Epic` column for the PM to paste into. CSV only: the JSON export's own notes already say to create the
epics first, so a step there is refused rather than ignored.

### ADR-017 — Sprint planning (Module 7)
**Status:** ACCEPTED · 2026-11-19 · decided by Claude acting as PM, at the user's request
**Decision:**
- **Deterministic planner, not a model stage.** Fitting stories into sprints by points, priority and dependencies
  is a rules problem: the same backlog always gives the same plan, every placement carries a reason ("Must; after
  US-001", "fills the space left in sprint 2"), and it costs no tokens. The `sprint` AI stage in ARCHITECTURE is
  dropped; a model may later explain a plan in words, never make it.
- **Only approved stories are planned** (their current version). A story without points, or one that depends on a
  story that isn't approved, is held back in "Not planned" with the reason. Drafts are listed with a link to the
  backlog.
- **Rules:** a story never lands in an earlier sprint than a story it depends on (the same sprint is allowed);
  a sprint never goes over its capacity; Must before Should before Could — a story that a higher-priority story
  depends on is planned at that priority ("Should, but US-002 needs it first"); ties go to the story that unblocks
  the most, then the code. Space a bigger story can't use is filled with the next smaller ready story. A story
  bigger than a whole sprint gets an empty sprint to itself and is flagged "split it". A sprint with capacity 0
  (holidays) is skipped.
- **Velocity:** starts at 5 points per person per two weeks, scaled to the sprint length, as an explicit starting
  point the PM replaces after a sprint or two (PF-055 measures it). Sprint 1 defaults to the next Monday. Settings are
  saved when the PM saves them, plans, or places the first story. A new velocity flows to sprints still at the old
  one; sprints whose capacity the PM changed keep it. Sprint dates come from the start date and the project's sprint
  length; a sprint that would end on a weekend ends on the Friday before.
- **People stay in charge:** drag-and-drop or the keyboard-friendly "Move to" menu places a story anywhere — even
  where it breaks a rule — and pins it there. The board never blocks a move; it recomputes problems on every read
  (dependency order, over capacity, a planned story that went back to draft or was rejected). Re-plan keeps pinned
  stories by default and plans their prerequisites first; "plan from scratch" drops the pins. Dropping a story on
  the empty column after the last sprint opens a new sprint.
- **Storage:** placements live in their own table (`sprint_items`: project, story code, sprint number, position,
  pinned, reason), keyed by story code, so approved stories are never updated (ADR-006) and a re-approved version
  keeps its place. Tasks follow their story, so `technical_tasks.sprint_id` is dropped. Sprint goals are suggested
  from the epics in the sprint; editing one makes it the PM's (re-plans keep it); clearing it hands it back.
- **Forecast:** the number of sprints until the last planned story (empty holiday sprints count) and that sprint's
  end date, shown on the board and the project card.
- Owner/Admin/PM plan and move; every change is audit-logged (`sprints.planned`, `sprints.settings_updated`,
  `sprint.story_moved`, `sprint.updated`).
**Why:** PMs need a plan they can trust and explain to the team, then adjust by hand; a deterministic planner with
reasons and live warnings does that, and keeps Gate 3's rule that approved stories don't change.
**Consequences:** the 5-points-per-person default is a guess until real velocity exists (PF-055). Change impact
(PF-053) will add a banner on the sprint board when a planned story needs review.

### ADR-018 — Change requests and impact (Module 8)
**Status:** ACCEPTED · 2026-11-19 · decided by Claude acting as PM, at the user's request
**Decision:**
- **Change requests, not edits.** After Gate 1 a requirement changes only through a change request (CR-01, CR-02…):
  change wording (text and evidence), add a requirement, or withdraw one — always with a reason. Approving inserts
  the requirement's next version (ADR-006); a withdrawal is a new version with status REJECTED. The current
  requirement is the highest version of its code, and every screen and stage reads only current versions. One open
  proposal per requirement; approving fails if the requirement moved on since the proposal. Answering an open
  question after Gate 1 is a wording + evidence change.
- **Rules decide what is affected; the model explains it.** Code finds the affected items from the links: the
  approved PRD's lines that cite the requirement (any addition affects the PRD as a whole), every live story that
  links it, those stories' criteria and tasks, and their sprint placements. A new `impact` stage (prompt
  `impact.v1.md`, demo engine, Zod schema) explains each item and rates it: must change / likely to change /
  check. Its business rules allow only the listed refs, require every story and the PRD to be explained, and
  forbid duplicates, so the model can't invent or hide impact. The analysis runs on proposal (and on demand) so the
  PM decides with the impact in front of them; nothing changes until approval.
- **"Needs review" is derived, never stored on the items.** For each approved change, an affected story stays
  flagged until a version of it is started after the change, it is rejected, or someone marks it reviewed (with an
  optional note); the PRD until a version is approved after the change or it's marked reviewed. Approved rows are
  never touched. Review marks are their own records (`impact_reviews`).
- **Where it shows:** the story card (with the explanation and a "Mark reviewed" action), a backlog banner, Gate 3
  (a flagged draft can't be approved; Gate 3 fails while any story is flagged), the PRD banner, traceability gaps
  (fix first), the Jira export warnings and the sprint board banner and cards. The Changes page lists every request
  with before/after, reason, impact and the review checklist; the project card shows what's left to review.
- Owner/Admin/PM propose, approve, discard and mark reviewed; every step is audit-logged (`change.proposed`,
  `change.approved`, `change.discarded`, `change.reviewed`).
**Why:** Requirements do change after sign-off; the risk is silent drift between the requirement, the PRD, the
stories and the plan. Making change explicit, versioned and reviewed keeps the traceability promise without
freezing the project, and keeping the model to explanations keeps the "what is affected" answer exact.
**Consequences:** the affected set is fixed at approval; stories written later aren't flagged (they were written
against the new version). A requirement's history is only visible through its changes until PF-056 adds a version
compare. The demo engine compares wording word by word; a real model will explain semantic changes better, which
the impact eval measures.

### ADR-019 — Database schema conventions (PF-011)
**Status:** ACCEPTED · 2026-11-19 · decided by Claude acting as PM, at the user's request
**Decision:**
- **Drizzle 0.45 (stable), not v1.** In November 2026 Drizzle's latest stable release is 0.45.x; v1.0 is still a
  release candidate with a new migration-folder format and API changes. We pin exact 0.x versions of
  `drizzle-orm` and `drizzle-kit`, plus `postgres` (postgres-js), and move to v1 as its own task once it is stable.
- **Row-level security is on for every table from the first migration**, before any policy exists (PF-012). The
  publishable key is public and Supabase exposes `public` tables through its Data API, so a table without RLS would
  be readable by anyone. With RLS on and no policies, the Data API returns nothing; the server connects as the
  table owner and is unaffected.
- **Identity:** `auth.users` (Supabase Auth) is the only users table. `workspaces.owner_id` and
  `workspace_members.user_id` reference it; members cascade when a user is deleted, owners must hand over first.
  `projects.created_by` and `audit_logs.actor_id` become null instead, and audit entries keep a copy of the actor's
  name.
- **Conventions:** uuid primary keys (`gen_random_uuid()`), snake_case columns mapped to the camelCase domain types,
  `timestamptz` timestamps set by the database, check constraints that mirror the Zod limits (team size 1–100,
  sprint length 7/14/21/28 days), an index for every foreign key used in lookups. `audit_logs.entity_id` is text
  because entities are referenced by uuid or by human code.
- **Migrations:** `pnpm db:generate` writes SQL from `src/db/schema/` into `src/db/migrations/` (committed and
  reviewed like code); `pnpm db:migrate` applies them through the session pooler (`DATABASE_DIRECT_URL`);
  `pnpm db:check` tests the connection and lists every table with its RLS status. drizzle-kit is told Supabase owns
  the built-in roles (`entities.roles.provider = "supabase"`).
**Why:** Tenant isolation is the product's trust promise; turning RLS on first means no window where data is
exposed. Pinning a stable ORM line avoids building on APIs that are still moving.
**Consequences:** Real users must exist in `auth.users` before workspaces can be created, so the database becomes
the app's store only with sign-in (PF-013) and the Drizzle repositories (PF-012/PF-015). Moving to Drizzle v1
later needs `drizzle-kit up` to convert the migrations folder.

### ADR-020 — Row-level security policies and how they're tested (PF-012)
**Status:** ACCEPTED · 2026-11-19 · decided by Claude acting as PM, at the user's request
**Decision:**
- **Who sees what:** every policy is for the `authenticated` role; `anon` has none, so it reads nothing.
  - `workspaces`: members (and the owner) read; anyone signed in can create a workspace they own; owners and admins
    rename; only the owner deletes. `owner_id` never changes through user-level access — a transfer will be its own
    audited, server-side flow.
  - `workspace_members`: members read their own and their teammates' memberships (a team page needs them); the owner
    of a new workspace adds themselves as owner; owners and admins add, change and remove members, but only owners
    add or promote owners, and admins can't change or remove an owner; anyone can leave.
  - `projects`: members read; owners, admins and PMs create and edit; owners and admins delete — the same rules as
    the projects service, so a bug in one layer is caught by the other.
  - `audit_logs`: members read; members add entries only as themselves; no update or delete policy, so the trail
    is append-only even for the workspace owner.
- **Membership checks in security-definer functions:** `private.is_member(ws)`, `private.has_role(ws, roles)` and
  `private.workspace_owner(ws)` (custom migration `0001_rls_helpers.sql`; policy helpers in
  `src/db/schema/policies.ts`). They run as the table owner, which RLS doesn't apply to, so a policy never triggers
  another policy. They live in `private` (not exposed by Supabase's Data API; only `authenticated` may use it), are
  `STABLE`, run with an empty `search_path` and use fully qualified names. Inside an UPDATE's check they see the row
  as it was before the statement, which is how "owner unchanged" and "admins can't touch owners" are enforced.
- `(select auth.uid())` is used everywhere so Postgres evaluates it once per statement.
- **Acting as a user:** `withUser(session, fn)` opens a transaction on the transaction pooler, sets
  `request.jwt.claims` / `request.jwt.claim.sub` with `set_config(…, true)` and `SET LOCAL ROLE authenticated`, then
  runs `fn`. Both end with the transaction, so a pooled connection never carries one user's identity to the next.
  `adminDb()` (the table owner, bypasses RLS) is for migrations, seed and system jobs only. Sessions must carry a
  real Supabase user id (uuid).
- **Tests:** `tests/integration/db/rls.test.ts` applies the real migrations to PGlite (in-process Postgres) after a
  small stand-in for what Supabase provides — the `anon` / `authenticated` / `service_role` roles, `auth.users`, and
  Supabase's own `auth.uid()` definition — then acts as several users with the exact statements `withUser` runs.
  It needs no network or Docker, so it runs in `pnpm test` and in CI. New dependency:
  `@electric-sql/pglite` (dev only).
**Revised 2026-11-19:** the first version had no functions and let a user see only their own memberships. The
`workspace_members` insert policy still had to look up `workspace_members` and `workspaces`, whose policies look up
`workspace_members` again, and the first test run failed with "infinite recursion detected in policy" (42P17). The
unapplied migration was retired (it never reached the hosted database) and replaced by the functions above plus a
regenerated policies migration (`0002_late_meteorite.sql`). Tests now also cover privilege escalation inside a
workspace (`tests/integration/db/rls-members.test.ts`; shared setup in `rls-harness.ts`).
**Why:** Isolation between workspaces is the product's trust promise (PRD); proving it with the production
migrations and the production "act as" statements on every test run is the strongest check we can afford now.
**Consequences:** The stand-in must stay faithful to Supabase; a smoke test against local Supabase (PF-010) or the
hosted project can confirm it later. Repositories move from the demo store to `withUser` in PF-015, once sign-in
(PF-013) provides real user ids.

### ADR-021 — Sign-in with Supabase Auth (PF-013)
**Status:** ACCEPTED · 2026-11-19 · decided by Claude acting as PM, at the user's request
**Decision:**
- **Methods:** email magic link (always on) and GitHub (shown only when `AUTH_OAUTH_PROVIDERS=github`, so the page
  never offers a provider that isn't set up in Supabase). No passwords.
- **Sessions:** `@supabase/ssr` cookie sessions (PKCE). Next 16 `proxy.ts` (formerly middleware) calls
  `updateSession` on every request except static assets: it refreshes the token, then applies `gate()`
  (`src/lib/auth-gate.ts`): signed-out `/dashboard/**` → `/login?next=…`, signed-out `/api/**` → 401 error body,
  signed-in `/login` → `next`. Refreshed or cleared cookies and Supabase's no-cache headers are copied onto every
  response, including redirects.
- **Verification:** the server trusts only `supabase.auth.getClaims()` (signature checked), never `getSession()`.
  `getSession()` in `src/lib/session.ts` (server-only, cached per request) maps claims to the app `Session`; the
  dashboard layout and every route handler still go through `currentContext()`, so data access checks the user
  again behind the proxy.
- **Sign-in runs on the server:** the login page's server actions call `requestMagicLink` / `startOAuth`
  (`src/lib/supabase/sign-in.ts`); `/auth/callback` finishes either a `code` (OAuth, default email template) or a
  `token_hash` link; `POST /auth/signout` ends the session on this device only. No Supabase client ships to the
  browser. Error messages shown to users are fixed strings; Supabase's details go to the log.
- **No open redirects:** `next` is kept only if it's a path on this site and not a sign-in page (`safeNext`).
- **Modes:** `AUTH_DRIVER` = `supabase` | `demo`; unset means Supabase when its URL and publishable key are set,
  otherwise demo (ADR-011). Demo mode refuses to serve when `VERCEL_ENV=production`.
- **Data:** until PF-015 moves repositories to Postgres, a signed-in user gets their own "My workspace" in the local
  store, keyed by their Supabase user id. The demo user's data stays with demo mode.
- New dependencies: `@supabase/ssr` 0.12.7 and `@supabase/supabase-js` 2.119.2 (Supabase's supported way to keep
  Auth sessions in cookies with Next.js), pinned exactly.
**Why:** Magic links and GitHub fit the audience (PMs and engineers) with no password storage or reset flows.
Following Supabase's own Next.js pattern avoids the classic failures (random sign-outs from double refreshes,
trusting unverified cookies, cached Set-Cookie responses).
**Consequences:** Each environment's `<APP_URL>/auth/callback` must be in Supabase → Authentication → URL
Configuration. Supabase's built-in email only reaches the project's team and is heavily rate-limited, and with the
default template a magic link works only in the browser that asked for it; PF-017 fixes both before launch.

### ADR-022 — Postgres repositories behind the existing interfaces (PF-015)
**Status:** ACCEPTED · 2026-11-19 · decided by Claude acting as PM, at the user's request
**Decision:**
- **Switch:** `DATA_DRIVER=postgres` keeps workspaces, members, projects and the audit trail in Supabase Postgres;
  anything else keeps them in the demo store (ADR-011). It requires Supabase sign-in (ADR-021) — demo mode's user
  isn't in `auth.users` — and fails loudly otherwise. Modules without tables yet (requirements, PRDs, stories,
  sprints, exports, changes) stay in the demo store (`file`) until their tables land (PF-033 and later); they reach
  projects only through `getProject`, so mixing is safe during the move.
- **Shape:** each of the three modules has `store-repository.ts` and `pg-repository.ts` behind one interface;
  `repository.ts` picks per call, so services and routes are unchanged apart from passing their context (the
  `Scope`: session + optional transaction) to repositories.
- **As the user, always:** every Postgres call runs through `withUser` (role `authenticated` + JWT claims), so RLS
  (ADR-020) applies. Queries still name the workspace; RLS is the backstop if the app ever passes the wrong one. A
  write RLS refuses (SQLSTATE 42501) becomes a `FORBIDDEN` error, not a 500.
- **Units of work:** `unitOfWork(ctx, fn)` runs several repository calls in one transaction in Postgres (create /
  edit / delete a project + its audit entry; first-visit workspace + owner membership + audit entry); the demo store
  just runs them. Other modules' `recordAudit` calls still write on their own.
- **First visit:** a transaction-scoped advisory lock per user (taken only when no workspace is found) stops the
  layout and the page from creating two workspaces at once.
- **Latency:** `actAs` is now one statement (`set_config('role', 'authenticated', true)` plus the claims), saving a
  round trip per transaction; `currentContext()` is cached per request, so a layout and its page share one lookup.
  Malformed ids return "not found" without a query.
- `Project.createdBy` and `AuditLog.actorId` are nullable: the database sets them to null when a user is deleted.
**Why:** Moving the tenant-scoped core first puts the RLS guarantee behind real data now, without a big-bang
rewrite of eight modules; the interfaces from ADR-011 make each move local.
**Consequences:** Existing demo-store data isn't migrated (it's demo data). Hosting on Vercel waits until every
module is in Postgres (the file store needs a writable disk). The browser-preview build must stub `src/db/client`
(Postgres driver). `pnpm db:check` now shows policies and row counts per table.

### ADR-023 — Performance budget and security hardening (after PF-015)
**Status:** ACCEPTED · 2026-11-19 · decided by Claude acting as PM, at the user's request ("fix the performance
issue, data leakage and security checks first")
**Context:** After PF-015 every click took seconds. The dev trace (`.next/dev/trace`) showed compile times of
0.1–0.4 s but renders of 2–7 s: the dev machine (India) talks to the database in eu-west-1 at about 250 ms a round
trip, a transaction costs ~4 round trips, and the project page opened ~11 transactions (every section re-checked the
project) on a 5-connection pool, twice when a form did `router.push` + `router.refresh`. Idle connections closed
after 20 s, so most clicks also paid for new TLS connections. Supabase sessions are verified locally (ES256 keys,
cached JWKS), so auth wasn't the cost.
**Decision — performance:**
- **Budget:** a page render makes at most 2 database transactions after the first visit; anything slower than
  1.5 s is logged as "Slow database transaction" (`src/db/scope.ts`).
- `getProject` is cached per request (React `cache`), so a page's sections share one lookup. Inside a unit of work
  the context is a new object, so writes always read through their own transaction.
- `currentContext()` in Postgres mode remembers each user's workspace and role for 30 s across requests
  (`src/lib/ttl-cache.ts`). RLS checks membership and role on every query regardless; the trade-off is that a role
  change can take 30 s to show in the UI (`forgetContext(userId)` clears it when memberships become editable).
- Connection pool: 10 connections kept open for 4 minutes (they were closed after 20 s).
- No double renders: `router.push` alone after creating or deleting a project.
- `loading.tsx` skeletons for the dashboard and project pages, so a click responds at once.
- Not done, on purpose: pipelining `actAs` with the first query (would save a round trip, but makes it possible for
  a query to run before the role is set — never acceptable).
**Decision — security:**
- Session cookies are `httpOnly` (no script can read them; there's no browser Supabase client) and `secure` when
  `APP_URL` is HTTPS.
- `proxy.ts` refuses state-changing requests to `/api/**` and `/auth/**` from other sites (`Origin` /
  `Sec-Fetch-Site`), in every mode, before anything else runs.
- Security headers on every response (`next.config.ts`): CSP (`default-src 'self'`, no framing, no plugins, forms
  only to us, Supabase and GitHub), `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP, and
  HSTS in production; API responses are `private, no-store`.
- Data isolation review: every repository read and write in the store-backed modules is filtered by the caller's
  workspace; the one id-only write (agent runs) is now scoped too. All 34 API routes go through `currentContext()`.
- Next.js 16.4.6 and React 19.3.1 include the 2026 security releases; `package.json` floors raised to those versions so
  no install can resolve an older one.
**Security review, round 2 (same day):**
- Found: Supabase grants every privilege on new `public` tables to `anon` and `authenticated`. RLS doesn't cover
  `TRUNCATE`, so any signed-in user (even with no workspace) could empty a table if they ever got raw SQL; visitors held
  every privilege too (RLS showed them nothing). Fixed by custom migration `0003_harden_grants.sql`: `anon` gets
  nothing; `authenticated` keeps only what the policies use; `audit_logs` is insert + select only; the same defaults
  for future tables. Pinned by `tests/integration/db/rls-grants.test.ts`.
- `pnpm db:audit` (`scripts/db-audit.mjs`, logic in `scripts/lib/data-audit.mjs`) audits a live database without
  changing it: RLS on every table, no open policies, privileges, the `private` functions, what a visitor and a
  stranger see, and for every real member that each visible row belongs to one of their workspaces. Its own test
  plants leaks (an open policy, reopened grants, RLS off) and checks it catches them.
- The Data API (PostgREST) isn't used by the app; new projects are created with it off, so our tables can't be reached
  with the publishable key at all.
- Live checks on the running app: signed-out API calls → 401 `no-store`; dashboard → sign-in; all security headers
  present; no `X-Powered-By`; no cookies readable by scripts; no CSP violations on the sign-in page.
- Dependencies: Next.js 16.4.6, React 19.3.1 and drizzle-orm 0.45.4 are past their 2026 security fixes (drizzle's
  identifier-escaping SQL injection was fixed in 0.45.2). No secrets in project files.
**Consequences:** From India, a page still costs about a second against the eu-west-1 database (one or two
transactions); production in the database's region costs milliseconds. PF-018 decides the hosting region; PF-010
(local Supabase) removes the latency for development. The CSP still allows inline scripts (Next.js needs them without
nonces); PF-019 moves to a nonce-based CSP.

**Follow-up (2026-11-20, PF-070):** database connections now use TLS. postgres.js connects unencrypted unless asked,
and no URL carried `sslmode`, so traffic to Supabase had been plain text (the password itself never crosses the wire:
Postgres signs in with SCRAM). The Mumbai project began refusing plain connections, which surfaced it. `sslFor(url)`
in `src/db/ssl.mjs` gives `ssl: "require"` for every remote host (off only for a database on this machine) and is
used by the app's pool and the `db:*` scripts; drizzle-kit gets `sslmode=require`. `require` encrypts but doesn't
check the server's certificate; checking it against Supabase's CA is PF-067. `db:migrate` now runs drizzle-orm's
migrator (`scripts/db-migrate.mjs`, same bookkeeping table) because `drizzle-kit migrate` exited without printing the
database's error.

**Certificate verification, round 3 (PF-067, 2026-11-29):**
- `require` encrypts but checks nothing: it stops a passive listener, not a machine that answers in the database's
  place. Connections now use what Postgres calls `verify-full` — the certificate is checked against a CA and the
  hostname has to match (`src/db/ssl.mjs`, `drizzle.config.ts`).
- Supabase signs database certificates with **its own CA**, not a publicly trusted one, so the system trust store
  cannot check them. The CA has to be supplied: `certs/supabase-prod-ca.crt` (downloaded from the project's
  Settings → Database → SSL Configuration), or `DATABASE_CA_CERT_FILE`, or `DATABASE_CA_CERT` for a deploy host
  that only takes single-line env vars. The file is git-ignored so a stale copy can't be mistaken for the live one.
- **Fails closed:** with no CA, a remote connection throws and names where to get the certificate, rather than
  falling back to an unverified one. A database on this machine is unaffected (it has no certificate to check).
  `drizzle.config.ts` is the one exception: it returns no SSL option instead of throwing, because `pnpm db:generate`
  reads the schema and never connects, and a drizzle-kit command that does connect then fails on its own — Supabase
  refuses a plain connection, so that path is never an unverified one either.
- Rejected: `NODE_EXTRA_CA_CERTS`. It widens trust for the whole process, including every outbound HTTPS call, to
  verify one connection.

### ADR-024 — Hosting region: Mumbai (PF-018)
**Status:** ACCEPTED · 2026-11-19 · decided by the user ("move it to Mumbai"), on Claude's recommendation
**Decision:**
- New Supabase project **productforge-mumbai** (`wvbfqdgpvsihimfnfdei`) in **ap-south-1 (Mumbai)**, Nano, same
  Vercel-managed organization. Created with the **Data API off** (the app reaches Postgres only from the server, and
  Auth doesn't need it) and RLS on by default for new tables. Pooler: `aws-0-ap-south-1.pooler.supabase.com`
  (6543 transaction for runtime, 5432 session for migrations).
- Auth: Site URL `http://localhost:3000`; redirect URL `http://localhost:3000/auth/callback` (add the production URL
  with PF-016).
- When the app is deployed (PF-016), Vercel functions run in `bom1` (Mumbai) next to the database.
- `.env.local` is switched with `pnpm env:supabase --ref … --pooler-host …` (secrets typed hidden, previous file kept as
  a backup); then `db:migrate`, `db:check`, `db:audit`.
- The eu-west-1 project (`uadrrlrqithqtkniktns`) holds only test data; it's paused once the user confirms the move, and
  deleted later. Users sign up again on the new project.
**Why:** The team and first users are in India. From India each round trip to eu-west-1 cost ~250 ms, about a second
per database transaction; Mumbai cuts that to tens of milliseconds, and moving now costs nothing because there's no
real data.
**Result (2026-11-20):** in dev from India the project page renders in 86–226 ms and the dashboard in 86 ms
(2–7 s before). Secrets for the new project were pasted in chat during setup: rotate them before real data goes in.

### ADR-025 — CI checks and preview deploys (PF-016)
**Status:** ACCEPTED · 2026-11-20 · decided by Claude acting as PM, at the user's request
**Decision:**
- **CI (`.github/workflows/ci.yml`)** on every pull request and push to `main`: lint, typecheck, `pnpm test` (including the
  RLS, grants and data-isolation tests on PGlite — no secrets in CI) and `pnpm build`; a separate job fails on high or
  critical advisories in production dependencies (`pnpm audit --prod`). Read-only permissions, no persisted
  credentials, newer pushes cancel older runs.
- **AI evals (`evals.yml`)** only on PRs touching `src/ai/**` or `tests/ai-evals/**`, with the demo engine (no model key
  in CI), as ADR-010 describes.
- **Dependabot** opens weekly PRs for npm packages (minor/patch grouped) and the CI actions, so patches arrive through
  the same checks.
- **Vercel:** functions in `bom1` (Mumbai, next to the database — ADR-024). Pull requests get preview deploys; pushes to
  `main` don't deploy (`git.deploymentEnabled.main = false`). Previews run in **demo mode**: no Supabase variables in
  the Preview environment, data in `/tmp` per server instance, demo AI engine; Vercel Authentication keeps preview URLs
  private. Demo mode already refuses `VERCEL_ENV=production`.
- Production deploys start once every module stores its data in Postgres (the file store needs a writable disk); a
  PF-064 tracks it.
**Why:** Every change is checked the same way before it lands, including the tenant-isolation guarantees, and reviewers
get a clickable preview without any real data or secrets leaving the developer's machine.
**Follow-ups (2026-11-20):** `main` is protected by a ruleset (pull request required, both CI checks must pass,
no force pushes or deletion). Vercel project `productforge-l5ep` builds the repo; an older `productforge` project
(created by the Supabase integration flow) was disconnected from Git. Dependabot's npm job failed on pnpm's minimum
release age (`ERR_PNPM_NO_MATURE_MATCHING_VERSION`): it now waits 3 days before proposing a version and leaves major
upgrades (vitest 5, postgres 4, @vitejs/plugin-react 6) to planned tasks.
**Follow-up (2026-11-20, PF-070):** the Supabase–Vercel integration tried during setup had stayed connected to the
Mumbai project and had replaced its auth Site URL with the old Vercel address and added four Vercel redirect URLs, so
magic links went to that paused site. Fixed: connection removed, Site URL back to `http://localhost:3000`, the Vercel
URLs removed (no secrets had been synced to that Vercel project). Don't reconnect the integration; set auth URLs by
hand. Supabase accepts a redirect when its host matches the Site URL's or it matches an allow-list pattern in full,
query included, so the production entry must be `https://<host>/auth/callback?**` (the callback carries `?next=`).
**Consequences:** Branch protection on `main` (require the CI checks) is set in GitHub by the repo owner. Preview data
is throwaway. Turning production on means adding the Supabase variables to Vercel's Production environment, the
production URL to Supabase's redirect URLs, and removing the `main: false` rule.
**Follow-up (2026-11-22, PF-064):** pushes to `main` now deploy to production. Production runs Postgres-only
(`DATA_DRIVER=postgres`) with Supabase sign-in. The variables and the order of steps are in `docs/DEPLOY.md`.
The `main` ruleset above is already in place, and `vercel.json` no longer turns off `main` deploys.


### ADR-026 — Discovery data in Postgres (PF-070)
**Status:** ACCEPTED · 2026-11-20 · decided by Claude acting as PM, at the user's request
**Decision:**
- **Tables** (migration `0004_discovery_data.sql`): `source_documents`, `requirements` (one row per version),
  `clarifying_questions` and `discoveries` (one summary row per project). Every row carries `workspace_id`, and a
  composite foreign key `(project_id, workspace_id) → projects(id, workspace_id)` means a row can't point at a project
  in another workspace, even if a bug writes the wrong workspace id.
- **RLS states the product rules, so a service bug can't skip them:**
  - Requirements: members read, add drafts and edit drafts. Only owners, admins and PMs can write a row as `APPROVED`.
    Nobody can update an approved row; a change is a new version (unique `project_id, code, version`).
  - Only owners, admins and PMs delete requirements, and only AI drafts (what a discovery re-run replaces).
  - Questions: members answer; owners/admins/PMs create them and delete open ones. Summary: members read,
    owners/admins/PMs write.
  - Sources: members add (as themselves) and remove. Text is capped at 50,000 characters in the database too.
- **A discovery run is one transaction** under a per-project advisory lock. It removes untouched AI drafts and inserts
  the new ones with the next free codes (edited and approved rows stay; codes are never reused), replaces the open
  questions, and upserts the summary with `run_count + 1`. Gate 1 (approve every draft, confirm the summary, write
  the audit entry) is one unit of work.
- **Repositories take the whole scope** (`WorkspaceScope`: session, workspace, optional transaction) instead of a
  workspace id, so the Postgres versions run as the signed-in user inside the caller's transaction. Store and
  Postgres versions sit behind the same facades (ADR-022).
- `discoveries.confirmed_by` keeps the confirming person's display name, as the screen shows it; the user id is in the
  audit log.
- `db:audit` now finds the tables to probe itself: `workspaces` plus every public table with a `workspace_id` column.
**Why:** Discovery is the first stage, and every PRD line and story traces back to a requirement, so its rules have to
hold in the database before the later modules move. One transaction per run means a failed run leaves the previous
state untouched; the lock stops two runs from handing out the same codes.
**Consequences:** `agent_run_id` on requirements becomes a foreign key in PF-071, when runs move to Postgres. Migration
0004 has one statement moved by hand (the projects unique constraint before the foreign keys that need it), noted in
its header; `db:generate` reports no drift. Modules after discovery still use the file store until PF-071–PF-074.

### ADR-027 — AI run log and idempotency in Postgres (PF-071)
**Status:** ACCEPTED · 2026-11-20 · decided by Claude acting as PM, at the user's request
**Decision:**
- **`agent_runs`** (migration `0005_run_log.sql`) holds every stage run: who started it, provider, model, prompt
  version, attempts, tokens, cost, latency, input hash, error and the step events. Members read the log. A run is
  inserted as `running` by the person starting it, and only they can finish it. Anyone in the workspace can
  finish it once it has been running for 10 minutes (`STALE_RUN_MINUTES`), which marks it abandoned. Finished runs
  never change, and signed-in users have no DELETE privilege on the table.
- **One run of a stage per project at a time:** a partial unique index on `(workspace_id, project_id, stage)
  where status = 'running'`. A second "Run discovery" from another tab or teammate gets 409 "already running"
  instead of a second paid model call. The demo store applies the same rule in-process.
- **`idempotency_records`** (workspace, operation, key → result id): a repeated `Idempotency-Key` returns the first
  result. Rows are insert-only. `result_id` is text because operations return different things: a run id, a change
  id, or a list of run ids for the backlog pipeline.
- **Links:** `requirements`, `clarifying_questions` and `discoveries` point at their run through a foreign key on
  `(agent_run_id, workspace_id)`, so a row can't point at another workspace's run. These keys are `NOT VALID`:
  rows written before this migration point at runs that stayed in the demo store. New rows are checked now; PF-075
  validates the old ones (or clears the test data first).
- Repositories take the whole scope, as in ADR-026. The store and Postgres versions share the "already running"
  message (`ALREADY_RUNNING`).
**Why:** Cost and latency figures come from this log (the Performance and Cost tabs, PF-046, PF-062), so it has to
be durable and tamper-resistant. A model call is the expensive step, so the database refuses a duplicate run before
it starts rather than after it has been paid for. The client sends a new key per click, so idempotency alone
doesn't stop two tabs or two people starting the same stage; the one-running-run rule does.
**Consequences:** Two people proposing different requirement changes at the same moment wait for each other's impact
analysis (same project, same stage); that's rare and the message says to retry. Idempotency records accumulate; a
cleanup of records older than a day can come with PF-062. Runs from before PF-071 aren't in Postgres, so a project
analysed before today shows no "last run" until it runs again.

### ADR-028 — PRDs in Postgres (PF-072)
**Status:** ACCEPTED · 2026-11-20 · decided by Claude acting as PM, at the user's request
**Decision:**
- **`prds`** (migration `0006_prds.sql`): one row per version, with the whole PRD as one JSONB document (sections are
  always read and saved together, and the Zod schema validates them). Composite foreign keys tie a version to its
  project and its run in the same workspace.
- **RLS:** members read. Members insert new versions, as drafts and as themselves, and edit drafts. Only owners,
  admins and PMs can save a version as APPROVED (Gate 2). Nobody can change an approved version (ADR-006), and
  signed-in users have no DELETE privilege.
- **One open draft per project:** a partial unique index on `(workspace_id, project_id) where status = 'DRAFT'`.
  Generating fills the open draft, "edit as n+1" returns it, and a second draft is refused with CONFLICT (the demo
  store applies the same rule). Version numbers come from `max(version) + 1` under the project lock, with a
  unique `(project_id, version)` as backstop.
- Approving and its audit entry are one unit of work. `approved_by` keeps the approver's name, as the screen shows
  it; the user id is in the audit log.
**Why:** Gate 2 is a promise that the approved PRD is what stories are built from, so the database itself has to
keep it frozen. Two drafts open at once would split edits between them and make "the latest version" ambiguous.
**Consequences:** PRDs written before today stay in the demo file; a project generates its PRD again after the
switch. Stories still read the PRD from Postgres and keep their own data in the file store until PF-073.

### ADR-029 — The backlog in Postgres (PF-073)
**Status:** ACCEPTED · 2026-11-20 · decided by Claude acting as PM, at the user's request
**Decision:**
- **Tables** (migration `0007_backlog.sql`): `epics`, `stories` (one row per version), `acceptance_criteria` and
  `technical_tasks`. Each row carries the generated-row columns (status, evidence, origin, agent run). Composite
  foreign keys keep each row in its project's workspace and point it at its run, its epic or its story version.
  A story version's criteria and tasks are deleted with it.
- **Links stay codes:** `stories.requirement_codes` and `stories.depends_on` are text arrays of codes (`FR-01`,
  `US-002`). They replace the `story_requirements` and `story_dependencies` join tables planned for PF-033. A link
  means "this requirement, whichever version is current", and requirement versions change while codes don't. The
  backlog validator (PF-044) already rejects unknown codes. A GIN index serves "which stories link FR-03?"
  (change impact).
- **RLS:** members read and edit drafts. Owners, admins and PMs create stories and epics, and move stories between
  statuses (approve, reject, restore: Gate 3). Members can't change a status. An APPROVED story and its criteria
  and tasks never change. Only a draft's own criteria and tasks are ever deleted (editing replaces them;
  regenerating a rejected story clears them, manager only). Signed-in users have no DELETE privilege on epics or
  stories.
- Multi-row writes are one transaction each: inserting a generated backlog, replacing a draft's children, and
  moving a story and its children to a new status. Two people adding stories at once get CONFLICT instead of
  duplicate codes.
**Why:** Gate 3 promises that approved stories are what gets exported and planned, so the database keeps them
frozen whatever a service does. Codes as links keep traceability working across requirement and story versions
without rewriting links on every new version.
**Consequences:** There's no database-level foreign key from a story to a requirement; integrity comes from the
validator, as before. `technical_tasks.sprint_id` becomes a foreign key when sprints move (PF-074). Backlogs made
before today stay in the demo file and are generated again after the switch.

### ADR-030 — Sprints and requirement changes in Postgres (PF-074)
**Status:** ACCEPTED · 2026-11-20 · decided by Claude acting as PM, at the user's request
**Decision:**
- **Tables** (migration `0008_planning_and_changes.sql`): `sprint_settings` (one row per project), `sprints`,
  `sprint_items` (placements by story code, keyed by project + story, cascading with their sprint),
  `requirement_changes` (CR numbers per project, JSONB snapshots, affected items and impact output) and
  `impact_reviews` (one mark per change and item).
- **Exports need no table:** every export is already an audit entry (`*.exported`), and the audit log has been in
  Postgres since PF-015.
- **RLS:** members read. Only owners, admins and PMs write, as the services already require. A decided change
  (APPROVED or REJECTED) never changes. A review mark is written once. Signed-in users can't delete settings or
  changes, or update or delete review marks.
- **Approving a change is one unit of work:** the requirement's next version, the decided change and the audit
  entry are saved together. The new requirement version records the approver's user id, as Gate 1 does. Before
  this it recorded the name, which the `requirements.approved_by` uuid column would have rejected.
- CR numbers come from `max + 1` under the project lock. A re-plan replaces sprints and placements in one
  transaction.
**Why:** These are the last module data in the demo file. Change requests are the audit trail for edits to
approved requirements, so a decided one must stay as it was decided.
**Consequences:** `technical_tasks.sprint_id` stays unused: placements are by story code (ADR-017), so there is no
foreign key to add. Plans and changes made before today stay in the demo file. PF-075 can now take the file
store out of Postgres mode.

### ADR-031 — Postgres-only mode (PF-075)
**Status:** ACCEPTED · 2026-11-20 · decided by Claude acting as PM, at the user's request
**Decision:**
- With `DATA_DRIVER=postgres`, `getDataStore()` throws (`STORE_OFF`) instead of opening the demo file. Every
  module now has a Postgres repository (PF-015, PF-070–PF-074), so nothing should reach the file. If something
  does, it fails loudly in tests and in dev instead of silently writing to disk. Demo mode keeps the file (or
  memory in tests) as before.
- Migration `0009_validate_run_links.sql` makes `discoveries.agent_run_id` nullable, clears `agent_run_id` on
  rows whose run never reached Postgres (rows written before PF-071; the rows themselves are kept), and validates
  the three foreign keys added `NOT VALID` in 0005.
**Why:** Vercel's functions have a read-only file system (only `/tmp`, per instance), so production needs every
read and write in Postgres. A hard refusal proves that, where a fallback would hide it.
**Consequences:** PF-064 (production deploy) is unblocked. Older discoveries show no run in the log. Running the
app with `DATA_DRIVER=postgres` but without Supabase sign-in was already refused (ADR-022).

### ADR-032 — Nonce-based Content Security Policy (PF-019)
**Status:** ACCEPTED · 2026-11-20 · decided by Claude acting as PM, at the user's request
**Decision:**
- `proxy.ts` makes a fresh nonce per request and sets the CSP (`src/lib/csp.ts`) on the response and on the
  request. Next.js reads it from the request and puts the nonce on its own scripts.
- `script-src 'self' 'nonce-…' 'strict-dynamic'`: no `'unsafe-inline'`. A script runs only if it carries the
  nonce or a nonce-bearing script loaded it. Development adds `'unsafe-eval'` for React Refresh. The other
  directives are unchanged from ADR-023 (`frame-ancestors 'none'`, `object-src 'none'`, form posts only to
  Supabase Auth and GitHub).
- `style-src` keeps `'unsafe-inline'`: React `style` attributes need it, and styles can't run code.
- The root layout calls `connection()`, so every page renders per request. A prebuilt static page couldn't carry
  that request's nonce. The landing page and sign-in page are the only ones that lose static rendering; they're
  small.
- The CSP left the static headers in `next.config.ts`; the other security headers stay there.
**Why:** Inline-script XSS is the attack a CSP exists to stop. With `'unsafe-inline'` an injected `<script>` would
run; with a nonce it can't, because it can't know that request's nonce.
**Consequences:** Every page is dynamic, a few ms per render. Checked in Chrome on all 8 project pages and the
dashboard: no violations, and client code (forms, menus) works.

### ADR-033 — Document upload: extract text on the server, keep only the text (PF-023)
**Status:** ACCEPTED · 2026-11-20 · decided by Claude acting as PM, at the user's request
**Decision:**
- `POST /api/projects/:id/sources` also takes a multipart upload (`file`). The server extracts the text and stores
  it as a `source_documents` row (`kind: "file"`). The original file is not kept, so there's no Storage bucket to
  secure (SEC-12 becomes N/A until originals are stored).
- **Formats:** PDF via `unpdf` (serverless build of pdf.js, no worker), Word `.docx` via `mammoth` (raw text), and
  `.txt`/`.md`/`.csv` as UTF-8. New dependencies, pinned: `unpdf` 2.2.1 and `mammoth` 1.13.0.
- **Checks before any parser runs (SEC-11):** 10 MB maximum and an extension allow-list. The content must match
  the extension: `%PDF-` for PDFs, a zip containing `word/document.xml` for .docx, valid UTF-8 without NUL bytes
  for text. A .docx is refused if its zip directory declares more than 50 MB unpacked or more than 1,000 entries
  (zip bombs), checked without unpacking. PDFs are limited to 50 pages, checked before the text is read.
- Text over 50,000 characters is cut with a visible "[Truncated: …]" note, which the model reads too. The API
  returns `truncated` and `pages`. A file with no text (a scanned image) is refused with a hint.
**Why:** Briefs and notes arrive as PDFs and Word files. Keeping only text keeps the data model and the privacy
story simple. Validating before parsing limits what a hostile file can reach.
**Consequences:** Scanned PDFs need OCR, which isn't included. The parsers still run in the app process; isolating
them (a worker or a separate function) is a later hardening step. A .docx whose zip directory understates its
size would pass the pre-check; the 10 MB upload cap bounds the damage.

### ADR-034 — Live run progress: save steps as they happen, stream them per project (PF-027)
**Status:** ACCEPTED · 2026-11-20 · decided by Claude acting as PM, at the user's request
**Decision:**
- The stage runner saves the run's steps to `agent_runs.events` as they happen (after "asking the model", after
  a failed or passed validation), not only at the end. A failed progress save is logged and never fails the run.
- `GET /api/projects/:id/runs/live?stages=discovery` is a Server-Sent Events stream of `progress` events
  (`runId, stage, step, message, at`) for runs of those stages that started at most 5 s before the page asked.
  It replaces the planned `GET /api/agent-runs/:id/stream`: generation requests return only when the run ends,
  so the page doesn't know the run id while it's running.
- The stream polls the run log every 500 ms (one indexed query per stage) and stops when the page closes it or
  after 5 minutes. Same access check as the project (`getProject`, RLS in Postgres).
- The discovery, PRD and backlog pages open the stream just before they start a run, show the latest step under
  the button (`aria-live="polite"`), and close it when the run's request returns.
**Why:** Runs take 10–60 s with a real model; a spinner with no news looks stuck. Polling the database works when
the run and the stream are served by different server instances (Vercel), where an in-memory emitter wouldn't.
**Consequences:** A few extra writes per run and up to two reads a second per open page while a run is going.
Model output isn't streamed token by token; the steps are coarse (prepare, ask, validate, retry, save).

### ADR-035 — Hardening from the test plan: AI budget, log redaction, route matrix, lint rules
**Status:** ACCEPTED · 2026-11-20 · decided by Claude acting as PM, at the user's request ("fix the gaps")
**Decision:**
- **AI budget (PF-062):** before every run, `checkRunBudget` reads the run log: a user may start 12 runs a minute
  (`AI_RUNS_PER_USER_PER_MINUTE`), a workspace may use 2M tokens per UTC calendar month
  (`AI_MONTHLY_TOKEN_BUDGET_PER_WORKSPACE`). Over either: 429 `RATE_LIMITED` with the reason. Counting from
  `agent_runs` needs no new table and holds across Vercel instances. Live views: 5 open per user per server.
- **Logs (PF-076):** `redact()` runs on every log line: secret-named keys masked, OpenAI/Supabase keys, JWTs and
  bearer tokens masked anywhere, strings cut at 300 characters, errors reduced to name and message.
- **Route matrix (PF-061):** one test finds every route on disk and calls it (a) as another workspace with this
  workspace's ids — must answer 400 or 404 and never echo an id — and (b) as Developer and QA — must answer 403
  except the member writes the earlier ADRs allow (ADR-014, ADR-027–029). New routes are covered without edits.
  Tests switch users with `actAs()`, honoured only when `NODE_ENV=test`.
- **Lint (PF-077):** import rules keep routes thin and the model out of the browser; `max-lines` warns at 300.
**Why:** The test plan found these as the gaps between the rules in CLAUDE.md and what was enforced.
**Consequences:** A burst of runs by one user (e.g. re-generating repeatedly) now waits a minute. The token
budget counts tokens, not dollars; a dollar cap can be added when pricing per model is fixed. Story versioning is
manager-only while PRD draft versions are open to members (ADR-014 vs ADR-028): kept as decided, flagged for review.

### ADR-036 — Authentication: JWT sessions for people, member-bound API keys for services, metered routes
**Status:** ACCEPTED · 2026-11-22 · decided by Claude acting as PM, at the user's request ("for authentication, use
JWT tokens for user sessions and API keys for service-to-service calls … mention rate limiting")
**Decision:**
- **People keep JWT sessions, unchanged (PF-013, ADR-021).** Supabase Auth issues a signed JWT on magic-link or
  GitHub sign-in; `@supabase/ssr` stores it in httpOnly, secure cookies; `proxy.ts` refreshes it on each request
  and gates `/dashboard` and `/api`; `getSession()` verifies the token with `getClaims()` instead of trusting the
  cookie's contents, and RLS reads `auth.uid()` from the verified claims. This is written down here because the
  model was only implicit before.
- **Services authenticate with workspace API keys, and a key acts as the member who created it (PF-083).**
  `pf_<env>_<prefix>_<random>`, shown once, stored only as a SHA-256 hash plus the non-secret prefix.
- **Why bound to a member, rather than a service principal of its own:** every policy in the database is written
  against `auth.uid()` (ADR-022, ADR-026–ADR-030). A standalone service identity has no `auth.users` row, so it
  would need a second policy on every table and a second path through `withUser` — about twenty tables of new
  policy to write, test and keep in step. Binding the key to its issuer sends the request down the existing
  `actAs(user_id)` → `withUser` path, so tenant isolation, role checks, the frozen-approved rules and the audit
  log all apply with no change, and a key can never reach a workspace or a role its owner does not have. The
  effective role is the lower of the key's scope and the member's role **read at request time**, so demoting or
  removing the member narrows or kills the key immediately.
- **Scopes are `read` and `write` only, and no key can approve.** Approval moves a row to APPROVED, which
  CLAUDE.md §7.7 reserves for a user action, so approve and confirm routes refuse keys whatever the owner's role.
- **Three tiers of limiting (PF-084):** the per-run AI budget stays as it is (ADR-035); the expensive routes
  (upload, export, generate, writes, reads) get fixed-window counters in Postgres keyed by principal and route
  class; unauthenticated sign-in paths get a per-IP guard in middleware. Every 429 gains a `Retry-After` header,
  which none sets today.
**Why:** the pipeline will be driven by things that are not a browser — the Jira sync listed under "Later", CI
smoke tests, the owner's own scripts — and a public URL with open magic-link signup in front of paid AI runs is
worth metering before the link is shared.
**Consequences:** an API key is exactly as powerful as its owner, so a leaked owner key is serious: hence
mandatory expiry, a visible last-used time, one-click revoke, and no approval rights. Postgres counters cost one
round trip, on the metered routes only. The per-IP guard and the live-view cap are per-instance and so
approximate; they are speed bumps, and the Postgres counters are the real control. If a service ever genuinely
needs rights no member has, this decision is the thing to revisit — that is the point where real service
principals and their policies become worth the cost.

#### ADR-036 follow-up (PF-083, 2026-11-23) — what the build changed

Four things came out of implementing this decision, all recorded here because the ADR as written was
wrong about one of them.

**The role ceiling alone cannot hold a `read` key to reads.** ADR-036 said the effective role would be
the lower of the key's scope and the member's role, and left enforcement to `requireRole`. That does
not work: member-level writes — adding a source, editing a draft, answering a question — deliberately
have **no** `requireRole` at all, because ADR-014 and ADR-028 let developers and QA do exactly those
things. A `read` key would have been free to write every one of them. So enforcement is by HTTP method
instead: `requestSurface(pathname, method)` in `src/lib/auth-gate.ts` classifies every request as
`page`, `api-read` or `api-write`; `proxy.ts` stamps it into `x-pf-surface`, overwriting whatever the
client sent; and `src/lib/request-key.ts` honours a key only on an `api-*` surface, failing closed when
the header is missing or unexpected. `effectiveRole` stays as a second layer, so a `read` key also acts
as the weakest role and a `write` key never exceeds its owner's.

This made `proxy.ts`'s matcher load-bearing. Its exclusion of paths ending in an image extension let
`/dashboard/projects/<id>.png` reach a page handler with no proxy at all — and therefore with a
client-supplied surface header, and without the cross-site-write check or the sign-in gate, which had
been true before PF-083 and unnoticed. `/api/:path*` and `/dashboard/:path*` are now their own matcher
entries.

**A safe method may still append an audit row, and that is allowed.** `GET` on the PRD markdown, backlog
markdown and traceability CSV routes calls `recordExport`, which inserts one `audit_logs` row. These
stay `api-read` rather than being reclassified as writes. Exporting is a read, and a `read` key that
cannot export defeats the two cases this decision exists for (CI pulling data, the Jira sync). The rule's
purpose is that a key cannot change *domain* state; an append-only row recording that a read happened is
provenance of the read. Suppressing the row instead would be worse, because an export is exactly the
event worth tracing. Checked under real RLS: of every public table only `audit_logs` changes, and a
`read` key's insert succeeds despite acting as the weakest role. Anything beyond an audit row on a safe
method is a defect, not a precedent.

**Six paths write `APPROVED`, not five.** Besides `approvePrd`, `approveStory`, `approveReadyStories`,
`confirmRequirements` and `approveChange`, the epic rollup `refreshEpics` sets an epic to `APPROVED`, and
`rejectStory` calls it — so rejecting an epic's last unapproved story would have approved that epic with
no human action. It was missed at first because the status is computed into a variable rather than
written as a literal, so a grep for `status: "APPROVED"` could not see it. The guard is in two places:
an atomic pre-check in `rejectStory` before anything is written or audited, and a backstop in
`refreshEpics`.

**Two smaller points.** The verify path reads `workspaceRepository` directly rather than calling
`ensureWorkspace`, which creates a workspace for a user who has none — a key must never create one, and
a missing membership is how a removed member's key stops working. And `expires_at` is mandatory, capped
by the table at 366 days, defaulted by the service to 90; the service validates the window itself so a
bad date is a `VALIDATION_ERROR` rather than a raw Postgres `23514` the error layer cannot map. The
session a key produces is named `API key <prefix>`, because the type that carries the hash deliberately
omits the key's name and the prefix is the log-correlation handle anyway.

**Final review: what a refused key is told, and first use.** Before the secret matches (malformed, unknown
prefix, wrong secret) a key gets one byte-identical `401 Invalid API key`, so someone holding nothing
cannot enumerate prefixes or probe the compare. After it matches the caller has proved they hold the key,
so revoked, expired and removed-member each say so ("This API key was revoked.", "...expired on
YYYY-MM-DD.", "The member this key belongs to is no longer in this workspace."), still `UNAUTHORIZED`;
this is the same reasoning that already gives a read key on a write a distinguishable 403, and it fixes the
likeliest real failure, a key hitting its 90-day expiry. Reads are not audited, so a key's first use writes
an `api_key.first_used` entry (best-effort, through the key's own context, never failing the request);
`last_used_at` alone is overwritten by the next use. Two first uses racing may each write one entry.


**Follow-up — the Jira sync on a `read` key (PF-087, 2026-11-29):** ADR-036 names the Jira sync as a motivating case
for keys, but the export was `POST /api/projects/:id/exports/jira`, and since enforcement is by HTTP method, a POST
demands `write` — over-privileged for something that reads data and changes none. Two ways out: exempt that path from
the method rule, or add a GET form. **Chosen: a GET form** (`?format=&target=&includeTasks=&subtaskType=`), with the
POST left alone for the export page's form. The method rule is the one invariant all enforcement rests on, including
on routes with no role check of their own; a path-based exemption would weaken it everywhere to save one route some
duplication. The GET needed no new exemption — generating an export only appends an audit row, which is the exception
already documented in `src/lib/auth-gate.ts` and already used by the PRD and backlog Markdown and traceability CSV
routes. Query values are strings, so `JiraExportQuery` converts before validating and accepts only `true`/`false` for
`includeTasks`: a value it doesn't recognise is a 400 naming the field, never a silent default. `rateBucket` matches
the export paths by path and not by method, so the GET inherits the `export` limit automatically.

### ADR-037 — HTTP rate limits: Postgres counters, written by nobody the limit applies to (PF-084)
**Status:** ACCEPTED · 2026-11-23 · decided by Claude acting as PM, at the user's request ("if your system
could get hammered by bots or abuse, mention rate limiting")
**Decision:**
- **Fixed-window counters in `rate_limit_hits`**, keyed by principal and bucket. A principal is
  `user:<uuid>` for a cookie session and `key:<uuid>` for an API key; buckets are `upload` (10/min),
  `export` (20), `generate` (12), `write` (60) and `read` (240), each overridable by env. Postgres rather
  than memory because Vercel runs many instances, and rather than Redis because ADR-035 already proved the
  database-counter pattern for the AI budget and this adds no dependency.
- **The table is written only through `adminDb()`, every privilege is revoked from `authenticated` and
  `anon`, and RLS is on with no policies at all.** The obvious design — write the counter as the acting
  user under RLS — defeats itself: anyone who can write their own counter row can delete it and reset
  their own limit. Admin-only writes remove the attack instead of policing it.
- **Increment and test in one statement** (`insert … on conflict … do update set hits = hits + 1
  returning hits`). A read-then-write lets two concurrent requests both read 9, both find themselves under
  a limit of 10, and both proceed. Proved: 25 concurrent calls, exactly 10 allowed, `hits` 25.
- **Only `/api/*` is metered; a page render never is.** ADR-023 took page loads from 2–7 s down to
  86–226 ms, and a counter round trip on every render would spend that back. The abuse surface is scripts
  and keys, which already pay a verification lookup.
- **A key meters as itself, not as its owner**, so a runaway script cannot exhaust the human's allowance.
  The same reasoning re-keyed the live-view cap, which stays an in-memory *concurrency* cap of 5 open
  streams: a fixed-window counter counts opens per minute, so folding it in would have quietly changed
  what it means while looking like a fix.
- **The limiter fails open, loudly.** On an infrastructure failure it logs at error level and lets the
  request through. Failing closed would turn a counter outage into a total API outage; failing open costs
  little because every table the app reads lives in the same Postgres, so a counter failure usually means
  the request dies at the data layer anyway. The deliberate `RATE_LIMITED` is thrown outside the
  try/catch, so no failure path can swallow it — a caller-side catch would have disabled the limiter while
  appearing to protect it.
- **Every `RATE_LIMITED` response carries `Retry-After`.** That exposed a defect this decision created:
  the AI budget's monthly branch had no retry hint, so it inherited a default of 60 seconds while the
  budget actually resets on the 1st. A polite client would have retried every minute for weeks, each retry
  costing a usage query. It now computes the seconds to the next UTC month. **A header that lies is worse
  than no header**, because a client trusts it.
**Why:** a public URL with open sign-up in front of paid AI runs, now reachable by script through an API
key (ADR-036), is worth metering before the link is shared.
**Consequences:** the counter query carries a 2-second client-side timeout, which bounds the latency a
caller sees but does not cancel the query server-side — an abandoned one keeps its pooled connection until
the pool reclaims it, and the plausible trigger is lock contention on a single counter row, since the
upsert serialises on it by design. A pool-level `statement_timeout` on the admin client would cost nothing
per request, but that pool is shared with `db:audit` and `db:check`; filed as a follow-up rather than
changed without being able to run anything. Sign-in paths are metered per IP in middleware, which is
per-instance and therefore approximate — a speed bump in front of Supabase's own limit, not the real
control.

**The lesson worth keeping.** Redacting the field we chose did not protect the value. The fail-open log
hashed its `principal` correctly and still leaked the raw id, because the neighbouring `error: err.message`
carried it: drizzle wraps a query failure as `Failed query: <sql>\nparams: <values>`, the principal is a
bound parameter, and the logger's 300-character cut lands *after* the parameters rather than before them.
A uuid is not credential-shaped, so PF-076's masking passed it through. Hence `safeErrorMessage()` in
`src/lib/logger.ts`, which unwraps to the driver's own cause, wired into `redact()` so that passing an
error object is safe even for a caller who does not know to use it. The same shape existed in three other
places, including the catch-all in `errors.ts` that every unexpected failure reaches.

### ADR-038 — Zip bombs: measure the inflation, don't negotiate with the header (PF-088)

**Context.** The .docx guard summed the uncompressed sizes written in the zip's central directory and
refused anything over `MAX_UNPACKED_BYTES`. Those sizes are the uploader's word. A deflate entry that
declares 10 bytes and expands to gigabytes passes the sum untouched, and mammoth then inflates it.
Verified before fixing: an entry declaring 10 bytes, compressed to 211, inflating to 200 000 was
accepted by the old check.

**Rejected — arithmetic on the header.** Reading the compressed size too and summing
`max(declared, compressed)`, or refusing an implausible declared/compressed ratio, both only catch a
header that declares *less than its own compressed bytes*. An attacker just declares a believable
number under the cap — 49 MB compressed to 10 MB, inflating to 10 GB — and walks through either check.
Cheap, partial, and it would have read as protection while providing none.

**Decision.** `unpackedBytesWithin()` inflates each entry with `maxOutputLength` set to what is left of
the cap, so the decompressor itself refuses to allocate past it, and returns null on the first entry
that goes over, on a compression method a .docx never uses, or on a local header that does not line up.
The declared sum is kept in front of it as a free early exit for an obviously oversized claim.

**Cost.** A .docx is now inflated twice: once to measure, once by mammoth. Bounded by
`MAX_UPLOAD_BYTES` (10 MB in, 50 MB out), so the ceiling is small and the common case is a few
milliseconds. Paying it on every upload is the point — the cheap version is the one that does not work.

### ADR-039 — A member's display name lives on their membership row (PF-089)
**Status:** ACCEPTED · 2026-11-29 · decided by Claude while closing PF-089
**Context:** An owner or admin saw a teammate's API key as `Member 1a2b3c4d`, because nothing could turn a user id
into a name. Names live in Supabase's `auth.users`, which the `authenticated` role cannot read, so there was no
directory for `ownerLabel` to ask.
**Options considered:**
- *A column on `api_keys`.* Rejected: PF-086 had just narrowed that table's SELECT grant to a named column list, so
  this would reopen it (and the test that pins it) for a field that is not a property of a key.
- *Resolve names at read time from `auth.users` through `adminDb()`.* Rejected: that connection bypasses RLS, and
  this is a read path on a settings page. The scoping would be correct only as long as every future caller kept it
  correct by hand.
- *Let a member write their own name to their membership row.* Rejected, and worth recording why: it needs an
  `isMe` UPDATE policy, which RLS ORs with the existing `managesMember` one. RLS cannot restrict *columns*, and
  `authenticated` holds table-level UPDATE, so that policy would also let a member rewrite their own `role`. A
  privilege escalation in exchange for a badge.
- *A `profiles` table mirroring `auth.users` by trigger.* The orthodox Supabase answer, and far more machinery than
  one label needs.
**Decision:** a nullable `name` column on `workspace_members`, written from the verified session when a member is
added, plus a one-time backfill from `auth.users` in migration 0013 (a migration runs privileged; the app never
reads that schema). The existing select policy already lets a member see their teammates' rows, so the name arrives
under the policy that already governs the membership — no new policy, no new endpoint, no RLS-bypassing read, and
the column inherits the table-level grants so PF-086's column list is untouched.
**The name rides with the keys payload**, as `{ keys, members }`, rather than as a field on `ApiKey`: a key row does
not own its member's name, and `insert`/`revoke` return through `.returning()`, which cannot join. `members` carries
only the ids actually on the list, so the response is never a directory of the workspace, and a caller who sees only
their own keys skips the lookup entirely.
**Consequences:** the name is a copy, so it can go stale if a member renames — the same trade `audit_logs.actorName`
already makes deliberately, and for the same reason. `displayName` in `src/lib/session.ts` stays the single rule for
deriving it; the migration's SQL repeats that rule once, for the backfill only. A member with no name recorded —
one who has left, or whom RLS hides from the viewer — falls back to the short id.

### ADR-040 — A closed sprint is a record, not a plan (PF-055)

**Context:** closing a sprint writes `completed_points` — the measurement the whole feature exists to produce, and
the input to every later velocity suggestion. Nothing else in the planner knew a sprint could be closed, so every
path that rewrites the plan rewrote history with it: `planProjectSprints` rebuilds *all* items from the planner's
placements, `moveStoryToSprint` moves a story anywhere, and the board flagged closed sprints for being over
capacity. The recorded number would then describe a set of stories that had since moved away, with nothing
anywhere saying so.

**Options:**

- *Recompute `completedPoints` from the sprint's current contents.* Then closing records nothing: the number would
  follow whatever the plan looked like later, so a re-plan after the sprint ended would rewrite what the team
  delivered.
- *Snapshot each close into a separate table.* Honest, and the orthodox answer, but it duplicates rows nothing
  would ever reconcile, and the live board would still show history being shuffled.
- *Make closed sprints immutable.* Chosen.

**Decision:** a closed sprint takes nothing new and gives nothing up. `planSprints` gains `closed` (never allocate
into these) and `delivered` (code → its closed sprint). Delivered stories are placed there and count as placed, so a
story that depends on one is still free to plan, and a pin naming a closed sprint is **not** honoured — it is
planned into an open sprint instead. A re-plan carries closed rows over verbatim, positions and reasons included.
`moveStoryToSprint` refuses when either end is closed: taking a story out would contradict the points that sprint
recorded, and putting one in would claim work the team never did. The board stops warning about closed sprints,
which only ever asked the team to fix a sprint that was already over.

**The velocity rule is one pure function**, `velocityFor(sprints, teamSize, sprintLengthDays)`, which the board
computes from rows it has already loaded and `velocitySuggestion` delegates to. It previously lived only inside
`velocitySuggestion`, which nothing imported — so the UI showed the starting guess for ever, however many sprints
had been closed. One function, two callers, no second query.

**Nothing is ticked by default in the close panel.** Delivery is not a status this app tracks — DRAFT / APPROVED /
REJECTED is about authorship — so the PM's ticks are the only evidence velocity is ever built from. A default of
"all done" would inflate the measurement the first time anyone closed a sprint in a hurry, and an inflated velocity
is worse than the guess it replaced, because it looks earned.

**Consequences:** a mistaken close cannot be undone through the UI. There is no re-open, and adding one means
deciding what happens to the stories already carried away, so it waits until someone asks for it. Capacity and goal
edits stop working on a closed sprint, which is the point. A closed sprint still occupies its place in the calendar
forecast — that span is wall-clock, and a sprint that happened is part of it.

### ADR-041 — The close-out's guard travels with its write (PF-091)

**Context:** `closeSprint` read the sprint, checked `closedAt`, loaded the backlog and the plan,
worked out what was finished and what carried over, and then wrote the whole plan back through
`replacePlan`. The check and the write were separate transactions, and the write replaces *every*
sprint and placement in the project. Attacking it showed what that costs: two closes of the same
sprint both passed the guard and both wrote, so the surviving row carried call B's
`completed_points` while a story call A had recorded as delivered had been carried out to the next
sprint. Two closes of *different* sprints in one project were worse — neither guard fired at all,
and the later write simply discarded the earlier close. The sprint's contents matched neither call,
and nothing anywhere said so. `completed_points` is the only input to measured velocity, so a
corrupted close quietly corrupts every forecast after it.

**Options:**

- *Take the check into the service and hold a lock there.* The service layer has no lock to hold
  that both backends share, and inventing one in `src/lib` would put transaction semantics outside
  the repository, which is the one place allowed to know them.
- *Write only the rows that changed, instead of the whole plan.* A smaller blast radius, and the
  honest long-term answer, but it rewrites how every plan write works — `replacePlan` and the
  planner both assume the plan is replaced wholesale — to fix a bug in one of them.
- *Carry the precondition into the write.* Chosen.

**Decision:** `replacePlanOnClose(scope, projectId, guard, sprints, items)` applies the plan only if
`guard.sprintId` is still open **and** exactly `guard.expectClosed` sprints are closed, returning
false otherwise. `closeSprint` reads that expected set from the same snapshot it computed from, so
anything that closed in between is detected, not overwritten. The demo store re-checks inside
`transact`, which is serialised on one queue; Postgres takes the same project row lock `moveStory`
already takes, then re-reads before deleting. A caller that loses gets a 409 naming the reason
rather than a silent half-write.

**Two smaller findings from the same pass, fixed with it.** The validation error named every code
that was not in the sprint, so 10 000 codes produced an 89 KB message — an attacker-chosen request
size amplified into the response. `doneStoryCodes` is now capped at 500 (a sprint holds tens) and
the message names ten and counts the rest. And `measuredVelocity` clamped its average up to 1, so a
sprint that delivered nothing reported a *measured* velocity of one point, which would then become
the capacity of every sprint planned afterwards and admit nothing. It now returns the true average,
zero included, and `velocityFor` treats a window that delivered nothing as no measurement at all and
keeps ADR-017's starting rule. Zero is an honest measurement of delivery and a useless estimate of
capacity; the two are not the same number.

**Consequences:** closing is now a compare-and-set, so a client that holds a stale board gets a
conflict instead of a merge — correct, and the board reloads on the error. The guard compares the
*set* of closed sprints, so any concurrent close in the project loses, not only one touching the
same sprint; that is stricter than strictly necessary and is the safe direction. The Postgres
implementation has not been executed: `tests/integration/sprints/close-out-attacks.test.ts` runs on
the demo store, and the pg path is checked by types and by the lock it borrows, which is why
PF-060's E2E pass still matters.

### ADR-042 — A key may do the work; a person makes the decision (PF-095)

**Context:** PF-083 gave the app API keys, and `refuseApiKeyApproval` keeps a key out of the four
gates: confirming requirements, approving a PRD, approving stories, approving a change request. The
impact module's *follow-up* steps were never given the same guard. `markReviewed` clears the "Needs
review" flag a requirement change raises on a story or the PRD, and a `write` key could call it
through `POST /api/changes/:id/reviews` — `currentContext()` hands the route a key context whenever
the header is present. Those flags are the only thing standing between a requirement that moved and
a sprint that still contains the story built from the old one, and the entry a key wrote recorded
`reviewedBy` with the key's own name, so the audit trail read as though a person had signed off.

**Decision:** `markReviewed` refuses a key. Marking an item reviewed is not bookkeeping about the
work — it *is* the confirmation that a person looked, which is what the guard's own message
already claimed ("API keys can't approve or confirm; a person must do this").

**`discardChange` refuses a key too**, and this half is a judgement call rather than a plain bug
fix. Approving and discarding are the two halves of one decision on a change request. Guarding only
approval would let a key make a proposed change vanish before any person saw it — the same rule
defeated by the other route. A script that wants to withdraw its own proposal can be given one; a
blanket ability to discard anyone's cannot.

**What a key may still do:** propose a change. That only creates work for a person, which is the
point of having keys at all, and the test for this holds that line explicitly so a later tightening
has to be deliberate.

**Consequences:** a service-to-service integration that cleared review flags as part of a sync will
now get a 403, which is the correct break — that integration was signing off on a human's behalf.
Nothing else about keys changes, and `proposeChange` is untouched.

### ADR-043 — Duplicate detection waits for embeddings; the deterministic version measured too close to call (PF-099)

**Context:** duplicate-story detection is planned with pgvector embeddings and parked under "Later".
This environment cannot install pgvector or spend embedding calls, and the repo's own philosophy is
rules-first (the QA module: "rules first, model only if needed"), so the cheap half was worth
trying: two stories written from one requirement in different words should share most of their
vocabulary. It was built, measured against the demo project, and **not shipped**.

**What the measurements said**, scoring token-set overlap over title + iWant + soThat:

- Plain overlap scored **US-004 "View transactions" against US-005 "Filter transactions" at 0.75** —
  two genuinely different stories, the highest pair in the project.
- Weighting each term by how rare it is in the project (so "transaction" in a transaction dashboard
  counts for little) brought that pair down to **0.60** — still above any threshold that would catch
  anything.
- A planted near-duplicate, "Export reports" beside the existing "Download reports" and sharing its
  requirement, scored **below 0.25 and was missed entirely**.
- On titles alone the ranking came out right — the planted pair first — but with a margin of
  **0.25 against 0.18**. Nothing can be thresholded reliably on 0.07.

**Why, and it is not a tuning problem.** The generated stories reuse phrasing: US-004 and US-005
have byte-identical `soThat` text ("I can find what I need without scrolling through everything").
Full-text overlap therefore measures the generator's boilerplate rather than the story's meaning.
Meanwhile a real paraphrase — "download" against "export" — shares no tokens at all. Those two
failures pull in opposite directions, so no threshold, weighting or stopword list fixes both: one is
the absence of meaning in shared words, the other the absence of shared words in the same meaning.
That gap is precisely what an embedding closes.

**Decision:** no token-based duplicate detector ships. The feature stays Later and waits for
embeddings, which the original plan chose correctly. The code was deleted rather than left behind a
flag — dead code in this repo has already cost us once (`velocitySuggestion` in PF-055 was dead, so
nobody noticed the UI never used it).

**If something is wanted before embeddings arrive**, the two honest options are narrow ones: flag
only stories whose titles match after normalisation, which is precise and nearly useless; or show a
"most similar stories" list with no duplicate claim attached, leaving the judgement entirely with
the reader. Neither should be called duplicate detection.

**Consequences:** this ADR is the whole artifact. Anyone tempted by the cheap version can read the
numbers here instead of rebuilding it.

### ADR-044 — The Jira export's problem is the field mapping, not the file (PF-050, PF-054)

**Context:** the Jira CSV export was built, checked against Atlassian's documented rules by
`tests/helpers/jira-csv-check.ts`, and shipped unverified for eleven days because nobody had imported
it into a real Jira. PF-054 added a two-step split on the premise that a single file cannot link
stories to epics. On 30 Nov the export was finally imported into a company-managed Jira Cloud test
project.

**What happened:** Jira's validator read the file (`Validation passed`, 29 rows) and imported all 29
work items with no errors. Descriptions, acceptance criteria, the `Source: …` trace line, labels,
priorities and story points all survived, and our seconds map onto Jira's **Original Estimate (in
seconds)** — 21600 arrived as `6h`. **But the import was flat**: no epic→story or story→sub-task
links anywhere.

**The cause was the field mapping, not the export — and not even the guide.** I had mapped Parent to
Jira's `Parent ID`. `components/exports/import-guide.tsx` already said `Parent → Parent`; I deviated
from our own instructions. Jira offers both names and accepts either without complaint, and only one
builds anything. Re-run with `Work item Id`, `Parent` and `Work type`, a 3-row probe produced epic →
story → sub-task correctly. Two field names in the guide were stale — Jira now calls them `Work item
Id` and `Work type` — and are fixed, but its substance was right.

**Decision:** the export is correct as it stands and needs no change to its columns. The guide now
names the current field names and warns that `Parent ID` and `Issue ID` are accepted and link
nothing. The better fix, when someone wants it, is the configuration file the wizard offers to save:
shipped beside the CSV, the mapping arrives with the file instead of as instructions a person has to
follow correctly — which, as this ADR records, I did not.

**PF-054's split stays, as a fallback rather than the default.** Its premise holds for other sites
and for team-managed projects, where the link cannot be made by CSV at all, and JRACLOUD-92272 is
still open. But on a company-managed project with the right mapping, one file does the whole job, so
documenting the split as the normal route would hand every user two requests to solve a problem most
of them do not have.

**Consequences:** PF-050 closes. The export's own help text and `docs/` should carry the three
mappings. Nobody should conclude from an earlier flat import that Jira drops parents — that was a
mis-mapping, and this ADR exists so the next person reads the cause rather than repeating it.

### ADR-045 — Untrusted text carries no delimiter we use, not only its own (PF-100)

**Context:** §7.8 says uploaded documents are untrusted data, wrapped in clearly delimited blocks. The wrapping was
there, but each block escaped only its own closing tag, and the fields printed above the blocks — project name,
domain, audience, a source's file name, the Gate 1 rejects — were not wrapped at all. Five attacks landed: a project
name with a line break added lines at the top level, where a line reads as the product talking; a file name closed
its own tag and opened a second `<source>`; a clarifying question ended `<answers>` early; a story title forged a
`<note>` the reviewer never wrote. A unit test asserted the last one was fine ("leaves an unrelated tag alone").

**Decision:** one escape list for the whole product. `escapeUntrusted` neutralises **every** delimiter in
`BLOCK_NAMES`, whichever block the text sits in, so no untrusted string can name a block at all. Two more helpers
cover the places a block cannot reach: `attr` for a value inside a tag's attribute (quotes, angle brackets and line
breaks are what end an attribute, so they go), and `headerValue` for a bare line above the blocks (it folds the
value onto one line). The discovery stage's private copy of the escape is gone; there is one implementation.

**Why not wrap the header fields in a block instead:** that is the tidier shape, but it changes what every stage
sends for ordinary input, so all six prompts would go to v2 and the evals would have to be re-run to mean anything.
Folding a value onto one line leaves benign input rendering byte for byte as before — pinned by a test — so the
prompts stay at v1 and the eval history stays comparable. The cost is that a hostile name is still *shown*; it just
cannot own a line or forge a tag. It is the project's name, so showing it is correct.

**Consequences:** `BLOCK_NAMES` is now load-bearing — a new delimiter that is not added to it is unescaped
everywhere. The list and the stages sit in one file for that reason. Text that legitimately mentions one of these
words in angle brackets renders as `<\note>`; no fixture does.

### ADR-046 — A row no person wrote must name the run that wrote it (PF-103)

**Context:** §7.3 lists `agent_run_id` among the columns every generated row carries, and the services always set
it. The column is nullable, correctly — a row a person added by hand has no run — but nothing stated the other
half, so the database accepted `origin = 'ai'` with no run at all. Rule 3 was a habit of the service layer, not an
invariant: the next write path to forget it, a bulk import or a repair script, would leave rows that nothing can
trace back to the run that produced them. The attack that found it is an insert any member of the workspace is
allowed to make; only the provenance is wrong.

**Decision:** six identical check constraints, one per table carrying both columns (`epics`, `stories`,
`acceptance_criteria`, `technical_tasks`, `requirements`, `prds`): `origin = 'human' or agent_run_id is not null`.
`ai_edited` is deliberately on the strict side of that line — a person editing an AI row does not erase where it
came from, and keeping the run is what lets the origin metrics tell "taken as it was" from "needed work" (PF-097).

**Why a check and not a trigger:** a check is declarative, costs nothing on read, and appears in the catalogue
beside the rules each table already states, which is where the next person looks. Migration 0014 is hand-written
because drizzle-kit cannot run in this environment; the snapshot was edited to match and diffed against its
predecessor to confirm the only change is those six check sets.

**Consequences:** a path that genuinely needs to write an AI row before its run exists would now fail, loudly,
rather than writing an untraceable row — that is the intent, and no path in the product does it: all 132 database
tests pass unchanged. What the database still cannot state is that `requirement_codes` name requirements that
exist in the same project; those are free text, checked only for being non-empty (`cardinality >= 1`), and the
service remains the only thing that checks they resolve. Worth a trigger or a join table if that ever bites.

### ADR-047 — The idempotency key is reserved before the work, not recorded after it (PF-104)

**Context:** `withIdempotency` read the key, did the work, then saved the record. The request that window exists
for is the one most likely to arrive twice — a second click on Generate — and two clicks landing together both
read "no record" and both generate. `runStage` already refuses a stage that is *already running* for a project
(ADR-027), so with a slow model the second request usually fails with CONFLICT rather than double-spending; but
with a quick stage, or a second instance, a second run really happens. Either way the documented contract — a
repeated key returns the first result instead of starting a second run — did not hold.

**Decision:** for work whose result id can be chosen up front — a single agent run — `withReservedIdempotency`
reserves the key first, carrying the id the run will be created with, so the primary key on
`(workspace_id, operation, key)` decides the race instead of the clock. The loser reads the winner's record and
gets the winner's run back, in flight or finished: the page follows a run's progress anyway, so a second click
becomes invisible rather than an error. It waits briefly for the row to appear, because the winner reserves
before it inserts; if it never appears the winner died in that gap, and the loser finishes the job under the id
already on record, so the key keeps the promise it made.

**All four callers, in the end (PF-105):** the first reading was that the backlog pipeline and change proposals
needed a record with no result yet — a nullable `result_id` and a migration — because neither can name its id
before doing the work. That was wrong, and checking cost less than building it would have: a change row already
takes a caller-supplied `id`, and the pipeline can reserve one run id per stage it *may* run, since `load`
already drops ids with no row behind them. `makeId` lets a caller say how its reservation id is built; the
pipeline joins three. The pipeline's `load` returns null until a run exists, because "nothing yet" and "nothing
to do" must not look alike to a caller that is waiting.

**The loser's fallback (added on a cold re-read, same day):** waiting one second for the winner's run to
appear is right when the winner is quick and wrong when it is not — and a real database makes it not, because a
stage loads its context before it inserts its run. Falling through to do the work under the winner's id then
hits the primary key and surfaces a raw database error, which is *worse* than the CONFLICT the caller used to
get. So that path now catches the collision, waits once more for the winner's run, and replays it; the original
error is only rethrown if no run ever appears. The race working is not an error worth showing anyone.

**Also:** the in-memory store now refuses a duplicate `agent_runs.id`, which the primary key has always refused
in Postgres. Without that, a race the database would stop passed its tests on the memory driver — the store has
to be as strict as the thing it stands in for, or testing against it proves less than it appears to.

### ADR-048 — Unknown keys at the export boundary are rejected, not stripped (PF-109)

**Context:** zod's `z.object` strips keys it does not know. `tests/integration/exports/jira-csv-attacks.test.ts`
asked the export for `step: "stories"`, which `JIRA_STEPS` has never contained, and passed anyway: before PF-054
the schema had no `step` and no `epicKeys` at all, so zod dropped both, the export ran with no epic keys, and the
test's two negative assertions held because nothing reached a cell. PF-054 made `step` an enum and the silence
turned into a failure, which is how it was finally noticed. The same silence applies in production: a client
sending `epicKey` for `epicKeys` gets an export that quietly ignores the keys it asked to use.

**Decision:** `JiraExportOptions` is a `z.strictObject`, so an unknown key is a 400 with the field named rather
than a successful export that did something else. `JiraExportQuery` stays lenient on its own object, so junk
query parameters (`utm_source` and friends) are still ignored; its transform emits only keys that
`JiraExportOptions` declares, so piping it into the strict schema is safe, and the GET and POST forms still
return byte-identical files.

**Consequences:** a caller sending a field this schema does not declare now gets a 400 where it used to get a
file. `components/exports/export-view.tsx` sends exactly `format`, `target`, `includeTasks` and `subtaskType`,
so the UI is unaffected. The other thirteen `parseOrThrow` sites at the request boundary still strip; PF-109
records that, because each one needs its own check that no caller leans on a key being dropped.

### ADR-049 — An idempotency record records when its work finished (PF-110)

**Context:** `idempotentPipeline` reserves three run ids under one key and replays whatever runs exist for
them. `runPipeline` legitimately returns one, two or three runs — it stops at the first failed run and skips
stages with nothing pending — so a short list was ambiguous: the pipeline had either finished early or not
reached the next stage yet. The replay could not tell, so it handed back whatever existed, and a double-click
was told about fewer runs than were coming. CI caught it twice, with one of three runs and then two of three.
ADR-027 had made these records immutable, which is what left no way to say "this one is finished".

**Decision:** `idempotency_records` gains a nullable `completed_at`, set by whoever ran the work once it
returns. A replay trusts a short list only when the marker is set; until then it waits, and after about two
seconds it answers with the runs that exist, which is what it did before — so the change can delay a duplicate
request slightly but can never fail one that used to succeed.

This is the narrowest possible exception to ADR-027: a **column** grant on `completed_at` alone, so
`result_id` stays unwritable, and an update policy that only lets the member who created the record set it. A
member who could mark someone else's record finished early would cause exactly the partial replay this
column exists to prevent, which is why the policy checks `created_by` rather than membership alone.
`rls-writes` proves all three: the creator can, another member cannot, and `result_id` still refuses.

**Consequences:** a long pipeline can still hand a duplicate request a short list once the wait is spent —
the marker makes a *finished* pipeline trustworthy, not a running one visible. Following a stage by id before
its row exists would close that gap and needs no column; it was the other option considered, and it changes a
type the UI reads. Rejected for now as the larger change. The wait is marked `shortcut:` in the code.

### ADR-050 — A renumbered migration is repaired in the journal, not by renumbering again (PF-111)

**Context:** `db:migrate` decides what is pending purely by timestamp: each journal entry's `when` against
the newest `created_at` in `drizzle.__drizzle_migrations`. Resolving PR #23 renumbered the sprint close-out
migration from 0014 to 0015, which gave it a new `when`. The database had already applied it under the old
number and recorded `1795250000000`, a timestamp the new journal no longer contained. Two things followed.
The renamed 0015 looked pending and failed with "column closed_at already exists". Worse, the real
`0014_origin_has_run` carried an *earlier* `when`, so the rule counted it as applied — and it never ran.
`db:state` found its six provenance checks missing from production while the journal claimed them present:
CLAUDE.md §7.3 was a habit rather than an invariant, exactly as that migration's own comment warned.

**Decision:** correct the journal to match what the database actually recorded, rather than renumbering again
or rewriting applied SQL. The close-out migration's `when` becomes `1795250000000` — the timestamp of the row
that really is its record — and `0014_origin_has_run` moves to `1795250000001`, just past it, so it becomes
pending and finally applies. Its `when` now sits after 0015's, which is not a mistake: that is the order the
two were really applied in, and the snapshot chain is held by `prevId`, not by these timestamps.

**Decision, the part that matters next time:** `db:migrate` now refuses to apply anything when the database
records a timestamp the journal does not contain, and says to run `db:state`. That stray record is the
fingerprint of this fault and the only early warning available, since the dangerous half is silent — a
migration that looks applied because something newer was recorded first. `db:state` reports both sides,
including whether the objects each migration should have left behind are actually there.

**Consequences:** renumbering a migration is now a two-part change: the file and its journal timestamp. A
migration must still never be renumbered once applied anywhere other than a developer's own database, because
the repair needs the old timestamp, and only the record carries it.

#### Follow-up, 13 December 2026 (PF-127)

It happened again, and the second time was mine. Restoring Drizzle's files from the merge base rebuilt
`_journal.json` and appended 0018 with a fresh timestamp — hours after 0018 had already been applied to the
owner's database. `db:migrate` refused on the next run with "records 1 migration(s) this journal does not
contain", which is the guard this ADR added doing exactly its job, but at deploy time rather than commit time.

**The rule, stated plainly: once a migration has been applied anywhere, its `when` is immutable.** Drizzle
decides what is pending purely by timestamp, so editing the `when` of an applied migration makes the database
hold a record the journal cannot explain. Restoring a generated file is not exempt — the journal is the one
file in `meta/` that carries history rather than schema.

`tests/unit/db/journal-timestamps.test.ts` now pins every entry's `when` by tag. Adding a migration adds a
line to it; changing a line that is already there is the mistake, and the test says so before a commit lands.
The repair that this ADR describes is encoded there too, as the one deliberate exception: 0014 sits one
millisecond above 0015 so that it still read as pending.

### ADR-051 — The provenance checks go on NOT VALID, and are validated separately (PF-112)

**Context:** `0014_origin_has_run` adds the six checks that make CLAUDE.md §7.3 an invariant rather than a
habit. It never reached production, because the journal counted it as applied (ADR-050), and in the time
since, rows accumulated that break it: `db:state` counts 12, and the migration refused on `requirements` with
23514. So the rule was unenforced long enough to create the very rows that now block enforcing it.

**Decision:** add all six `NOT VALID`, as `0005` did with its foreign keys. Postgres then enforces the check
on every insert and update from the moment it exists and does not scan what is already there. The invariant
starts holding for all new writes today; the 12 legacy rows are a separate, informed decision under PF-112,
which ends in `VALIDATE CONSTRAINT`. `provenance.test.ts` still refuses an `ai` or `ai_edited` row with no
run, which is the proof that `NOT VALID` costs nothing for new writes.

The alternative was to fix the rows inside this migration. Rejected: every available fix states something
untrue. Backfilling `agent_run_id` from the project's current discovery run attributes a row to a run that
may not have written it; setting `origin = 'human'` claims a person wrote it. A migration is the wrong place
to guess at provenance, which is the one thing these columns exist to record honestly.

**Consequences:** between now and PF-112 the constraint is trusted for new rows and silent about old ones, so
`db:state`'s per-table breakdown is the measure of the remaining debt. Drizzle does not model `NOT VALID`, so
the snapshot is unchanged and `db:generate` reports nothing pending; `VALIDATE CONSTRAINT` will likewise need
no snapshot change.

### ADR-052 — The AI-vs-human metric reads every version, and a change request counts as a human edit (PF-120)

**Status:** accepted · 11 December 2026

`getOriginMetrics` was handing `tally` the result of `requirementRepository.listByProject`, which returns
only the current version of each requirement. `tally` is built to fold versions by code, and two of its four
counting rules depend on seeing all of them: who proposed an artifact is the origin of its **first** version,
and an artifact counts as approved if **any** version reached APPROVED. On current-only rows, `ordered[0]` is
the latest version, so both rules read the wrong row.

What made it a reporting error rather than a latent one: an approved change request writes its new
requirement version with `origin: "human"` (`impact/decide.ts`). So an AI-proposed requirement that a person
later refined — the single most interesting case for a metric about what people do with the AI's output —
counted as human-written and left the AI denominator entirely. The file's own comment forbids exactly this:
"it must not quietly leave the denominator — that would flatter the rate exactly where the AI needed the most
help." Stories were never affected: `backlogRepository.load` returns every story row.

The fix is `listVersions`, plus a second line. With all versions visible, `edited` had to recognise both ways
a person changes the AI's work: an in-place edit of a draft, which rewrites the row as `ai_edited` without
opening a version, and a later version they wrote themselves, which a change request records as `human`.
Reading only later versions would have broken the first case, which is why `tally` has a unit test for it.

The alternative was to leave the read alone and have `decide.ts` write `ai_edited` instead of `human`. Rejected:
that version really is a person's text, approved by a person, and the origin column exists to say so. The
metric's job is to interpret those rows, not to have them bent to suit it.

**Consequences:** the approval rate, `humanShare` and the kind breakdown all change on any project that has
decided a change request — the AI denominator grows and `humanShare` falls. Both numbers were wrong before;
no stored data changes, since this is a read. `aiTakenAsIs` is now narrower, which is the point: it means the
team accepted the AI's text untouched.

### ADR-053 — In production the demo engine must be asked for, never fallen back to (PF-123)

**Status:** accepted · 11 December 2026

ADR-011 made the presence of `OPENAI_API_KEY` the switch between the real model and the demo engine. That is
the right default for development, where it means the app runs with no setup at all. In a deployment it has a
failure mode: a key that is missing, misspelled, or set in the wrong Vercel environment reads as "no key",
and the demo engine answers instead. Its output is not visibly fake — invented requirements carrying
evidence labels and source quotes, which is exactly what the product claims to derive from the customer's own
brief. Nothing on the page, and nothing in the response, says which engine produced it.

So `getLLMClient` now refuses when `NODE_ENV === "production"` and there is no key, unless `AI_PROVIDER=demo`
says the demo engine is wanted. The request fails with a 500 and "The AI service isn't configured"; the
operator's fix goes to the log, not to the user, since the user cannot act on it. Outside production nothing
changes, which is why the dev flow and every suite here are untouched.

The alternative was a startup check that refuses to boot. Rejected for now: it would take the whole app down
for a misconfiguration that only affects generation, and reading pages, exports and the audit trail of
existing work stays useful while the key is being fixed. `agent_runs.provider` already records which engine
answered each run, so the damage from before this change is auditable rather than lost.

**Consequences:** a demo deployment must set `AI_PROVIDER=demo` explicitly — `docs/DEPLOY.md` now says so, and
`OPENAI_API_KEY` has moved out of its "optional" list. `next build` runs with `NODE_ENV=production`, but no
build-time path reaches `getLLMClient` (its only caller is `runStage`, which runs per request), so a build
without a key still succeeds.

### ADR-054 — Policies and grants are cross-checked, not just snapshotted (PF-124)

**Status:** accepted · 13 December 2026

`rls-grants.test.ts` pins the table-level grants as a snapshot, which catches a migration that reopens them.
It is blind in the other direction, and its own comment says why: a column grant "is not table-level and so
does not appear below". That blindness has already cost a bug. 0017 added an UPDATE policy for
`idempotency_records.completed_at` while 0005 had revoked UPDATE on that table, so the policy promised a write
the role could not perform. Postgres reports that as a privilege error at runtime, on the one request that
needs it, and no test here saw it coming.

So the agreement between the two is now asserted from the catalogue, in both directions:

- **A grant no policy permits** is dead: the statement is allowed but RLS matches no row. It also becomes live
  the day someone adds a permissive policy, which is the quiet way a revoked privilege comes back.
- **A policy naming a command the role cannot perform** is dead the other way, and is the 0017 shape.

A `FOR ALL` policy is the table's general row filter, so it satisfies the first direction for every command and
is exempt from the second. Grants deliberately narrower than it are how this schema says "read but never
delete" (ADR-028, ADR-029, ADR-036), and that remains the pattern.

The check found two of the first kind, both already dead under RLS and both unused by any code: UPDATE on
`source_documents`, which is written once and removed whole, and DELETE on `discoveries`, which is inserted and
updated in place. Migration 0018 revokes them, so ADR-023's rule — signed-in users get "only what the policies
use" — is now true of every table rather than aspirational. Grants are not modelled by Drizzle, as ADR-051
found for `NOT VALID`, so 0018's snapshot is 0017's schema with a fresh id and the prevId chain.

The alternative was to add the missing policies instead. Rejected: nothing in the product updates a source
document or deletes a discovery row, so a policy would have been invented to justify a grant rather than the
other way round.

**Consequences:** `pnpm db:migrate` has to run for 0018, and `pnpm db:state` now probes both revokes (expect 0).
A future migration that adds a policy for a command whose grant was revoked fails this suite with the table and
command named, which is the failure 0017 should have had.

### ADR-055 — Duplicate detection is cosine over stored embeddings, not pgvector (PF-125)

**Status:** accepted · 13 December 2026

The Modules sheet has planned "story similarity with pgvector embeddings" since the beginning. Built as four
smaller decisions instead, each because of something the product actually does:

**Not pgvector.** A project compares its own approved stories against each other: tens of vectors, not
millions. An ANN index buys nothing at that size and costs a Postgres extension the owner must enable, a
column type the memory driver cannot hold, and a code path the demo and every suite here would never execute.
`stories.embedding` is a nullable `jsonb` array and the comparison is cosine in a pure module, so the same
code runs on both drivers. If a workspace ever holds enough stories for the scan to matter, the column can
become a `vector` and the pure function keeps its signature.

**Embedded at approval, not at generation.** Approved stories are the ones worth comparing — a draft is
usually a near-duplicate of the story it will replace — and an approved row is frozen (ADR-006), so its
vector never goes stale. It also means reading the traceability matrix never calls a model: the page works
with no key, which is what the demo depends on.

**Best effort, always.** `LLMClient.embed` is optional, and `embeddingsFor` swallows everything — a provider
without the method, a refused key, a timeout, PF-123's own production guard throwing. Approval is the human
action this product exists for (CLAUDE.md §7.7); nothing about it may wait on a model. A story approved
without an embedding is simply never reported as a duplicate, which is honest: nobody checked it.

**The threshold is 0.95, and it was measured.** On the demo backlog the closest pair of genuinely *different*
stories scores **0.906**, because the demo embedder is word overlap and stories in one project share most of
their vocabulary. A 0.9 default — the obvious guess, and the one first written — would have reported honest
work as duplicated, in the demo. `STORY_DUPLICATE_THRESHOLD` overrides it, and the calibration case in
`tests/integration/backlog/duplicates.test.ts` prints the number so the next person can re-measure against a
real embedding model, which separates far more widely.

Warnings are capped at five pairs plus a count. The scan is over every pair, so a backlog generated twice
yields pairs by the thousand (200 such stories is 19,900), and a gap list that long buries the blockers above
it. Severity is `warning`, never `blocker`: two similar stories may both be wanted, and the call is the PM's.

**Consequences:** `pnpm db:migrate` has to run for 0019. Embeddings cost tokens at approval — one batched call
per Gate 3 approve-all — which the run budget does not meter, since it counts generation (ADR-035); worth a
line of its own on the Cost sheet if it ever shows up. With a real provider the scan grows with the square of
a project's approved stories and the vector's width (1,536 against the demo's 64): 200 stories measured at
15 ms here, so there is room, but PF-114's nightly monitor is where that belongs.
