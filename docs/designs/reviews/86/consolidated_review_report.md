# Consolidated review: #86 Memory shows the profile map, kept up to date

**Target:** `docs/designs/86-memory-shows-the-profile-map-kept-up-to-date.md` (65 lines)
**Method:** EGM review, consolidated preset, one round per stage, review only (no fixes applied, document unchanged).
**Split:** The doc has no implementation-plan heading. FeatureRange = lines 1-65 (whole doc); DetailedRange = lines 32-65 (`## Design` + `## Done when`), so that Stage 9 could still run.
**GoldfishContext:** #85 design doc, `ARCHITECTURE.md`, `AGENTS.md`, `DESIGN.md` (Stage 6 read the doc alone).

| Stage                      | Report                               | Reviewers                                         | Result           |
| -------------------------- | ------------------------------------ | ------------------------------------------------- | ---------------- |
| 5 Initial zoom out         | `zoom_out_report.md`                 | zoom-out, inventive-catalyst                      | 0 B / 10 M / 6 N |
| 6 Comprehension            | `comprehension_report.md`            | comprehension                                     | 0 B / 5 M / 4 N  |
| 7 Critic                   | `critic_report.md`                   | design, structural, style                         | 3 B / 9 M / 16 N |
| 8 Intermediate zoom out    | `intermediate_zoom_out_report.md`    | zoom-out                                          | 1 B / 7 M / 2 N  |
| 9 Implementation readiness | `implementation_readiness_report.md` | implementation-readiness, codebase-details, style | 8 B / 13 M / 6 N |

All 10 reviewer runs completed; none were "not run". The Elephant checked the main code claims against the repo, and they hold: the 22-callable prompt cap is already full; `removeProfileFact` does not call `afterFactsChanged`; the hooks are called inline from server actions; and `refreshQuestions` groups requirements by `lower(text)` and counts matches.

## Verdict

**Not ready to build.** The direction holds up: the map the user sees should be the map retrieval uses, and edits should live apart from extraction. But as written, #86 is three issues in one. It has a background map pipeline, a rewrite of chat and skill retrieval, and a page for editing the map. It also fixes choices that #85's report has not made yet. Most Blockers trace back to one assumption: a map built by a model that updates itself in the background, held to the budget. Stage 8 shows that a map built with no model, with the user's edits as input to the build, removes about 15 findings and settles four places where earlier fixes contradict each other.

## Consolidated actions (most severe first)

### 🔴 Blockers

**A1. Choose the shape before applying any fix: split #86 into "map store + routing" and "Memory page".**
The fixes recommended across Stages 5-7 each add a mechanism. Applied as written, they would add a task pipeline, a lock, a watermark, a shadow rebuild, a rules engine, sentence flagging, requirement normalisation and per-edit chat tools. Recommended order: (1) a map built with no model in `lib/knowledge/` (or a new `lib/map/`), with user-edit rows, plus routing in `reply()` and the skills, judged by line 63's token check; (2) the Memory page, with one layout, the list for screen readers, a node panel that reuses `FactRow`, spellings/rename/hide, and learnings. Lines 5, 9, 32-65.

**A2. Make #85's report an explicit entry condition, and stop the schema loop.**
#86 defers the tables to "#85's report", and #85 line 126 defers them to #86. The report does not exist. The build method (with or without a model), which techniques ship (summaries may be dropped), the `recall` tool and the embedding/reranker switch are all left open. ARCHITECTURE rule 5 requires the schema before the logic. Once the report exists, write the DDL, the migration (`0010-*`), the owning module and an end-to-end data flow. Lines 5, 44, 52-55, 59, 63.

**A3. Chat retrieval must not get worse when no budget is set.**
Line 55 makes routing the retrieval path, and line 26 pauses unattended updates when there is no budget. A new user's facts, including a gap they just answered, would then never reach chat or the skills. Fix: build the routing layer (nodes, spellings, fact links) with no model, inline and free; hold only gists and summaries to the budget; and fall back to today's search for facts not yet on the map. Do not class user-caused fact changes as "on the user's say": that would require a cost prompt on every edit and import (ARCHITECTURE). Lines 15, 26, 55, 59, 61.

**A4. Fact hooks must not run a skill or a model call.**
`afterFactsChanged` and `afterFactRetired` live in a domain module and run inside server actions and import skills. Calling `map_profile` from them is an upward import (rule 3) and breaks "long work runs as a task". `afterFactsChanged()` takes no ids, and `removeProfileFact` never calls it. Fix: a free inline rebuild with no model (as `rankAllSearches()` is called today); or, if anything needs a model, a dirty marker that the worker or `reevaluate` picks up, with changes found from `chunks.created_at`/`retired_at`/`replaces` against a stored build time. Line 44.

**A5. Decide how `map_profile` (and `recall`) fit the 22-callable prompt cap.**
`test/prompt-size.test.ts:19` caps chat tools + skills at 22. Today it is 4 + 18 = 22. Adding `map_profile` breaks it, and `recall` would break it further. Keep `map_profile` out of the chat callables, merge or drop one, or raise the cap on purpose. Line 50.

