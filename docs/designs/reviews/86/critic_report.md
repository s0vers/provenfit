# Stage 7: Critic Review — #86

**Target:** `docs/designs/86-memory-shows-the-profile-map-kept-up-to-date.md` (FeatureRange lines 1-65)
**Standards:** `egm-design` and `egm-structural` → `feature-spec-standard.md`; `egm-style` → none
**GoldfishContext:** #85 design doc, `ARCHITECTURE.md`, `AGENTS.md`, `DESIGN.md`
**Rounds:** 1 (review only; no resolution was run, per this session's brief)

## Reviewer Status

| Reviewer         | Status                                  |
| ---------------- | --------------------------------------- |
| `egm-design`     | completed (3 Blocker, 8 Major, 6 Nit)   |
| `egm-structural` | completed (2 Blocker, 4 Major, 4 Nit)   |
| `egm-style`      | completed (0 Blocker, 10 Major, 11 Nit) |

Elephant spot-check: `refreshQuestions()` in `lib/learning/questions.ts:12-23` does group open requirements by `lower(text)` with no normalisation, and `afterFactsChanged` is called inline from `app/actions.ts:488-511` and `lib/skills/import-document.ts:128`. Both claims below hold.

## Blockers

### CR-1. No Alternatives Considered section - Blocker

- **Lens:** design (B1), structural (B1)
- **Scope:** whole document; closest is lines 34-40
- **Discrepancy:** The standard requires rejected designs with reasons. The only comparison (radial vs force-directed, line 36) is settled by "the user picks". No alternatives for: an interactive graph vs the grouped list line 29 already needs; d3 + own SVG vs a graph component or hand-written layout; edits as an overlay (line 45) vs editing extracted rows or pinning; incremental Update + Rebuild vs Rebuild only; list-below-768px vs list everywhere; bundling the retrieval swap (line 55) vs its own issue.
- **Recommendation:** Add `## Alternatives considered` after Design with a concrete reason for each rejected option.

### CR-2. No Risks and Limits section - Blocker

- **Lens:** design (B2), structural (B2)
- **Scope:** whole document
- **Discrepancy:** Missing: personal data in prototype screenshots and e2e shots (#85 says such data stays local and git-ignored); retrieval quality with no budget; bulk imports firing many updates; edit identity across Rebuild; scale above ~300 nodes; partial or failed `map_profile` runs; overlapping runs; map state during Rebuild; gap-node clutter; personal details in summary prompts.
- **Recommendation:** Add `## Risks and limits` with a mitigation for each.

### CR-3. Chat retrieval depends on budget-gated map updates, with no fallback - Blocker

- **Lens:** design (B3); same issue as Stage 5 ZO-3
- **Scope:** lines 26, 55, 59, 63
- **Discrepancy:** Line 55 makes map routing replace `reply()`'s six facts and skills' `retrieve`; line 26 pauses fact-change updates with no budget. A user with no budget gets a map that is never built or falls behind, so new facts are invisible to chat and skills. ARCHITECTURE holds only unattended work to the budget; an update following the user's own import or edit is arguably on their say, and the doc never classifies it.
- **Recommendation:** Pick and state one: treat user-caused fact changes as on the user's say; make the routing layer (nodes, spellings, fact links) buildable with no model and budget-gate only summaries; or fall back to today's retrieval for facts not yet on the map.

## Major

### CR-4. The design is left to a report that does not exist yet - Major

- **Lens:** design (M4), structural (M3), style (2); same as ZO-1, C-1
- **Scope:** lines 5, 9, 44, 55, 63
- **Discrepancy:** Tables "as #85's report settles", "the routing #85 proved useful", "built the way #85 recommends". No #85 report exists. ARCHITECTURE rule 5 wants types and schema before logic. No end-to-end data flow (hooks → task → `map_profile` → tables → page and retrieval) is given. Line 9's claim that the model gets the map the user sees is also looser than #85, where the model gets gists and selected facts. #85's `recall` tool and the `test/prompt-size.test.ts` cap (6,500 chars, 22 tools) are omitted.
- **Recommendation:** Make "#85's report accepted" an explicit entry condition and revise with concrete schema, build method and per-update cost; add a data-flow list under Design; make line 9 and line 55 conditional.

### CR-5. Node identity across Rebuild is undefined - Major

- **Lens:** design (M5); same as ZO-5
- **Scope:** lines 23, 45, 53, 60
- **Discrepancy:** Rebuild regenerates node ids; nothing says what overlay edits are keyed on. Open: a differently spelled node after Rebuild, Rebuild splitting a merge, a renamed node whose facts are all retired. No unmerge/unhide; no rule for orphaned entries.
- **Recommendation:** State the overlay key (normalised name or spelling set), how it re-matches, and what happens when it no longer matches.

### CR-6. Concurrency, coalescing and atomicity of map runs are missing - Major

- **Lens:** design (M6); same as ZO-2, ZO-4
- **Scope:** lines 26-28, 44, 52-55
- **Discrepancy:** Imports, daily pass, Update now and Rebuild can overlap. Rebuild "from nothing" in place leaves routing empty while it runs. "Since the last build" needs a watermark; whether it advances on failure is unstated. Calling a skill from the hooks in `lib/learning/questions.ts` is an upward import (rule 3) and runs a model inside a request.
- **Recommendation:** One map run at a time; coalesce fact-change triggers; queue as tasks, not from hooks; Rebuild into a shadow copy then swap; advance the watermark only on success.

### CR-7. Gap nodes cannot be built as described and may clutter the map - Major

- **Lens:** design (M7); style (4, 5)
- **Scope:** lines 15, 46, 61
- **Discrepancy:** `questions` groups raw requirement text by `lower(text)`, so "Kubernetes", "Experience with Kubernetes in production" and "k8s" are separate rows; "Kubernetes: asked by 14 jobs" needs an undesigned normalisation step. Non-skill requirements ("strong communication") could yield many amber nodes. Answers are yes/no; only yes is covered ("a yes becomes a fact", ARCHITECTURE). "Many jobs" has no threshold, and ARCHITECTURE counts matches, not jobs.
- **Recommendation:** Define requirement-to-node mapping (model or not, cost), a threshold or cap for showing gaps, the outcome of a "no", and use "matches".

### CR-8. "What the user sees is what the model gets" not followed through - Major

- **Lens:** design (M8); style (3); same as ZO-13, ZO-16
- **Scope:** lines 9, 14, 21, 23
- **Discrepancy:** Hidden nodes' effect on routing unstated. "Proven" undefined for a node; colour of other nodes undefined (evergreen and amber are reserved; grey means missing). Boosts that "apply on their own" sit against ARCHITECTURE rule 7 (nothing learned without approval) without justification.
- **Recommendation:** State hiding's effect on retrieval; define proven and every node colour; justify boosts against rule 7 or gate them on approval.

### CR-9. Conversation-first rule and rule 6 not addressed - Major

- **Lens:** design (M9); same as ZO-8
- **Scope:** lines 16-28, 50
- **Discrepancy:** Rename, merge, hide, spelling accept, Update now and Rebuild are page-only. `map_profile`'s typed result and renderer are not named; edit actions need tools in `lib/tools/`.
- **Recommendation:** Name the tools, result type, card and the conversation path for each action.

### CR-10. Retrieval rewrite buried in the Skill subsection; scope bundled; no Non-Goals - Major

- **Lens:** structural (M1, M2), design (M11); same as ZO-7
- **Scope:** lines 55, 63; whole document
- **Discrepancy:** A change to chat and every skill is one sentence under `map_profile`. No Non-Goals, while #85 leaves open for #86: embedding switch, reranker, "improves with use" beyond boosts and spellings, cross-chat reuse, `recall` and map outline. Other plausible non-goals: editing the summary, export, map history.
- **Recommendation:** Give retrieval its own `### Retrieval` subsection (which callers change, what they get) or move it to its own issue with a rollback path; add `## Not doing`.

### CR-11. Map shape is an open question placed inside Design - Major

- **Lens:** structural (M4); design (M10); style (8); comprehension C-3
- **Scope:** lines 34-40, 62
- **Discrepancy:** "The user picks" (product owner, not end user) leaves layout open while line 40 adds both `d3-hierarchy` and `d3-force` and line 62 assumes one drawing. If radial wins, `d3-force` may have no caller ("Earn every addition"). "graphify style", "pstack's Prototype playbook", "the lean" and "100 to 300 nodes" are unexplained.
- **Recommendation:** Move to `## Open questions` with a decision rule and which dependency follows each outcome.

### CR-12. Unclear or overstated sentences - Major (style)

- **Lens:** style (1, 6, 7, 9, 10)
- **Scope:** lines 9, 23, 24, 59, 62
- **Discrepancy:** Line 9 "empty for most users" (single-user product; say "until the user approves a learning"). Line 23 "facts are edited only as facts" is circular ("Map edits never change facts; a fact changes only through its fact row"). Line 24 "Never empty once anything is stored" has no clear subject. Line 59 "an update's cost, not a rebuild's" is untestable. Line 62 "readable" is subjective, and "axe passes" does not prove the list reads correctly.
- **Recommendation:** Rewrite as suggested; give line 59 a number from #85; split line 62 into concrete checks plus a separate screen-reader check.

## Nits

| ID    | Lens                        | Lines             | Finding                                                                                                                                 |
| ----- | --------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| CR-13 | design (N12)                | 13, 52            | Nothing checks summary sentence-to-node links; say how links are made and verified.                                                     |
| CR-14 | design (N13)                | 59                | "No unattended update runs … over it" conflicts with ARCHITECTURE: budget checked before a run, a started run finishes.                 |
| CR-15 | design (N14)                | 26                | Daily pass has no purpose when no fact changed; say what it refreshes (gap counts?).                                                    |
| CR-16 | design (N15)                | 27-28             | How Rebuild's estimate is computed; Update now shows no estimate, against ARCHITECTURE.                                                 |
| CR-17 | design (N16)                | 62                | Give a node-count target for readability.                                                                                               |
| CR-18 | design (N17)                | 13                | Summary prompts include personal-detail nodes; state they go through `lib/ai` placeholders and are restored on display.                 |
| CR-19 | structural (N1)             | 13-30             | Inconsistent list label styles (item 4; item 7's first bullet).                                                                         |
| CR-20 | structural (N2)             | 3, 5, 36, 64      | Issue, #85 doc, ARCHITECTURE.md, DESIGN.md, pstack, graphify not linked.                                                                |
| CR-21 | structural (N3), style (17) | 14-15, 26, 44, 46 | evergreen, amber, proven, budget, `replaces`, hooks, `ask_gaps` undefined.                                                              |
| CR-22 | structural (N4)             | 21, 22, 24, 26    | Boost/spelling controls, Ask in chat, never-empty, daily pass have no Done-when check.                                                  |
| CR-23 | style (12)                  | 9, 13, 29, 36     | "mind map", "map", "tree", "summary tree" overlap; a force graph is not a tree.                                                         |
| CR-24 | style (13, 14)              | 21, 22            | Pair "accept/remove/reset" with objects; "Ask in chat" is an action in a list of data.                                                  |
| CR-25 | style (15)                  | 27                | "runs without a budget" → "is not held to the budget".                                                                                  |
| CR-26 | style (16)                  | 40                | "come for free", "small" — informal or ungrounded.                                                                                      |
| CR-27 | style (18, 19, 20)          | 52, 53, 55        | "merges" clashes with the user's merge; "starts from nothing, keeping edits" reads as a contradiction; "Runs from…" misreads as a verb. |
| CR-28 | style (11, 21)              | 3, 65             | "one after another in that order" redundant; "shots" → "screenshots".                                                                   |
