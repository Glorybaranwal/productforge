# ProductForge AI

From idea to sprint-ready backlog in minutes — with every AI output reviewed by a human and traceable to its source.

ProductForge AI turns business ideas, meeting notes and documents into a PRD, epics, user stories, acceptance
criteria and technical tasks, linked requirement → story → criterion → task.

> Status: early development. See `docs/STATUS.md`.

![The project pipeline: seven steps, each showing what it is waiting for](docs/images/pipeline.jpg)

## Run it

**Easiest:** double-click `Start ProductForge.command` in this folder (Finder). It installs on first run and opens
http://localhost:3000/dashboard. Or from a terminal:

```bash
corepack enable && pnpm install
pnpm dev            # http://localhost:3000 — demo mode, no accounts or keys needed (ADR-011)
pnpm lint && pnpm typecheck && pnpm test
```

Demo data is saved in `.data/productforge.json`; delete it to start fresh.
Live preview (browser-only build): https://claude.ai/artifact/UAKA9Kf7A8vRiXNyGbhkWo

## How it works

Three human gates, and nothing an AI writes is treated as real until a person passes one.

```mermaid
flowchart TB
  brief["Brief, notes, PDFs"] --> disc["Discovery<br/>requirements + evidence labels"]
  disc --> g1{{"Gate 1<br/>a person confirms"}}
  g1 --> prd["PRD<br/>versioned"]
  prd --> g2{{"Gate 2<br/>a person approves a version"}}
  g2 --> backlog["Epics, stories,<br/>criteria, tasks"]
  backlog --> g3{{"Gate 3<br/>a person approves stories"}}
  g3 --> out["Traceability matrix<br/>Sprint plan<br/>Jira CSV"]

  classDef gate fill:#fdf6e3,stroke:#b58900,color:#5c4a00;
  class g1,g2,g3 gate;
```

Every generated row records where it came from — the requirement it implements, the run that wrote
it, and whether a person or the AI proposed it — so the matrix at the end can walk any task back to
the sentence in the brief that caused it.

Under the hood the rule is that each layer only talks to the next one:

```mermaid
flowchart LR
  ui["Pages and components"] --> api["Route handlers<br/>auth, roles, Zod"]
  api --> svc["Services<br/>business logic"]
  svc --> repo["Repositories"]
  repo --> db[("Postgres<br/>row-level security")]
  api --> orch["AI orchestrator"]
  orch --> llm["LLM client"]
  llm --> model(["OpenAI"])
  orch -.->|"validate, then save as drafts"| svc

  classDef server fill:#eef5ff,stroke:#4a6fa5,color:#1d3557;
  class api,svc,repo,orch,llm server;
```

The model is only ever called from the server, its output is checked against a schema *and* the
business rules before anything is written, and uploaded documents are wrapped as data that the
prompt states is never an instruction.

## What it looks like

Every requirement carries an evidence label and quotes the sentence it came from. Gate 1 freezes
them; the panel on the right records who confirmed, and when.

![Discovery: requirements with evidence labels and their source quotes, and the Gate 1 panel](docs/images/discovery.jpg)

Stories are generated from the approved PRD and linked back to the requirements they implement.
Gate 3 approves them; the coverage panel shows what is still waiting on an answer.

![Backlog: epics and stories with points and approval state, and requirement coverage](docs/images/backlog.jpg)

The matrix is the claim the product makes: every approved requirement, followed through the PRD to
its stories, criteria, tasks and approval. An open question has no story by design and is left out
of the score rather than counted as a gap.

![Traceability: a 100% score with all five links complete, and the open question listed as a gap](docs/images/traceability.jpg)

Planning is deterministic, not generated: never over a sprint's capacity, never a story before one
it depends on, Must before Should before Could.

![Sprint plan: two sprints, each filled to capacity, with per-story priority and dependencies](docs/images/sprints.jpg)

## Docs

- `docs/PRD.md` — product requirements
- `docs/ARCHITECTURE.md` — architecture, data model, API, AI pipeline
- `docs/DECISIONS.md` — architecture decision records
- `docs/BACKLOG.md` — ordered tasks with acceptance criteria
- `docs/STATUS.md` — current progress and session log
- `docs/DEMO.md` — a four-minute walkthrough, with the numbers a correct run produces
- `docs/DEPLOY.md` — the production runbook

## Working with Claude Code

`CLAUDE.md` holds the working agreement. Two commands drive each session:

- `/next` — reads status + backlog, picks the next task, plans and builds it
- `/next PF-024` — work on a specific task
- `/wrap` — runs checks, updates backlog/status/decisions, suggests a commit

## Stack

Next.js · React · TypeScript · Tailwind · shadcn/ui · Supabase (Postgres, Auth, Storage) · Zod · OpenAI Responses API ·
Vitest · Playwright · GitHub Actions · Vercel

## Checks and previews

Every pull request runs lint, typecheck, tests (including the row-level security and data-isolation tests), a
production build and a dependency audit (`.github/workflows/ci.yml`). Vercel builds a preview of each pull request in
demo mode, in Mumbai; `main` doesn't auto-deploy yet (ADR-025).