**A6. Give user edits an identity that survives Rebuild.**
Rebuild creates new node ids, and nothing says what a rename, merge or hide is keyed on. Preferred: make edits input to the build. Store one row per user-named node, with its spellings, preferred name and a hidden flag. Merge then means "add names as spellings", rename means "pick the preferred spelling", and hide is a flag that also removes the node from routing. Edits can no longer become orphans, and there is one way to name a node. Lines 23, 45, 53, 60.

**A7. Add Alternatives, Risks and limits, and Not doing, kept short.**
The feature-spec standard fails without them. Alternatives need only the choices actually made: model vs no-model build, overlay vs build input, gap nodes vs the questions list, routing bundled vs split, graph vs list. Risks and limits should be short and mostly point to Not doing; they should not add new mechanisms. They must cover personal data in prototype screenshots and e2e shots (these stay local and git-ignored, as #85 says). Not doing: the embedding/reranker switch, the "improves with use" boosts, cross-chat reuse, editing the summary, export, history. Whole doc.

**A8. Write the implementation plan: files, phases, tests.**
The plan has no file list, no phases with exit checks, no unit tests (`test/` mirrors `lib/`), no `evals/map_profile` (build step 7 requires one), and no edge cases. Missing edge cases: a node's only fact is retired; merge, then rebuild; an empty update makes zero calls; no budget; budget exhausted; bulk GitHub import. Reuse `answerWith` and `test/create-database.ts`. Lines 32-65.

### 🟡 Major

**A9. Settle the layout before building, and add only one d3 package.** "The user picks" means the product owner, and it leaves the layout open, yet line 40 adds both `d3-hierarchy` and `d3-force`. Radial needs only `d3-hierarchy` ("earn every addition"). Explain or remove "graphify style", "the lean" and "100 to 300 nodes". Lines 34-40.

**A10. Drop incremental Update; ship one full build.** With ~111 facts, nothing shows a full build is too expensive. One mode removes the watermark, coalescing for bulk imports, the "merges nodes and edges" ambiguity, and the Update-now estimate. If a model layer stays, run it as one budgeted unit (`assertWithinBudget` + `budgetChecked`) inside the existing daily/`reevaluate` path. Define the map state after `BudgetReached`, and the Rebuild estimate when `costUsd` is null (local models). Lines 26-28, 50-53, 59.

**A11. Defer or rework amber gap nodes.** `ask_gaps` already lists and answers gaps (`answerGap`, the needs-you buttons). Gap nodes need requirement-to-node matching, because `questions` groups free text by `lower(text)`. They also need a threshold, a defined outcome for a "no" answer (`answerQuestion(id,false)` stores no fact), and a count unit ("14 jobs" actually counts matches). Show the existing `ask_gaps` component beside the map, or wait until the routing matcher can match gaps for free. Lines 15, 46, 61.

**A12. Move boost and suggested-spelling controls to Not doing.** They pull in #85's used-facts record, suggestion generation and weekly threshold reset, and raise the rule-7 approval question. The user's own spellings stay. Line 21.

**A13. Follow through on "what the user sees is what the model gets".** Define a "proven" node and the colour of every node state; evergreen and amber are reserved, and grey means missing. State what hiding does to routing and the meaning-search fallback. Narrow line 9's claim, since the model gets gists and selected facts. Lines 9, 14, 23.

**A14. Conversation-first rule and rule 6.** Name `map_profile`'s result type (`skillResult`), its renderer, its `brief()` case and its step label. Make the node card one component, rendered in chat and on the page, with buttons for rename, hide and add spelling. Buttons add no callables. Say which thread "Ask in chat" opens, since `threads` has no node subject. Lines 16-28, 50.

**A15. Specify the retrieval call sites if routing stays in #86.** List them: `reply.ts:150` (6 facts), `review-job.ts:155`, `reevaluate.ts:48`, `write.ts:120`, `interview-prep.ts:108`, `ats-check.ts:80`, and the `retrieve` chat tool. For each, give the technique, numeric caps and the fallback. Keep the instructions unchanged for caching. Line 55.

**A16. Make Done-when testable.** Line 59 needs a number from #85 (an update after five changed facts), and "over it" should become "no unattended update starts without a budget or after today's spend reaches it". Line 60: state what the user observes, and add "hiding keeps facts". Line 61: cover both yes and no. Line 62: split into concrete readability checks, "axe reports no violations", and a separate manual check with the real profile that is never committed. Line 63: give the figure, the conversation set and the method (`model_calls` cannot split rounds today). Line 65: add the missing behaviours, or list them as out of scope.

**A17. Explain #85's terms in the doc and link the sources.** Add a short "What #85 gives us" paragraph. Define budget, summary layer, boost, proven, evergreen and amber. Gloss `replaces`, the hooks and `ask_gaps`. Link the issue, the #85 doc, ARCHITECTURE.md and DESIGN.md. Lines 3-5, 13-15, 21, 44-46.

**A18. e2e harness fit.** The e2e harness seeds a provider that does not exist, so Update now and the summary need seeded map/summary/question rows in `e2e/seed.sql`. axe already runs on `/memory`. Lines 62, 65.

**A19. Name the ARCHITECTURE and DESIGN changes.** For ARCHITECTURE.md: the Data, Skills, Tools, Learning loop and Build order rows. For DESIGN.md: the Memory page, the map colours, and an exception to the 560/640px width. Line 64.

**A20. Fix unclear or overstated sentences.** Line 9 "empty for most users". Line 23 "facts are edited only as facts". Line 24 "Never empty once anything is stored". Line 40 "come for free" (the evergreen/amber mapping from node state to token still needs code). Line 53 "starts from nothing, keeping edits". Line 55 "Runs from…" and "on the user's say".

### 🟢 Nits

**A21.** Drop the 768px breakpoint and keep the list for screen readers; DESIGN.md says narrow layouts are not built yet (line 29, 62).
**A22.** Make the summary optional and check it with `ungrounded`; summary prompts already go through `lib/ai` placeholders. No sentence flagging (lines 13, 52).
**A23.** Say whether the node panel's `FactRow` keeps Remove, which retires the fact. Say whether "proves N requirements" follows `replaces` and counts jobs or matches (lines 18, 20).
**A24.** The daily pass has no purpose when nothing changed. Say what it refreshes, or drop it under A4/A10 (line 26).
**A25.** SVG must use token classes, not hex (`test/design.test.ts`). Pin the d3 version and `@types` (line 40).
**A26.** Make list label styles consistent. Pair "accept/remove/reset" with their objects. "Ask in chat" is an action in a list of data. Use one term for the map vs the summary tree. Change "shots" to "screenshots", "one after another in that order" to "in order", and "as pstack's playbook" to "following pstack's playbook" (lines 3, 13-30, 36, 65).

## Conflicts between reviewers, resolved

| Conflict                                                                                   | Resolution                                                               |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| ZO-3 "user-caused change is on their say" vs ARCHITECTURE's "on-say work shows cost first" | Drop it; use the routing layer built with no model plus a fallback (A3). |
| ZO-6 "one mode" vs CR-6 watermark / ZO-4 coalescing / ZO-14 estimate                       | One full build; the others drop out (A10).                               |
| ZO-5/CR-5 "keyed overlay rules + orphan screen" vs ZO-9 "fewer primitives"                 | Edits as build input; no overlay, no orphans (A6).                       |
| CR-6 shadow-copy rebuild vs ZO-3/CR-3 fallback to today's search                           | The fallback makes the shadow copy unnecessary (A3).                     |
| ZO-10 sentence flagging vs S8-5 cost of a few sentences                                    | `ungrounded` check only; correcting the summary goes to Not doing (A22). |

## Traceability matrix

| Action | Raw findings                                                                    |
| ------ | ------------------------------------------------------------------------------- |
| A1     | S8-1, S8-9, ZO-7, CR-10                                                         |
| A2     | ZO-1, C-1, CR-4, IR-2, IR-5, ZO-7                                               |
| A3     | ZO-3, CR-3, S8-2, S8-3                                                          |
| A4     | ZO-2, ZO-4, CR-6, IR-3, IR-9, S8-2                                              |
| A5     | IR-1                                                                            |
| A6     | ZO-5, ZO-9, CR-5, IR-6, S8-6                                                    |
| A7     | CR-1, CR-2, CR-10, S8-10, ZO-11 (privacy)                                       |
| A8     | IR-8                                                                            |
| A9     | ZO-11, C-3, CR-11, IR-7                                                         |
| A10    | ZO-6, ZO-4, ZO-14, CR-14, CR-16, S8-4, IR-10, IR-11, C-5                        |
| A11    | ZO-15, CR-7, S8-8, IR-12, IR-13, C-5                                            |
| A12    | ZO-9, CR-8, S8-7                                                                |
| A13    | ZO-13, ZO-16, CR-8, IR-18, C-7                                                  |
| A14    | ZO-8, CR-9, IR-14, S8-9                                                         |
| A15    | ZO-7, IR-4                                                                      |
| A16    | C-4, C-9, CR-12, CR-17, CR-22, IR-20                                            |
| A17    | C-1, C-6, C-7, CR-20, CR-21                                                     |
| A18    | IR-17                                                                           |
| A19    | IR-19, IR-22, IR-25                                                             |
| A20    | CR-12, CR-27, IR-21, C-8                                                        |
| A21    | ZO-12, S8-11, IR-17                                                             |
| A22    | ZO-10, CR-13, CR-18, S8-5                                                       |
| A23    | IR-15, IR-16                                                                    |
| A24    | CR-15                                                                           |
| A25    | IR-23, IR-26                                                                    |
| A26    | CR-19, CR-23, CR-24, CR-25, CR-26, CR-28, IR-27, C-2 (budget defined under A17) |
