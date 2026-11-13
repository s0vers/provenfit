# Consolidated review — #85 Prototype: a profile map that decides what retrieval sends

Target: `docs/designs/85-prototype-a-profile-map-that-decides-what-retrieva.md` (127 lines, unedited during the review).
Mode: consolidated (uninterrupted), review only — no findings resolved, no edits to the design.
Split: no standard implementation header, so the split was set at line 89 ("## How the prototype runs"): FeatureRange 1-88, DetailedRange 89-127.
Goldfish context: ARCHITECTURE.md, AGENTS.md, design #86, and the code the doc names (`lib/knowledge/`, `lib/threads/reply.ts`, `lib/ai/`, `test/prompt-size.test.ts`, `evals/`). The doc has no Markdown links, so nothing was added automatically.

All 11 reviewer runs completed; none were "not run".

| Stage                      | Report                                                                   | Reviewers                                         | Raw findings  |
| -------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------- | ------------- |
| 5 Initial zoom out         | [zoom_out_report.md](zoom_out_report.md)                                 | zoom-out, inventive-catalyst                      | 1🔴 15🟡 10🟢 |
| 6 Comprehension            | [comprehension_report.md](comprehension_report.md)                       | comprehension                                     | 0🔴 9🟡 12🟢  |
| 7 Critic                   | [critic_report.md](critic_report.md)                                     | design, structural, style                         | 1🔴 23🟡 24🟢 |
| 8 Intermediate zoom out    | [intermediate_zoom_out_report.md](intermediate_zoom_out_report.md)       | zoom-out                                          | 1🔴 6🟡 5🟢   |
| 9 Implementation readiness | [implementation_readiness_report.md](implementation_readiness_report.md) | implementation-readiness, codebase-details, style | 7🔴 20🟡 17🟢 |

Claims checked against the code and found true: 6 chat facts, 6 rounds max, 20 remembered messages; `review_job` 8×4=32 facts; writers 40/40/80 on the first 2,000 chars; only `converse()` cache-marks; repeat calls cached within one turn only; `model_calls` cannot separate rounds; the `review_job` eval offers every fact to every requirement. I spot-checked: `retrieve` default `limit 8`, the 1,200-char history cap, `reviewJob.run` calling `saveReview` + `refreshQuestions()`, and the `provenfit_test` derivation in `vitest.config.ts`.

## Overall verdict

**Not ready to build. Revise by cutting, then specify the run.** The question in "Why" is narrow (what does a map save beyond cheap fixes?), but the doc answers five more questions besides it. Most Majors trace to those extra sections. What remains after cutting is a measurement plan that does not yet say where the data lives, which code paths run without touching live data, or how answers are graded.

## Action items

### 🔴 Blockers

**A1. Cut scope to the question #86 needs answered.** (ZO-1, IZ-1, ST-3, IC-10)
Keep: snapshot + labels, baseline, cheap fixes, a gate, the map built two ways with gists and a top summary, techniques 1, 5, 6, build and update cost. Move to their own issues: the embedder/reranker bake-off (50-63), learning from use (65-80), earlier answers (87), the `pick_jobs` node score and `ats_check` spellings (43, 98, 115-116). Keep the outline + `recall` only as one optional variant. Try techniques 3 and 4 only if they are nearly free on the existing labels. This removes roughly a third of all findings (list in IZ-1).
_Decision for the user:_ #82 put cross-chat reuse and earlier answers in #85 (line 84). Moving earlier answers out overrides that. Keeping `fetch_page` reuse as a cheap fix does not.

**A2. Run against a copied database through side-effect-free seams.** (CB-2, CB-3, IR-3)
`retrieve` and `rankMatches` are SQL, so a file or in-memory snapshot cannot run "today's code". Running through `reviewJob.run`, the writers or `rankMatches` writes `matches`, documents, questions and `model_calls` on live data, and counts prototype spend against today's budget. Copy into a second database (e.g. `provenfit_prototype`, the `vitest.config.ts` pattern). Call `reviewPosting(…, lookup, …)`, `writeDocument`, `checkClaims`, and `converse` with stub callables (`evals/chat.eval.ts`). Define which rows count, and record the query behind 111/87/24/881.

**A3. Define how quality is graded.** (IR-4, CB-11, IR-5, CB-6, IC-14)
Say who or what judges "needed a fact and did not get one", "wrong proof" and "wrong answer" (comparison against labels, the user, or a named model judge with its tier), and the label schema. Fix one requirement list per posting so labels don't drift; requirements are re-extracted by a model on every run today. Write labels from facts before the map exists. The user checks a stated sample without seeing the map's output. State how staleness is induced, if it is measured at all.

