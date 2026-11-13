# Round 2, Stage 9: Implementation Readiness — #86

**Target:** `docs/designs/86-memory-shows-the-profile-map-kept-up-to-date.md`, DetailedRange lines 272-346 (`## Implementation plan` to the end), read against lines 1-271.
**Standards:** `implementation-readiness-standard.md` for `egm-implementation-readiness` and `egm-codebase-details`. `egm-style` had no standard and used the AGENTS.md commit rules.
**Rounds:** 1 (review only).

| Reviewer                       | Status                                               |
| ------------------------------ | ---------------------------------------------------- |
| `egm-implementation-readiness` | completed. Not ready: 0 Blocker, 8 Major, 7 Nit.     |
| `egm-codebase-details`         | completed. Not ready: 0 Blocker, 9 Major, 10 Nit.    |
| `egm-style`                    | completed. Needs changes: 0 Blocker, 8 Major, 8 Nit. |

**What checks out.** Codebase details confirmed almost every code reference in the plan. That covers paths, functions, call-site lines, the 22-callable count, `pnpm check`, the evals, axe on `/memory`, the seeded gap question, the 640px `wide` column and the rule-6 wording. The deferrals to #85's report (the term-list path and format, node kinds, caps, techniques, `recall`) are acceptable under the entry condition, with one exception: the node-key scheme is #86's own decision (R2-IR-2).

**What I spot-checked.**

- `skillSteps` and `stepLabels` are static records.
- `Ask` in `needs-you.tsx` is not exported.
- `Page` caps width at `max-w-160` or `max-w-140`.
- `test/design.test.ts` rejects hex only inside Tailwind arbitrary classes.

All four claims are confirmed.

**Where reviewers disagree on the fix.**

- For the out-of-date race, implementation-readiness proposes "`built_at` = the newest timestamp the build read" and codebase-details proposes "counts plus max timestamps". Neither is safe. A transaction that started earlier and commits later still has older timestamps. Counts also miss a document that is replaced with the same number of facts.
- For the 80-fact CV, codebase-details proposes `max(40, limit)`. That patches the unmeasured merge. Stage 8 (Z8-1) proposes adopting #85's routing instead.

The consolidated report takes Stage 8's fix in both cases.

## Major

### R2-IR-1. The out-of-date check can miss facts for good, and `built_at` is never specified

- **Lens:** implementation-readiness M1, codebase-details M4. Also R2-ZO-1, R2-CR-1 and Z8-2.
- **Scope:** lines 69, 302-305, 334-335
- **Problem:**
  - `ingest`, `changeFact` and `removeFact` stamp `now()`, the time their transaction started, and a GitHub import holds that transaction open.
  - The plan never says what value `built_at` takes.
  - It never says how a missing `map_build` row is treated. Tests truncate it via `test/migrate-database.ts:12`.
- **Fix:** Adopt Z8-2: a hash of the current fact ids, the `map_names` rows and the term-list file, read in one snapshot after the lock and checked again under it. Treat a missing row as out of date. Add an edge case: a fact committed by a transaction that stayed open across a build.

### R2-IR-2. Keys and clusters for non-term nodes are undefined

- **Lens:** implementation-readiness M2. Also R2-ZO-3, R2-CR-5 and Z8-4.
- **Scope:** lines 23, 59, 106, 132
- **Problem:** `cluster` is `not null`, but projects, roles and personal details have no term-list cluster. Keys collide.
- **Fix:**
  - Use the key `kind:normalised name`, with `owner/repo` for projects, not a document id (Z8-4).
  - Give these nodes a fixed cluster, such as "Projects" or "About you", or make the column nullable.

### R2-IR-3. The `map_node` (and `map_summary`) result has no shape

- **Lens:** implementation-readiness M4, codebase-details M1
- **Scope:** lines 199-201, 290
- **Problem:** The result is stored in `messages.result` and parsed by `skillResult.parse`, so its fields cannot be left to the implementer: key, name, spellings, facts `{id, text}`, connections `{key, name, facts}`, `{requirements, jobs}`, and whether `hidden` is included. `brief()` cases are kept small (`brief.ts:6-11`), but line 201 wants the full facts and connections.
- **Fix:** Write both zod schemas in the style of `lib/skills/results.ts`, plus the exact object `brief()` returns for each.

### R2-IR-4. The step label "Opening <name>" does not fit `steps.ts`

