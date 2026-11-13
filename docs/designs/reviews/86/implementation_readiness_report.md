# Stage 9: Implementation Readiness — #86

**Target:** `docs/designs/86-memory-shows-the-profile-map-kept-up-to-date.md`, DetailedRange lines 32-65 (`## Design` + `## Done when`; the doc has no separate implementation plan, so these were treated as the plan)
**Standards:** `egm-implementation-readiness` and `egm-codebase-details` → `implementation-readiness-standard.md`; `egm-style` → none
**Rounds:** 1 (review only; no resolution)

## Reviewer Status

| Reviewer                       | Status                                             |
| ------------------------------ | -------------------------------------------------- |
| `egm-implementation-readiness` | completed — FAIL (6 Blocker, 10 Major, 4 Nit)      |
| `egm-codebase-details`         | completed — not ready (5 Blocker, 11 Major, 4 Nit) |
| `egm-style`                    | completed (0 Blocker, 12 Major, 4 Nit)             |

Elephant spot-checks, all confirmed: `test/prompt-size.test.ts:19` caps `chatTools.length + skills` at 22, and today it is 4 + 18 = 22; `removeProfileFact` (`app/actions.ts:509-514`) calls `afterFactRetired` and `rankAllSearches` but not `afterFactsChanged`; `afterFactsChanged()` takes no arguments; `refreshQuestions` groups by `lower(text)` and counts `distinct m.id` (matches).

All names the design cites exist in code (`afterFactsChanged`, `afterFactRetired`, `replaces`, `ask_gaps`, `reply()`, `retrieve`, `FactRow`, the daily worker, budget code). Several claims about how they behave, and how new work plugs in, contradict the code.

## Blockers

### IR-1. Adding `map_profile` as a skill breaks the prompt-size test

- **Lens:** codebase-details (B1)
- **Scope:** line 50; `test/prompt-size.test.ts:19`, `lib/skills/index.ts:19-39`, `lib/threads/reply.ts:51, 134, 205-220`
- Every registered skill is a chat callable. 4 chat tools + 18 skills = 22, exactly the cap. `map_profile` makes 23; #85's `recall` makes 24.
- **Fix:** Decide: keep `map_profile` out of chat callables (registry change), merge or drop a callable, or raise the cap on purpose.

### IR-2. The schema is deferred in a loop between #85 and #86

- **Lens:** implementation-readiness (B1), codebase-details (B4), style
- **Scope:** lines 44-45, 63
- #86 says tables come "as #85's report settles"; #85 line 126 says "#86 decides on tables from the report". No report exists under `docs/`. No columns, keys, indexes, migration (`lib/db/migrations/0010-*.ts`, registered in `index.ts`), owning domain module, or user-edit schema. ARCHITECTURE rule 5 requires schema before logic.
- **Fix:** Write the DDL: nodes (id, kind, name, gist, spellings, stable key), edges, node↔fact, summary tree (layer, parent, text, linked nodes, built_at), user edits, build state. Name the migration and module.

### IR-3. Hook wiring breaks layering and "work runs as a task"; hooks don't see all changes

- **Lens:** implementation-readiness (B4), codebase-details (B2, B3)
- **Scope:** line 44; `lib/learning/questions.ts:39,53`, `app/actions.ts:488-514`, `lib/skills/import-document.ts:128`, `lib/skills/import-github.ts:131`, `lib/worker/tasks.ts:148`
- Calling a skill from a domain module is an upward import (rule 3); the hooks run inside server actions and import skills, so a paid call would run in the request. `afterFactsChanged()` takes no ids; `removeProfileFact` never calls it, so a hook-driven Update misses removals. `startTask` needs a `threadId`, and no thread is named for map work.
- **Fix:** Hooks set a dirty marker (or enqueue); the worker runs the update. Compute "since the last build" from `chunks.created_at` / `retired_at` / `replaces` against a stored build time, not from hook calls.

### IR-4. The retrieval rewrite is one sentence

- **Lens:** implementation-readiness (B3), codebase-details (M7)
- **Scope:** line 55; `retrieve` call sites `lib/threads/reply.ts:150` (`factsGiven = 6` at :57), `lib/skills/review-job.ts:155`, `reevaluate.ts:48`, `write.ts:120`, `interview-prep.ts:108`, `ats-check.ts:80`, `lib/tools/retrieve.ts`
- Unstated: which #85 techniques ship, `recall` and the map outline, which call sites change and to what, token caps and thresholds, the "not looked up" fallback (`reply.ts:150-157`), keeping instructions unchanged for caching (`reply.ts:158-159`), whether the `retrieve` chat tool stays, and whether the embedding/reranker switch is in.
- **Fix:** Per file: technique, signature, numeric caps, fallback. State the embedding switch in or out.