**A4. Make the steps and the report agree, and say where the report lands.** (IR-1, CB-1, SD-1, ZO-8, CO-1, IR-2, CB-9)
"Three steps" heads five; "Done when" asks for three. After A1 the steps become baseline → cheap fixes → gate → map → report. Name the report path on master (e.g. `docs/designs/85-report.md`), the prototype's file boundary (`evals/` or a script), the files it touches, and the `.gitignore` entry (CB-8).

### 🟡 Major

**A5. Add a go/no-go gate after the cheap fixes, and widen what the cheap fixes cover.** (ZO-2, IZ-5, IC-2, SD-2, IR-13)
Stop after step 2 if what is left for the map is below a stated share. Add tuning the fixed limits (6/8/32/40/80) and the history settings (`remembered`, `rememberedChars`) to step 2. History is already cut down to 1,200 chars per older message and `[used X]` for tool output, so it is not untouched, but nothing measures it. Give "if the cheap fixes save tokens" (line 125) a bar, and set how many runs each configuration gets.

**A6. Say which provider path the cache fix is measured on.** (IC-2, IZ-6, CB-4, IR-7)
A gateway skips the cache mark by design and never reads the cache back (ARCHITECTURE "Spending once"). Most skill prompts are also below the provider's minimum cacheable length. Otherwise a zero saving gets blamed on the wrong cause, and the map looks more needed than it is.

**A7. Keep ranking boosts and automatic threshold changes out of #85. Do not amend Rule 7 to fit them.** (ZO-4, IC-3, DE-7, ST-4, SY-3, SY-4, IZ-3)
Boosts move facts across the cutoff, so they change what the model sees: that is learning without approval. Cutting them (A1) removes the conflict. If they come back, they come back under the approval rule. **Linked fix in #86:** line 21 promises "the retrieval boosts and suggested spellings from #85". That line needs editing if they are cut (IZ-4).

**A8. Route with whole-word matching, and keep gists from passing as facts.** (DE-5, IZ-8, IC-6, ZO-11, IC-5, DE-6, SY-2)
Use `mentions` (`lib/jobs/terms.ts`), not substring `stated`, for routing. Otherwise "go ahead" routes to Go and "upgrade" to pg. Ground only canonical names with `stated`, and take spellings from an alias list that extends the existing one rather than adding a second. Make gists extractive and compute summary counts in code. That gives the no-model build gists too, so the two builds can be compared. Tell the model gists are not citable evidence. Line 30 should also stop claiming that only the summary layer costs a model call.

**A9. The outline + `recall` variant has to respect the prompt cap and the cache.** (ZO-3, IC-7, DE-1, IZ-10)
22 callables today; `recall` makes 23 unless `retrieve` leaves. A per-user outline in the instructions breaks the "instructions stay the same" rule (`reply.ts:158-159`) and is never measured by the size test. Put it with the facts and count its characters. Delete "or that cap is raised on purpose".

**A10. Any threshold that stays needs a real score and a held-out split.** (ZO-5, IC-1, DE-2, DE-3, IR-9, IC-4)
RRF scores depend only on rank (~0.033 for every top hit), so a cutoff on them is a fixed limit in disguise. Gate on the node match or a reranker score, fit on one part of the labels and test on another, and treat a difference of a fact or two as a tie (IZ-11: significance testing is too much for 111 facts).

**A11. Specify the two map builds and the update test.** (IR-8, CB-12, CO-5, DE-N1)
No-model build: the source of the technology list and the matching rule. Fast-tier build: a named call with a timeout, an output schema, batching, and the grounding check. Update test: which five facts change, and how. Hook wiring is #86's job (IZ-9). Drop the hook sentence on line 26 and keep only the cost measurement.

**A12. Specify the eval inputs and the per-round record.** (IR-5, IR-11, CB-6, IR-12, CB-5, CB-7)
Give the number of scripted conversations and the cases they must cover. Name the postings for the review eval and the `lookup` seam it uses. Per-round records hook the `finish-step` branch in `converse`. Say whether to change it or wrap it, and keep the records off `model_calls`. If the 30-job ranking marks survive A1, do not store them as `feedback`: `rankMatches` already lowers postings similar to unfit feedback.

**A13. If the bake-off survives as its own issue,** carry over DE-4/CB-10 (per-model prompts, truncate then renormalise, a parameterised `embed`), DE-N2 (EmbeddingGemma ships under the Gemma Terms, not Apache 2.0), DE-N3 (rerank the fused list, not the embedding results alone), DE-N4/ST-6 (a plan and an owner for the re-embed switch-over), and ZO-7 (job-ranking agreement as part of the measure).