- **Lens:** implementation-readiness M5, codebase-details M2
- **Scope:** lines 201, 318; `components/conversation/steps.ts:3,29`, `components/assistant-ui/elements/thread.aui.tsx`
- **Problem:** The labels are static. A message shows as its own card only when its name is a `skillSteps` key, so `map_node` must be a key there, and that makes `isSkill("map_node")` true.
- **Fix:** Add `map_node: "Opening"` to `skillSteps`, with the name passed as the step's detail: `task.step("map_node", name)`, as `connectGithubInChat` does (`app/actions.ts:260-276`). Say whether `isSkill` being true is acceptable.

### R2-IR-5. The proof-count query is not written, and "current review" is ambiguous after #83

- **Lens:** codebase-details M5, implementation-readiness M6. Also R2-CR-7 and Z8-11.
- **Scope:** lines 180, 189, 315
- **Problem:** After #83 the review lives in `jobs.review`, which has `review_stale`. Adding any fact, including a Yes to a gap question, marks every review with an open requirement as stale.
- **Fix:** Write the SQL: `jobs.review->'requirements'`, then `evidence`, then `factId`, joined to `map_node_facts`, counting distinct `jobs.id`. Ignore `review_stale`. Put it in `lib/knowledge/map.ts` and unit-test it, including a review made stale by an unrelated fact.

### R2-IR-6. Commits 10-13 have no check, and commit 8's gate has no failure action

- **Lens:** implementation-readiness M6 and M7, style M5 and M6
- **Scope:** lines 7, 310, 315-318
- **Problem:**
  - Commits 10-12 have no "Checked by". Commit 13 changes the union, `brief`, the steps and `ResultCard` with nothing that tests them until commit 14.
  - Commit 8 may contain nothing to commit, "labels" is undefined, and the plan does not say what happens if the token figure comes in above #85's.
- **Fix:**
  - Give each commit its check:
    - Commit 10: a unit test of the proof count.
    - Commit 11: tests of each action and its zod schema.
    - Commit 13: `askAboutNode` stores the user message, then `map_node`, then starts a reply; plus a `brief` case.
  - Move the seed data each check needs into that commit.
  - Make commit 8 a measuring script, or a release step. Write: "Passes at or below #85's figure; otherwise Part 1 is not merged and #86 goes back to the user with the numbers."

### R2-IR-7. The file list is incomplete

- **Lens:** codebase-details M6, implementation-readiness N1, style N4
- **Scope:** lines 276-295
- **Missing files:**
  - `test/migrate.test.ts`: its table list (`:10-28`) and migration count (`:34`) change.
  - `pnpm-lock.yaml`.
  - `components/shell/needs-you.tsx`: export `Ask`.
  - `components/shell/page.tsx`: `Page` wraps everything in one `max-w` column, so a full-width drawing needs a breakout. `app/memory/page.tsx` does not pass `wide` today.
  - The test file for the summary rows and `describeMap`.
  - The card file for `map_summary`, and whether `summary.tsx` doubles as the card.
  - That `components/results/index.tsx` registers `node-card.tsx`.
- **Fix:** List each of these as Create or Modify.

### R2-IR-8. Layout package fixed and no prototype step

- **Lens:** all three reviewers. Also R2-C-1, R2-ZO-9 and Z8-13.
- **Scope:** lines 292, 314
- **Fix:** Write "the chosen package (`d3-hierarchy` or `d3-force`) and its `@types`, at an exact version". Add a step before commit 9 that draws both throwaway versions on a branch and records the user's pick.

### R2-IR-9. Commit subjects break AGENTS.md, and commit 15 bundles four changes

- **Lens:** style M1, M2, M3
- **Scope:** lines 301-320
- **Problem:**
  - The subjects end with a full stop and run into the body.
  - Commit 7 is a placeholder for N commits.
  - Commit 15 holds a migration, `describeMap` with its eval, the daily call, and Rebuild with its dialog.
- **Fix:**
  - Put each subject on its own line with no full stop.
  - Give commit 7 a pattern: "Add <technique> to routing", tested in `test/route.test.ts`.
  - Split commit 15 into 15a-15d, each with its own subject and check.

### R2-IR-10. ARCHITECTURE.md changes are not assigned to commits

- **Lens:** style M8, implementation-readiness N1
- **Scope:** lines 261, 295, 303
- **Problem:** Line 261 lists seven ARCHITECTURE.md changes, but only the Data rows are placed in a commit (commit 1). AGENTS.md says a design change goes in the commit that needs it.
- **Fix:**
  - Domain and Behaviour: commit 2.
  - Layout and Tools: commits 4 and 5.
  - Learning loop: commit 11.
  - Rule 6: commit 13, because `map_node` is the first card made by a button.

