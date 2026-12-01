# Demo script — 4 minutes

Walked end to end on 1 Dec 2026 against demo mode; the numbers below are what it actually produced,
so you can tell a wrong run from a slow one.

```bash
AUTH_DRIVER=demo DATA_DRIVER=memory AI_PROVIDER=demo pnpm dev
```

Demo mode needs no accounts and no API key: the demo engine answers instead of a model, instantly
and deterministically. Nothing leaves the machine. State lives in memory, so restarting the server
gives you a clean slate — which is what you want between runs of this script.

> The one-line version, if someone only has a minute: *a business idea goes in, a sprint-ready
> backlog comes out, and a person has to approve at three gates before anything is treated as real.*

---

### 0 · Set up (20s) — http://localhost:3000/dashboard

**New project** → "Transaction monitoring dashboard", Fintech, Retail banking customers, team 5,
2-week sprints. The project page lists seven steps, each showing what it waits for: discovery is
open, everything else says "After Gate 1", "After Gate 2" or "After Gate 3".

*Say:* nothing here is open yet except the first step. The gates are the product.

### 1 · Discovery (60s) — Open discovery

**Use a sample brief** → **Add notes** → **Run discovery**.

Expect **12 requirements**, each with an evidence label and the sentence it came from, quoted. Two
of them contradict each other on purpose — keep records for 7 years, keep them for 2 — and one is
an open question about business accounts.

*Say:* every requirement carries a label — Explicit, Inferred, Assumption, Open question — and an
Explicit one has to quote its source word for word or it is refused before it is saved. The panel
above the sources says it plainly: notes are data, and instructions inside them are never followed.

### 2 · Clarify, and watch it feed back (45s)

Answer one question, mark one as an assumption, skip the rest. Then **Re-run with answers**.

Expect **15 requirements**: the answers became new ones. Expect a **new question** too — the second
run asks something the first did not, and Gate 1 will not open until it is resolved.

*Say:* this is the loop people actually do in a kickoff, and it is capped at three rounds so it
cannot run forever.

### 3 · Gate 1 (20s)

**Confirm requirements** → **Yes, approve 15**.

The Edit and Reject buttons disappear. Approved rows are never edited in place; an edit starts a new
version beside the old one.

### 4 · PRD and Gate 2 (40s) — Open PRD

**Generate PRD** → the draft lists every requirement by code, and the gate states its precondition:
every approved requirement is covered. **Approve PRD** → **Yes, approve version 1**.

The buttons become **Edit as version 2** and **Generate next version**.

*Say:* version 1 is frozen. Nothing can quietly change what was agreed.

### 5 · Backlog and Gate 3 (50s) — Open backlog

**Generate backlog** — three stages run: stories, criteria, tasks.

Expect **9 stories across 5 epics**, each with Given/When/Then criteria and estimated tasks, each
marked Ready. **Approve 9 ready stories** → **Yes, approve 9** → *Gate 3 passed*.

### 6 · The payoff (45s) — Traceability

Expect **100%**, with 14/14 on all five links: in the PRD, has a story, has testable criteria, has
estimated tasks, has an approved story. **9 stories · 28 criteria · 36 tasks · 187 h.**

The open question is listed as a gap and **left out of the score** — it has no story by design, and
counting it would make a finished project look unfinished.

*Say:* this is the claim the product is making. Every line of the backlog can be walked back to the
sentence in the brief that caused it.

### 7 · Sprints and export (30s)

**Open sprint plan → Plan sprints.** Expect **2 sprints, 48 points**, sprint 1 filled to exactly
**25/25** — never over capacity, never a story before one it depends on, Must before Should.

**Open export → Download CSV.** A Jira-ready file: epics, stories, sub-tasks, requirement codes as
labels. Drafts and rejected stories never leave.

---

## If something looks wrong

| What you see | What it is |
| --- | --- |
| A page sits on "Loading project…" for 10–20s the first time | Turbopack compiling that route on demand. Only in dev, only once per route. |
| Gate 1 has no Confirm button | A question is still open. Resolve it, or re-run if answers are unapplied. |
| Backlog is empty after Gate 2 | Generate it — Gate 2 only unlocks the step. |
| Different wording from the numbers above | The demo engine is deterministic, so counts should match. Different numbers mean a different brief, or a real model. |