### IR-5. The build method and its budget machinery assume a result #85 hasn't produced

- **Lens:** codebase-details (B5); implementation-readiness (M1)
- **Scope:** lines 50-55, 59
- #85 measures a no-model build and a fast-tier build and may drop summaries; #86 already fixes a model-calling Update/Rebuild, budget gating, a cost prompt and a summary layer. `map_profile`'s types, tier, timeout, call name, prompts and grounding (`stated`/`ungrounded`, as #85 uses) are not given.
- **Fix:** State the chosen build method and techniques, or make these parts conditional on each outcome.

### IR-6. Edits cannot survive Rebuild without a stable identity

- **Lens:** implementation-readiness (B5); same as ZO-5, CR-5
- **Scope:** lines 45, 53, 60
- **Fix:** Define the overlay record and key, matching rule, apply order, and orphan handling — or adopt S8-6 (edits as build input).

### IR-7. Map shape left to a choice at build time; both d3 packages listed

- **Lens:** implementation-readiness (B2); style; codebase-details (N1)
- **Scope:** lines 34-40
- **Fix:** Settle the layout first or make the prototype its own phase with a recorded gate; add only the chosen package, with a pinned version.

### IR-8. No file boundary, no phases, no unit or eval test plan

- **Lens:** implementation-readiness (B6, M8, M9), codebase-details (M11)
- **Scope:** whole range
- Likely files: migration, `lib/knowledge/` or a new `lib/map/`, `lib/skills/map-profile.ts`, `lib/skills/index.ts`, `results.ts`, `brief.ts`, `components/results/index.tsx`, `components/conversation/steps.ts`, `app/memory/page.tsx`, `components/memory/*`, `app/actions.ts`, `lib/worker/daily.ts` or `schedule.ts`, `lib/threads/reply.ts`, routed skills, `package.json`, `test/*`, `evals/map_profile`, ARCHITECTURE.md, DESIGN.md. Reusable test helpers: `answerWith` mock (`test/learning.test.ts`), `test/create-database.ts`. No eval file (build step 7 requires one). Edge-case tests missing: only fact retired, merge then rebuild, empty Update makes zero calls, no budget, budget exhausted, bulk GitHub import.
- **Fix:** Give the create/modify list, phases with exit checks (schema → domain + skill + eval → hooks/worker → UI → gaps → routing → docs), and named tests.

## Major