### R2-IR-11. `route` behaviour is untested and underspecified

- **Lens:** style M7, codebase-details M3 and M8, implementation-readiness N3
- **Scope:** lines 144-151, 306
- **Problem:**
  - Commit 4 tests only the fallbacks, not "matched-node facts first, cut at `limit`".
  - Facts that come only from a node have no `score`. `Fact.score` is required (`retrieve.ts:12`, `tools/retrieve.ts:24`).
  - It is not said whether the `collections` filter applies to node facts.
  - The order across nodes and within a node is not given.
  - Build step 3 does not match `mentions`: `plain` is not exported, and spellings of three or more words, plurals and `js` forms are missed.
- **Fix:**
  - If Z8-1 is adopted (route = #85's techniques 1 and 2), test the matched case, the fallback and the character cap.
  - In either case: define the score of facts that come only from a node, apply `collections` to them, and read `source` with each fact's document (as `listFacts` does at `facts.ts:16`).
  - Match spellings with `mentions`.

### R2-IR-12. The `ats_check` spelling rule is underspecified

- **Lens:** implementation-readiness M8, codebase-details M9
- **Scope:** lines 161, 308
- **Fix:** Follow Z8-6 and drop it in favour of #101. If it stays: name the function, call `ensureMap()` first, leave hidden nodes out, compare `plain(keyword)` against the spellings, and name the test file.

## Nits

| ID       | Lens                      | Lines                           | Finding                                                                                                                                                                                                                                                                    |
| -------- | ------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R2-IR-13 | readiness N2, style M6    | 205, 316                        | No Show action. Use `setHidden(key, bool)`. `askAboutNode` needs `connectFirst` and `busy`, as `askInChat` does (`actions.ts:230-239`), and #82's `newThread`.                                                                                                             |
| R2-IR-14 | readiness N5, codebase N5 | 65                              | Name the advisory-lock key; it must differ from `75860001` (`migrate.ts:7`). Check before locking, because 8 parallel `route` calls from `reviewPosting` against a pool of 10 would hold connections. There is no transaction helper; follow `ingest.ts`'s `pool.connect`. |
| R2-IR-15 | codebase N1, N2           | 155-162                         | Write the real call signatures, keeping the slice and the `.catch`. #83 edits `reply.ts`, `review-job.ts`, `reevaluate.ts` and `ats-check.ts`, so cite functions rather than line numbers.                                                                                 |
| R2-IR-16 | codebase N3, N10          | 282                             | Tests don't build "on" `test/create-database.ts` (it is a global setup). `route.test.ts` needs the `embed` mock from `knowledge.test.ts:10-22`. Truncating `documents` leaves `map_nodes`/`map_build` in place, so reset them in `beforeEach`.                             |
| R2-IR-17 | codebase N4               | 193                             | `test/design.test.ts` catches hex only in Tailwind classes, not in SVG `fill="#…"`. Do not rely on it.                                                                                                                                                                     |
| R2-IR-18 | codebase N6               | 81, 86                          | Merging into a node with no row must copy its term-list spellings. Say what the uniqueness check covers (see Z8-5).                                                                                                                                                        |
| R2-IR-19 | codebase N8               | 215                             | For the cost estimate, use `modelFor(tier)` (`provider.ts:65`) and a `Usage` with `inputTokens` = chars/4.                                                                                                                                                                 |
| R2-IR-20 | readiness N6              | 182, 195                        | "Beside the map" conflicts with a full-width drawing. Place the gap questions inside the 640px column.                                                                                                                                                                     |
| R2-IR-21 | readiness N7, style N7    | 299                             | Name the Docker build command.                                                                                                                                                                                                                                             |
| R2-IR-22 | style N1-N3, N5, N6, N8   | 290, 308, 326, 334-339, 343-346 | Commit 6's subject does not parse. "One build does the work" cannot be observed (assert `map_build` is written once). Line 339 assumes one order of events. The empty-state row has no UI check. "(and `map_summary`)" hides a condition. Follow-ups point to two sources. |

## Code to reuse

`mentions`/`plain` (`lib/jobs/terms.ts`), the `embed` mock (`test/knowledge.test.ts`), the `connectGithubInChat` task pattern (`app/actions.ts:260`), `Ask` (`needs-you.tsx`, once exported), `modelFor` (`lib/ai/provider.ts`), and the `listFacts` query shape (`lib/knowledge/facts.ts:16`).