### 🟢 Nits

**A14.** Link ARCHITECTURE.md rather than defining facts, tiers, gateways, learnings, `ask_gaps` and the product rule inline. That settles most comprehension findings (CO-3, 6, 8, 10-14).
**A15.** Define or link "pstack's Prototype playbook", and name the branch (CO-2, IR-N1, SD-N1, CB-N3).
**A16.** Name where 8 comes from: `retrieve`'s default limit. Don't delete it (CO-18, ST-N2, IZ-11).
**A17.** Describe each technique by what it does, and link or drop the 13 paper acronyms. Drop "advanced" and "inference-time" (ZO-9, SY-1, ST-N4).
**A18.** Remove "each fact sent once" from technique 6. Step 2 already does it, so it would be credited twice (SY-7).
**A19.** Formatting: line 60 renders inside the bge-small bullet; bold labels are mixed in "Left out"; the table cell on line 13 is overloaded; the heading on line 9 has a status note in it; "Measured" reads as a phase; line 126 belongs under step 1 (ST-N1, N3, N6, N7, SD-N7, N8).
**A20.** Wording: "reset" should be "recalculated", "shows the mechanism works" should be "tests whether", "33M" should be "33M parameters", "about 30" should match "30"; say which agent writes the labels (SY-4, SY-5, SY-N, SD-N).

## Findings judged overstated

- **ST-1** (no Risks section, 🔴), lowered to 🟢: five of its six risks come from sections A1 cuts, and nothing in the prototype reaches users. Instead, add to "Done when": for each technique recommended, the report names its main risk and the number that would show it (IZ-2).
- **DE-11 / ST-2** (Alternatives), narrowed: the alternative that matters, "no map, tuned limits", is step 2. HyDE and synonym tables would add new scope (IZ-2).
- **ST-5 / DE-10 / IC-11** (component placement, hook contracts) belong to #86, not to a throwaway in-memory prototype (IZ-9, IZ-11).

## Traceability matrix

| Action     | Source findings                                                      |
| ---------- | -------------------------------------------------------------------- |
| A1         | ZO-1, IZ-1, ST-3, IC-10, ZO-6, ZO-7, ZO-10, ZO-12, IZ-7, IR-6, IR-10 |
| A2         | CB-2, CB-3, IR-3, IR-N5                                              |
| A3         | IR-4, CB-11, IR-5, CB-6, IC-14, CO-9, SD-N2                          |
| A4         | IR-1, CB-1, SD-1, ZO-8, CO-1, IC-13, IZ-12, IR-2, CB-8, CB-9         |
| A5         | ZO-2, IZ-5, IC-2, SD-2, IR-13                                        |
| A6         | IC-2, IZ-6, CB-4, IR-7                                               |
| A7         | ZO-4, IC-3, IC-4, DE-7, ST-4, SY-3, SY-4, SY-5, IZ-3, IZ-4           |
| A8         | DE-5, IZ-8, IC-6, ZO-11, IC-5, DE-6, SY-2, IC-12, DE-N1              |
| A9         | ZO-3, IC-7, DE-1, IZ-10, IR-N3, CO-19                                |
| A10        | ZO-5, IC-1, DE-2, DE-3, IR-9, IC-4                                   |
| A11        | IR-8, CB-12, CO-5, DE-10, IC-11, IZ-9, IR-N4                         |
| A12        | IR-5, IR-11, IR-12, CB-5, CB-6, CB-7, CB-N2, DE-8, IC-8              |
| A13        | DE-4, CB-10, DE-N2, DE-N3, DE-N4, ST-6, ZO-7, SY-6, IR-N2            |
| A14        | CO-3, CO-4, CO-6, CO-7, CO-8, CO-10..CO-17, CO-20                    |
| A15        | CO-2, IR-N1, SD-N1, CB-N3                                            |
| A16        | CO-18, ST-N2, IZ-11                                                  |
| A17        | ZO-9, SY-1, ST-N4                                                    |
| A18        | SY-7                                                                 |
| A19        | ST-N1, ST-N3, ST-N6, ST-N7, SD-N7, SD-N8                             |
| A20        | SY-4, SY-5, SY-N1..N12, SD-N3..N6, CO-21                             |
| Overstated | ST-1, ST-2, DE-11, ST-5, DE-9 (moves with A1), IC-9 (moves with A1)  |
