# Stage 5: Initial Zoom Out — #86

**Target:** `docs/designs/86-memory-shows-the-profile-map-kept-up-to-date.md` (lines 1-65, full file)
**Standard:** `zoom-out-standard.md`
**GoldfishContext:** `docs/designs/85-prototype-a-profile-map-that-decides-what-retrieva.md`, `ARCHITECTURE.md`, `AGENTS.md`, `DESIGN.md`

## Reviewer Status

| Reviewer                 | Status                                                                         |
| ------------------------ | ------------------------------------------------------------------------------ |
| `egm-zoom-out`           | completed (0 Blocker, 6 Major, 5 Nit)                                          |
| `egm-inventive-catalyst` | completed (0 Blocker, 6 Major, 4 Nit; advisory severities only in REVIEW mode) |

Both reviewers found the goal clear (context check passes).

## Findings

### ZO-1. The design commits to answers #85 has not given yet - Major

- **Lens:** zoom-out (M1); inventive-catalyst (5) overlaps
- **Scope:** lines 5, 13, 28, 44, 50-55, 59, 65
- **Discrepancy:** #85's report is meant to decide how the map is built (no model vs fast tier), which techniques ship (layered summaries could be dropped) and which tables exist. #86 already fixes a model-calling `map_profile`, budget gating, a Rebuild cost prompt and a summary at the top of the page. Only line 44 admits dependence on the report.
- **Recommendation:** Hold #86 until #85's report exists and rewrite around it, or mark every report-dependent part with what happens on each outcome.

### ZO-2. Map updates in the fact hooks break "long work runs as a task" and the one-way imports - Major

- **Lens:** zoom-out (M2); inventive-catalyst (3) overlaps
- **Scope:** lines 26, 44, 55, 59
- **Discrepancy:** `afterFactsChanged` / `afterFactRetired` live in `lib/learning/questions.ts` (a domain module) and are called inline from server actions (`app/actions.ts:488-511`) and import skills. Running `map_profile` from them is a domain→skill upward import (ARCHITECTURE rule 3) and a model call inside a request.
- **Recommendation:** Hooks only mark the map stale; the worker schedule (`lib/worker/schedule.ts` / `daily.ts`) runs the update as a task, and Update now runs the same task. State how routing behaves while the map is stale.

### ZO-3. Retrieval quality depends on a budget the user may not have set - Major

