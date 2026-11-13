# Stage 8: Intermediate Zoom Out — #86

**Target:** `docs/designs/86-memory-shows-the-profile-map-kept-up-to-date.md` (lines 1-65; unchanged since Stage 5)
**Standard:** `zoom-out-standard.md`
**Inputs:** Stage 5, 6 and 7 reports, #85 design, `ARCHITECTURE.md`, `AGENTS.md`, `DESIGN.md`; code checks in `lib/learning/questions.ts`, `lib/skills/reevaluate.ts`

| Reviewer       | Status                                |
| -------------- | ------------------------------------- |
| `egm-zoom-out` | completed (1 Blocker, 7 Major, 2 Nit) |

Focus: if every earlier recommendation were applied, what would #86 become, which recommendations conflict, and what is the smallest coherent shape.

## Verdict

About 45 earlier findings, applied as written, would turn #86 into three issues in one: a background map pipeline (tasks, coalescing, lock, watermark, shadow rebuild, budget rules), a retrieval rewrite across chat and every skill, and a map-editing page with a chat path per edit, plus Alternatives and Risks sections with a fix per risk. Several recommendations contradict each other. Most exist because of one choice: a model-built map that updates itself in the background, held to the budget. Remove that choice and about 15 findings no longer apply.

## Findings

### S8-1. Applying every recommendation makes #86 too big for one issue - Blocker

- **Scope:** whole document (growth lands in lines 32-65)
- The fixes for ZO-2/3/4/5/8/10 and CR-1/2/5/6/7/10 each add a mechanism, not a sentence. "Earn every addition" and ARCHITECTURE rule 1 apply to the design as a whole.
- **Recommendation:** Choose the shape (S8-9) first, then apply only the fixes it still needs.

### S8-2. Most earlier findings come from one choice: a model-built map that updates unattended - Major

- **Scope:** lines 26-28, 50-55, 59
- ZO-2, ZO-3/CR-3, ZO-4, ZO-6, ZO-14/CR-16, C-2, CR-6, CR-14, CR-15 all depend on `map_profile` calling a model on fact changes and daily.
- #85 already measures a no-model build (#85 line 105); its routing needs only names, spellings and fact links. If that build is good enough, the map is a domain function in `lib/knowledge/` next to `retrieve`, and `afterFactsChanged` rebuilds it inline the way it already calls `rankAllSearches()` (`lib/learning/questions.ts:39-47`): whole, free, milliseconds for 111 facts. The upward import, task, budget gating, watermark, coalescing and shadow copy all go; Update and Rebuild become one thing with no button.
- **Recommendation:** Default to "the map is built with no model", subject to #85's numbers; only gists and summary need a model (S8-5).

### S8-3. Stage 5's three answers to the budget problem conflict - Major

- **Scope:** line 26; ZO-3, CR-3
- "A change the user caused counts as on their say" breaks ARCHITECTURE's rule that on-say work shows its estimated cost first: every fact edit and every fact of an import would need a cost prompt. The fallback to today's search makes CR-6's shadow copy unnecessary.
- **Recommendation:** Deterministic layer + fallback to today's search for unmapped facts. Drop "counts as on their say" and the shadow copy.

### S8-4. Stage 7 asks for machinery Stage 5 says to delete - Major

- **Scope:** ZO-6 vs CR-6, ZO-4, ZO-14/CR-16
- Watermark, coalescing and the Update-now estimate only matter if incremental updates exist.
- **Recommendation:** Ship one full build; those drop out.

### S8-5. Only summary and gists need a model; their fixes should cost less than they are worth - Major

- **Scope:** lines 13, 26-28, 52; ZO-10, CR-13, CR-18
- Sentence flagging, per-sentence links and a feedback loop for a few sentences #85 may drop (summaries are credited last, #85 line 107).
- **Recommendation:** If #85 drops summaries, show none. If kept, build them in the existing daily pass held to the budget as `reevaluate` is (`lib/skills/reevaluate.ts:28`), check with `ungrounded` and drop failures. CR-18 is already covered by `lib/ai` placeholders. Put "correcting the summary" under Not doing.

### S8-6. Make user edits an input to the build, not a layer on top - Major

- **Scope:** lines 23, 45, 53, 60; ZO-5, ZO-9, CR-5, ZO-16
- In a no-model build, nodes are found by matching names and spellings, so edits are just more input: one row per user-named node with spellings, preferred name, hidden. Merge = add names as spellings; rename = pick the preferred spelling; hide = a flag that also leaves the node out of routing. A rebuild reads these rows, so nothing orphans and nothing needs re-matching; one way to name a node (rule 2).
- **Recommendation:** Keep spellings, rename, hide; define merge from them; drop "applied on top" and an orphaned-edits screen.

### S8-7. Line 21's boost and suggested-spelling controls pull in #85's whole "improves with use" system - Major

- **Scope:** line 21; CR-8, ZO-9
- Needs the used-facts record, suggestion generation and the weekly threshold reset (#85 lines 69-73), and raises the rule-7 approval question.
- **Recommendation:** Move to Not doing as a follow-up; the user's own spellings (S8-6) stay.

### S8-8. Amber gap nodes are a second way to show and answer gap questions - Major

- **Scope:** lines 15, 46, 61; CR-7, ZO-15
- `ask_gaps` already lists open questions with its own result component, and `answerQuestion` exists. Gap nodes need new requirement-to-node matching, a threshold and a "no" outcome — against "one way to do each thing".
- **Recommendation:** Show the existing `ask_gaps` component beside the map, or defer gap nodes until the routing matcher can match them for free. Remove or make conditional the Done-when at line 61.

### S8-9. The smallest coherent #86, and where the retrieval swap goes - Major

- **Scope:** lines 5, 9, 55, 63; ZO-7, CR-10
- If routing leaves #86, line 9's reason for the page goes too; if it stays, line 63 needs `recall` and the prompt-size cap.
- **Recommendation:** Two parts, in order:
  1. **Map store and routing** (own issue or first half of #86): no-model build in `lib/knowledge/`, rebuilt from the fact hooks; user-edit rows (S8-6); routing in `reply()` and skills with the fallback (S8-3); judged by line 63's token check.
  2. **Memory page:** one layout chosen in the prototype, with only its d3 package; the indented list for screen readers; a node panel reusing `FactRow`, with connections, "proves N requirements" and Ask in chat; spellings, rename, hide; learnings as today; optionally the summary (S8-5).
     For the conversation rule, the node card is one result component rendered in chat and on the page, with buttons for rename, hide and add spelling. Buttons add no tools, so the 22-tool cap keeps room for `recall`. Drop "one tool per edit".

### S8-10. Stage 7's new sections should not become where new scope arrives - Nit

- **Scope:** CR-1, CR-2
- **Recommendation:** Write Risks and limits as short limits pointing to Not doing. Alternatives need only the choices made: model vs no-model build, overlay vs build input, gap nodes vs questions list, routing bundled vs split.

### S8-11. The 768px breakpoint is a separate fix - Nit

- **Scope:** line 29; ZO-12
- **Recommendation:** List always available to screen readers; leave the narrow switch to the shell's future narrow layout; drop the 768px Done-when at line 62.

## Reuse confirmed

Stale-then-refresh within budget is already the pattern (`afterFactsChanged` + `reevaluate`); `ask_gaps` component and `openQuestions()`; `ungrounded` in `lib/ai/grounding`; `FactRow` (`components/profile/forms.tsx:87`).