| ID    | Lens                              | Scope                                                                                           | Finding and fix                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----- | --------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| IR-9  | codebase (M1), readiness (M2)     | line 55; `lib/worker/daily.ts:36-51`, `schedule.ts:16-42`                                       | Daily pass runs only `daily_search`. Say whether map update runs inside `runDailyIfDue` or as its own task kind with `isDue`; how failure is recorded (no retry until tomorrow today); what happens when Update now and Rebuild overlap.                                                                                                                                                                                                                                                                                                                                                                    |
| IR-10 | codebase (M2)                     | lines 52, 59; `lib/ai/generate.ts:43-50,146`, `lib/skills/daily-search.ts:45-48`, `budget.ts:5` | `generate` checks budget per call; an Update spans several calls and can stop half-built. Define the budgeted unit (`assertWithinBudget` + `budgetChecked: true`) and the map state after `BudgetReached`.                                                                                                                                                                                                                                                                                                                                                                                                  |
| IR-11 | codebase (M3), readiness (M2)     | lines 28, 59; `lib/ai/prices.ts:49-66`                                                          | Rebuild estimate has no formula; `costUsd` returns null for local models — say what the prompt shows then.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| IR-12 | codebase (M4), readiness (M3)     | lines 15, 46, 61; `questions.ts:12-23, 77-92`                                                   | `refreshQuestions` counts matches, not jobs ("14 jobs" overstates); groups exact lowercase text, so free-text requirements don't map to nodes; `questions` goes stale between refreshes; `answerQuestion(id,false)` stores no fact. Define matching, threshold, count unit, refresh trigger, the "no" outcome, and whether a yes triggers an immediate Update.                                                                                                                                                                                                                                              |
| IR-13 | codebase (M5)                     | lines 15, 61; `app/actions.ts:446-449`, `components/shell/needs-you.tsx:69-77`                  | Reuse `answerGap` and the needs-you yes/no buttons; link the "Has <requirement>…" fact to the node via the same matcher. Otherwise a second answer path (rule 2).                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| IR-14 | codebase (M6), readiness (M4, M7) | lines 16-28, 50                                                                                 | Rule 6 artefacts unnamed: `skillResult` member (`lib/skills/results.ts:222-239`), case in `components/results/index.tsx`, `brief()` case, step label. Map-edit server actions (zod inputs), domain module, tools/buttons for chat; "Ask in chat" thread kind (no node subject in `threads`); empty state replacing "Nothing learned yet"; where #85 boosts/suggested spellings live.                                                                                                                                                                                                                        |
| IR-15 | codebase (M8)                     | line 20                                                                                         | "Proves N requirements across M jobs": evidence `factId`s may be retired ids. Say whether the count follows `replaces`, includes stale reviews, counts jobs or matches.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| IR-16 | codebase (M9)                     | line 18; `components/profile/forms.tsx:87-120`                                                  | `FactRow` is bound to `changeProfileFact`/`removeProfileFact` and its Remove retires the fact. Say it is reused unchanged and that Remove is allowed in the map.                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| IR-17 | codebase (M10)                    | lines 62, 65; `e2e/screens.spec.ts:9-30,71-74`, `e2e/seed.sql`                                  | e2e seeds a non-existent provider, so model calls fail; Update now and summary need seeded map/summary/question rows. Shots are committed, so "readable with the real profile" must be a separate manual check (#85: personal data stays local). axe already runs on `/memory`. 768px needs a narrow-viewport test, and DESIGN.md says narrow layouts aren't built.                                                                                                                                                                                                                                         |
| IR-18 | readiness (M5, M6)                | lines 14, 23, 60                                                                                | Node colour rule per state; effect of hide/rename/merge on routing, outline and `recall`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| IR-19 | readiness (M10)                   | line 64                                                                                         | Name the ARCHITECTURE rows (Data, Skills, tool, Learning loop, Build order) and DESIGN.md sections to change.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| IR-20 | style                             | lines 52, 59, 60, 61, 62, 63, 65                                                                | Done-when not testable as written: "an update's cost" has no number; "over it" contradicts budget-before-run; "facts edit in place" has no observable result and hide-keeps-facts has no check; "once answered" ignores "no"; "readable" subjective and axe ≠ screen reader; "#85 measured" needs the figure, the conversation set and the method (`model_calls` can't split rounds, #85:99); e2e misses rename, spellings, hide, boosts, Ask in chat, the paused message, the list view. Line 52 "merges nodes and edges" / "layers they touch" vague — spell out which gists and summaries are rewritten. |
| IR-21 | style                             | lines 36, 40, 44-46, 55                                                                         | "Prototyped first" reads as done; "the lean", "graphify style", "come for free" (evergreen/amber still need a state→token mapping; DESIGN.md defines them only for the proof strip), "small", "on the user's say" (use "user-initiated; not held to the budget"); edit store unnamed; gap matching rule unstated.                                                                                                                                                                                                                                                                                           |

## Nits

| ID    | Lens              | Scope             | Finding                                                                                                                                           |
| ----- | ----------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| IR-22 | codebase (N2)     | line 40           | DESIGN.md caps page content at 560/640px; a 100-300-node map needs a stated exception.                                                            |
| IR-23 | codebase (N1)     | line 40           | SVG must use token classes (`fill-primary`, `fill-open`); `test/design.test.ts` rejects hex.                                                      |
| IR-24 | codebase (N3)     | line 27           | Matches code (`unattended: false`); say Update now/Rebuild pass `unattended: false`, hook and daily runs pass `unattended: true` with a `taskId`. |
| IR-25 | codebase (N4)     | line 62           | Amber = open/waiting on user fits gap nodes; confirm in the DESIGN.md update.                                                                     |
| IR-26 | readiness (N1-N4) | 36, 40, 44, 62    | pstack playbook not followable; no d3 versions or `@types`; which axe integration; retired fact with no successor.                                |
| IR-27 | style             | 53, 64, 65, 36/55 | "starts from nothing, keeping edits"; "same commits" as what; "shots"; "as pstack's Prototype playbook" lacks a verb.                             |

## Code to reuse (codebase-details)

`answerGap` + needs-you buttons; `openQuestions` / `refreshQuestions`; `FactRow`; `mentions` (`lib/jobs/terms.ts:12`) and spelling lists in `lib/jobs/titles.ts`; `assertWithinBudget` + `budgetChecked`; `costUsd`; `startTask` + `tasks`; `chunks.replaces` / `retired_at` / `created_at`.
