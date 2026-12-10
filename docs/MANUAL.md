# ProductForge AI — user manual

Turns a business idea into a sprint-ready backlog that a person has approved, where every item can be
traced back to the requirement it came from.

Nothing reaches your backlog because a model produced it. Four gates stand in the way, and each one
needs a person: an API key is refused at all four, by design (ADR-042).

---

## Before you start

You need a project, and a signed-in account with a role that may approve — Owner, Admin or PM.
Developers and QA can read everything and edit drafts, but cannot pass a gate.

| Role | Reads | Edits drafts | Passes gates |
| --- | --- | --- | --- |
| Owner, Admin, PM | yes | yes | yes |
| Developer, QA | yes | yes | no |

---

## 1. Create a project

**Projects → New project.** Fill in the name, domain, audience, team size and sprint length. Team size and
sprint length are what the sprint planner later uses for capacity, so they are worth getting roughly right.

You land on the project page, which shows each stage and what it is waiting for.

## 2. Add what you know

**Discovery.** Either **Paste notes** and press **Add notes**, or upload a file.

Accepted: `.pdf`, `.docx`, `.txt`, `.md`, `.markdown`, `.csv`, up to 10 MB, and a PDF up to 50 pages.
Files are checked by their contents rather than their name — a `.pdf` that is not a PDF is refused. The
original is never stored: only the extracted text, up to 50,000 characters, and you are told if it was cut.

In a hurry, **Use a sample brief** fills in a worked example.

## 3. Run discovery

**Run discovery.** The model reads your sources and produces:

- **requirements**, each labelled with how it knows — `EXPLICIT` (the source says so), `INFERRED` (it
  follows), `ASSUMPTION` (it filled a gap) or `OPEN_QUESTION` (it needs you)
- **clarifying questions**, where the sources conflict or a term is vague

Everything arrives as a **draft**. Nothing is approved yet.

A requirement labelled `EXPLICIT` must quote a real source. One that quotes something no source contains is
refused and the run fails rather than saving a lie about evidence.

## 4. Answer the questions

Each question takes an answer, or **Skip** it, or mark it an assumption. Skipping is a real choice: the gap
stays visible as an `ASSUMPTION` rather than disappearing.

Once you have answered any, press **Re-run with answers**. Until you do, the page says how many answers are
not applied yet, and the gate will not open.

A re-run can raise new questions of its own. That is normal — answer those too.

## 5. Gate 1 — confirm the requirements

**Confirm requirements**, then confirm in the dialog. From here the confirmed requirements are approved and
**are never edited in place**: an edit starts a new version beside the old one, so the history of what was
agreed stays intact.

Gate 1 refuses while a question is unanswered, while answers are unapplied, or if nothing would be left.

## 6. Generate the PRD, then Gate 2

**PRD → Generate PRD.** Every section cites the requirement codes it came from. You can edit any section
while it is a draft.

**Approve PRD** passes Gate 2. An approved version is immutable — to change it, press
**Edit as version 2**, which opens a new draft beside it. Gate 2 refuses a version that leaves an approved
requirement uncited, which is what keeps the PRD and the requirements honest about each other.

## 7. Generate the backlog, then Gate 3

**Backlog → Generate backlog** runs three stages in order: stories, then acceptance criteria, then technical
tasks. It refuses before Gate 2 — stories are generated from an agreed PRD, not from a draft.

You get epics, stories with priority and dependencies, Given/When/Then criteria (positive, negative and edge)
and tasks with estimates. Every story links to at least one requirement; the database refuses one that does
not.

Review them, then **Approve** the ready stories to pass Gate 3. Stories you leave behind stay drafts, which
is correct — Gate 3 approves what is ready, not everything.

## 8. Check the traceability

**Traceability** shows requirement → story → criteria → tasks, with a coverage score out of 100. A
requirement still waiting on an answer carries no score and is left out of the mean, so an unanswered
question cannot quietly drag a complete project down.

**Gaps** lists anything approved with no story behind it. Read this before you export.

## 9. Plan the sprints

**Sprints → Plan sprints.** Allocation is deterministic, not generated: priority first, then dependencies,
then capacity. A sprint never goes over its own capacity, which you can lower for a holiday without
changing the team's velocity. **Re-plan** redoes it; a story you moved by hand stays where you put it.

Closing a sprint records what was actually finished, so later velocity is measured rather than assumed.

## 10. Export to Jira

**Export → Download CSV** (or JSON). Only approved items leave: drafts and rejected stories never do.

Import it in Jira with **Parent** mapped to **Parent**, not to *Parent ID* — Jira accepts both and the wrong
one silently produces a flat list with no epic links. The import guide on the page spells this out.

If a CSV cannot carry the hierarchy on your Jira site, the two-step export writes an epics file and a
children file instead.

Export refuses with a 409 until at least one story is approved.

---

## When a requirement changes later

Propose the change under **Changes**. Approving it marks everything downstream **Needs review** — the stories,
criteria and tasks that were built on the old wording. Those flags are the only thing standing between a
superseded requirement and a sprint, so an API key cannot clear them: only a person can.

**Release notes** (`/api/projects/<id>/release-notes?format=md`) gives you what changed between the PRD
versions you approved, grouped into the spans between approvals, with anything agreed since the last
approval under *Unreleased*.

---

## What the product will not do

- Approve anything by itself. Every gate needs a person with a manager role.
- Let an API key pass a gate, clear a review flag, or decide a change request.
- Edit an approved requirement, PRD version or story in place. It makes a new version instead.
- Save model output that fails its schema or its business rules. It retries once with the errors, then marks
  the run failed and writes nothing.
- Export anything that is not approved.
- Show you a requirement with no source behind it: every generated row carries the run that produced it.