- **Lens:** inventive-catalyst (1)
- **Scope:** lines 15, 26, 52, 55, 59, 61
- **Discrepancy:** Line 55 makes the map the retrieval path; line 26 pauses unattended updates with no budget; a fact change is unattended. So with no budget a new fact (even a just-answered gap) gets no node, routing cannot reach it, and the amber node never turns evergreen (contradicts line 61). Budget is a later onboarding step, so early users get worse retrieval than today.
- **Recommendation:** Split into a deterministic layer (nodes, spellings, links, edges via `stated`; #85 measures a no-model build) updated free on every hook, and a model layer (gists, summaries) held to the budget. Unlinked facts stay reachable through meaning/word search. A change the user just caused counts as on their say.

### ZO-4. Bulk imports would trigger many summary rewrites - Major

- **Lens:** inventive-catalyst (3)
- **Scope:** lines 26, 44, 52, 59
- **Discrepancy:** `import_github` saves facts call by call, several at once; ~87 facts would start dozens of incremental updates and rewrite upper summary layers repeatedly. Line 59's cost test is per fact and misses this.
- **Recommendation:** Fact changes mark the map dirty; one update task per user runs once things settle or the import finishes. The daily pass becomes catch-up for budget-deferred work.

### ZO-5. Rebuild "from nothing" has no stable identity for user edits - Major

- **Lens:** inventive-catalyst (2)
- **Scope:** lines 23, 45, 53, 60
- **Discrepancy:** Edits are an overlay, but Rebuild makes new node ids. The design never says what a rename, merge or hide is keyed on; id-keyed edits orphan, name-keyed edits break when extraction names things differently.
- **Recommendation:** Store edits as declarative rules keyed on names/spellings (like learnings' trigger words), re-apply after every Update/Rebuild, and show rules that no longer match instead of dropping them.

### ZO-6. Incremental update next to full Rebuild may be premature - Major

- **Lens:** zoom-out (M3)
- **Scope:** lines 27-28, 50-53, 59
- **Discrepancy:** With ~111 facts, change tracking, node/edge merging and partial summary rewrites add a lot; nothing yet shows a full build is too expensive (#85 measures both).
- **Recommendation:** Ship one mode (full rebuild keeping edits) unless #85's numbers say otherwise. This also removes one of the two buttons.

### ZO-7. #86 mixes a retrieval rewrite with a page - Major

- **Lens:** zoom-out (M4); inventive-catalyst (5)
- **Scope:** lines 5, 55, 63
- **Discrepancy:** Line 55 replaces `reply()`'s fixed six facts and the broad `retrieve` in every skill in one sentence. Not mentioned: the `recall` tool and map outline (must fit `test/prompt-size.test.ts`), which of the six techniques ship, the embedding/reranker switch with re-embed (#85 line 63 leaves it to "#86 or its own issue"), the "what was used" record, boosts and weekly threshold reset — yet line 21's controls assume them. Where the map lives in the Layout (`lib/knowledge/` or a new module) is not named.
- **Recommendation:** Split "map store + routing" (judged by line 63's token test) from "Memory page", or list exactly which #85 outputs #86 builds. Say where the embedding switch ships.

### ZO-8. Map edits have no conversation path; no result renderer named - Major

- **Lens:** zoom-out (M6); inventive-catalyst (6)
- **Scope:** lines 22-23, 27-28
- **Discrepancy:** AGENTS: "Anything a page can do, a reply or a button in the conversation can do." Rename, merge, hide, spellings, boosts, Update now and Rebuild are page-only. ARCHITECTURE rule 6 needs a typed result and one renderer for `map_profile`; neither is named.
- **Recommendation:** Name the tools or node-card buttons for each edit from chat (buttons avoid the 22-tool cap) and the result component.

### ZO-9. The editing model has more primitives than v1 needs - Major

- **Lens:** zoom-out (M5)
- **Scope:** lines 21, 23, 45, 60
- **Discrepancy:** Rename, merge, add/remove spelling, hide, accept/remove/reset boosts, all re-applied over every build. Merge = "add the other node's names as spellings, then hide it".
- **Recommendation:** Reduce to spellings, hide, rename; define merge from them; make boost controls conditional on #85 shipping "improves with use".

### ZO-10. The summary is sent to the model but cannot be corrected - Major

- **Lens:** inventive-catalyst (4)
- **Scope:** lines 9, 13
- **Discrepancy:** Line 9 promises fixing the page fixes the model; line 13 allows fixing a sentence only through its facts. A model-written sentence can be wrong with correct facts (overstated seniority, bad grouping); the only remedy is a paid Rebuild that may repeat it.
- **Recommendation:** Run `ungrounded` (`lib/ai/grounding`) on every summary sentence and drop failures; let the user flag a sentence, which stores feedback, rewrites that sentence and adds a test case.

### ZO-11. Two d3 packages committed before the layout is picked - Nit

- **Lens:** zoom-out (N1); inventive-catalyst (8)
- **Scope:** lines 36, 40
- **Recommendation:** Add only the chosen layout's package. Line 36's process detail should also say screenshots of personal data stay git-ignored, as #85 does.

### ZO-12. 768px breakpoint is a one-off - Nit

- **Lens:** zoom-out (N2); inventive-catalyst (9)
- **Scope:** lines 29, 62
- **Discrepancy:** DESIGN.md: "Narrower layouts and a phone layout are not built yet."
- **Recommendation:** Keep the list for screen readers; tie the switch to the shell's future narrow layout or record it in DESIGN.md.

### ZO-13. "Proven" for a node is undefined; neutral node colour unnamed - Nit

- **Lens:** zoom-out (N3)
- **Scope:** line 14
- **Recommendation:** Define proven (proves ≥1 reviewed requirement vs has facts) and the colour of other nodes (grey means "missing" in DESIGN.md).

### ZO-14. Update now shows no cost estimate - Nit

- **Lens:** zoom-out (N4); inventive-catalyst (10)
- **Scope:** line 27
- **Discrepancy:** ARCHITECTURE: work on the user's say "shows its estimated cost first".
- **Recommendation:** Show it, or state why an update is too cheap to need it.

### ZO-15. Gap matching should reuse the routing matcher - Nit

- **Lens:** zoom-out (N5)
- **Scope:** line 46
- **Recommendation:** Say the gap matcher is #85's routing matcher, reusing `openQuestions()` in `lib/learning/questions.ts`.

### ZO-16. What hiding a node does to retrieval is unspecified - Nit

- **Lens:** inventive-catalyst (7)
- **Scope:** lines 9, 23
- **Recommendation:** State whether a hidden node's facts stop being routed, and whether meaning-search fallback skips facts linked only to hidden nodes.

## Reuse confirmed (zoom-out)

`FactRow` (`components/profile/forms.tsx:87`), `questions` / `openQuestions()` / `answerQuestion()` (`lib/learning/questions.ts`), the learnings list in `app/memory/page.tsx`, `lib/worker/schedule.ts`. No graph or d3 library is installed yet.
