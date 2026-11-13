# Round 2 consolidated review — #85 Prototype: a profile map that decides what retrieval sends

- **Target:** `docs/designs/85-prototype-a-profile-map-that-decides-what-retrieva.md`. It is 411 lines after the round-1 rewrite, and nothing was edited during this round.
- **Mode:** a consolidated run with no stops, review only.
- **Split:** at line 141, "How the prototype runs": FeatureRange 1-140, DetailedRange 141-411. The doc now has `## Implementation plan` at line 305, but lines 141-304 are run-plan detail of the same kind round 1 audited as DetailedRange, so I split at 141 to keep the rounds comparable.
- **Goldfish context:** ARCHITECTURE.md, AGENTS.md, #86, #82 and `followups/85.md` (the doc now links all of these), plus the code it names.
- **Settled decisions:** passed to every reviewer as settled. These are follow-ups #99-#101; earlier answers and cross-chat reuse measured last, if spend allows; the no-model build ships; the 15%/90%/10%/1,500-character thresholds; a spend cap set after the first baseline. No reviewer reopened one. The findings below that touch them (R2-ST-2/R2-IZ-3 on postings as input, R2-IR-3 on enforcing the cap) concern mechanics, not the decisions.

All 11 reviewer runs completed.

| Stage                      | Report                                                                   | Raw findings                  |
| -------------------------- | ------------------------------------------------------------------------ | ----------------------------- |
| 5 Initial zoom out         | [zoom_out_report.md](zoom_out_report.md)                                 | 1🔴 9🟡 10🟢                  |
| 6 Comprehension            | [comprehension_report.md](comprehension_report.md)                       | 0🔴 5🟡 9🟢                   |
| 7 Critic                   | [critic_report.md](critic_report.md)                                     | 1🔴 16🟡 30🟢                 |
| 8 Intermediate zoom out    | [intermediate_zoom_out_report.md](intermediate_zoom_out_report.md)       | 2🔴 4🟡 4🟢                   |
| 9 Implementation readiness | [implementation_readiness_report.md](implementation_readiness_report.md) | 1🔴 (+1 downgraded) 32🟡 29🟢 |

I checked these claims against the code myself:

- **GitHub facts carry only the short repo name.** `import-github.ts` writes facts like "Built quill-ui…", and `mentions` turns `owner/quill-ui` into `owner quill ui`, which those facts never contain.
- **#86's `route()` is a different shape.** It puts the map's facts first, fills from `retrieve(…, 40)` and cuts at fact counts (#86:144-158). #86 also has a model write the gists (#86:37, 212), and it still changes `ats_check` (#86:161, commit 6).
- **Test setup would empty the copy.** `test/migrate-database.ts` truncates every table, and test mode loads it.
- **`model_calls.task_id` is a foreign key to `tasks`.**
- **Nothing writes `tasks.trace`.**

## Overall verdict

**Much improved. Not yet ready to start.** The rewrite fixed round 1's scope problem, and most of the growth from 127 to 411 lines is the run specification round 1 asked for. Three problems would still make the numbers wrong or the plan impossible to carry out as written:

- #85 measures a different routing from the one #86 builds.
- Project nodes, which cover 87 of the 111 facts, get no facts.
- The requirement labels need a model call that the plan forbids at that point.

Most of what is left takes a sentence each to fix, and several fixes cut lines rather than add them.

## Findings, most severe first

### 🔴 Blockers

**B1. #85 measures a routing that #86 does not build.** (R2-IC-1, R2-IZ-1, R2-ZO-1, R2-DE-2)

- **What differs:** #85 _replaces_ `retrieve`, cutting at a character cap and falling back only when nothing matches. #86's `route()` puts the map's facts first, _fills_ from `retrieve(…, 40)` and cuts at today's fact counts.
- **What that costs:** at today's caps the fill shape sends exactly as many facts as today, so it saves nothing. Its only possible gain is that ordering the map's facts first lets a lower cap keep the needed facts. #86's entry verdict and its Done-when token check (#86:260) would compare against a number measured on a different algorithm. The `recall` variant also removes `retrieve` in the middle of a turn, which drops the coverage #86:151 guarantees.
- **Fix, in #85:** make #86's fill shape technique 1, run at each cap in step 3's sweep. That is code only, with no model call. Credit replace-routing and the character cap as a variant layered on top. Item 1 then answers either "fill at cap N" or "#86's `route` changes to replace", and item 3 names the cap's unit.

**B2. Project nodes get no facts.** (R2-DE-1, R2-IZ-2, R2-ST-3, R2-CB-2; confirmed)

- **What's wrong:** line 72 names a project `owner/repo`, but `import_github` facts name only the short repo name. `mentions` therefore finds no fact for the node, `stated` drops it, and line 47 forbids adding the short name as a generated spelling.
- **Impact:** 87 of the 111 facts are GitHub facts. Project routing, the "uses" edges, the node-recall comparison and report items 4-5 would all be wrong, and #86:59 inherits the rule.
- **Fix, one sentence:** a project's facts are its document's chunks, joined by document. Its name is the short repo name, and the full name is a spelling made by rule (an exception to line 47). Generic repo names get the same handling as common words.

**B3. Requirement labels need a model call the plan forbids at that point.** (R2-IR-1, R2-SD-1)

- **What's wrong:** labels hold "the requirement as read once" by `readRequirements`, which is a fast-tier call. Step 1 says nothing calls a model, and the split arrives in commit 4, after the labels in commit 3. Lines 211-212 also have the labeller read stored reviews, which are model output, while lines 172-173 say "from the facts alone".
- **Fix:** take the fixed requirement list from each stored review's `requirements[]`. That needs no model call and removes the ordering problem. Then state that the labeller sees those requirement texts, and drop "from the facts alone".

### 🟡 Major: design

**M1. Postings as a build input.** (R2-ZO-3, R2-IC-2, R2-DE-3, R2-ST-2, R2-IZ-3)

- **What's wrong:** the GSAP rule makes the map change as jobs arrive. #86's out-of-date check and node keys can't see that, and a frozen copy can't show it.
- **Fix, in #85:** run discovery once, when the technology list is written, and save the terms into the list. Or drop the rule. Line 64 then reads "a pure function of the facts and their documents".

**M2. The common-word rule can't be built on `mentions`, and `stated` is a substring test.** (R2-IC-3, R2-ZO-6, R2-DE-N1, R2-DE-N2, R2-CB-3, R2-CB-4)

- **What's wrong:** `mentions` lowercases, strips `.js` and matches plurals. As a result `mentions("Go ahead","Go")` is true, "what's next?" routes to Next.js, and "reacts" matches React. `stated` finds "Go" inside "Google".
- **Fix:** name a case-sensitive check that runs before `mentions`, reusing `startsSentence` from `lib/ai/grounding.ts`. Use whole words for the fast-tier name filter. Report the true matches the rule loses ("Go is my main language") next to the wrong routes. #86:244 should then defer to the report.

**M3. No rule for what a tie means.** (R2-ZO-4, R2-IZ-6, R2-SD-4)

- **What's wrong:** techniques 3-6 each touch only a few held-out turns, so ties will be common, and the tie rule is stated two ways (lines 219 and 393).
- **Fix:** state it once and add "a technique that ties does not ship". Give item 6 a criterion too ("if it earns a place", R2-SD-5).

**M4. Fast-tier batches have no merge rule.** (R2-DE-5, R2-IC-10)

- **Fix:** limit `kind` to the enum on line 41. Merge batches by lowercased name plus spellings. Compute edges after the merge, in code.

**M5. Personal-detail nodes can't be measured.** (R2-DE-4)

- **What's wrong:** the snapshot has no `profile` facts.
- **Fix:** read `other` and `resume` as well, or say the rule is untested on this profile.

**M6. The writers have no fallback.** (R2-ST-4, R2-DE-N4)

- **What's wrong:** a posting that matches no node leaves the resume with zero facts.
- **Fix:** state what the writers fall back to.

### 🟡 Major: run mechanics

**M7. The harness isn't "today's code".** (R2-IR-6, R2-CB-7)

- **What's wrong:** `reply()` builds its input inline from the facts, `githubNote()`, `setupNote()` and `retrieve(asked.slice(0, 2000))`.
- **Fix:** extract a helper the harness calls, or state that the baseline leaves those notes out. Otherwise item 8's baseline for #86 is off.

**M8. Spend, the cap and the direct-key run have no mechanism.** (R2-IR-3, R2-CB-9, R2-CB-10)

- **What's wrong:** the copy's `model_calls` already holds every live row from before the copy, so a plain sum overcounts. `task_id` is a foreign key, so a run can't pass a made-up id. Harness calls also need `unattended: false`, or the empty budget in the copy throws.
- **Fix:** sum after the snapshot time, or insert a `tasks` row per run. Say which code checks the cap before each configuration, and where the cap is stored. Say how the direct key is set: by editing the copy's settings or by overriding `modelFor`.

**M9. Copy script, guard and vitest mode.** (R2-IR-8, R2-IR-9, R2-CB-11, R2-CB-12)

- **Copy script:** it has no command (`tsx` is not installed, and `@/` aliases resolve only under vitest). It must connect to `provenfit`, which the guard refuses. Reuse `docker compose exec -T db pg_dump …` and run `createdb` first. Commit 2's check races the running app, so check the copy against its own snapshot instead.
- **Vitest mode:** the `prototype` mode needs a `testTimeout` and a command. It must not reuse test mode's `setupFiles`, because `migrate-database.ts` truncates every table and would empty the copy.
- **Guard test:** it has no file.

**M10. Configuration switches and cheap-fix details.** (R2-IR-2, R2-IR-4, R2-IR-5, R2-CB-5, R2-CB-6, R2-CB-8)

- **Switches:** name a switch and its default for each change. Only `reply.ts` takes parameters today.
- **Tuned limits:** give the candidate values and the rule that picks one.
- **History fix:** it can't take effect at about 4 turns per conversation, and the harness bypasses `messagesIn`. Either give values plus a conversation long enough to matter, or drop the fix.
- **`readRequirements`:** it needs a `context` argument. `reviewPosting` must stay as a wrapper, because `reevaluate`, the skill's `run` and the eval still call it.
- **`checkClaims` dedupe:** it also changes `interview-prep`, which is not measured.

**M11. The eval set has no author or selection rule.** (R2-IR-7)

- **Fix:** say who writes the 12 scripts and when. Say which 8 postings and which 4 resumes are used, by what rule, and how they split across the halves.

**M12. The gate's S depends on which tools the model called.** (R2-IR-10)

- **What's wrong:** `offline.run.ts` can reproduce S only from stored per-round records.
- **Fix:** say so, and name the half the gate and the 10% bar are computed on.

**M13. `recall` is unspecified.** (R2-IR-11, R2-CB-N5)

- **Fix:** give its file, schema and description. Say whether it is registered, and check it against the 260/6,500-character limits in the prompt-size test.

### 🟡 Major: safety checks and reproduction

**M14. The live-database check misses the likely leak.** (R2-IR-12, R2-CB-N4)

- **What's wrong:** a leaked `chat`, `review-job` or `read-requirements` call would not show.
- **Fix:** record the live row counts and max `created_at` of `model_calls`, `chunks`, `documents` and `messages` before step 2, and assert nothing newer exists at the end.

**M15. The personal-data guard has gaps on master.** (R2-IR-14, R2-IR-15, R2-CB-13)

- **What's wrong:** `.prototype/` is ignored only on the branch. `no-personal-data.run.ts` can't run on master, and it matches only the first 40 characters of facts.
- **Fix:** add the ignore line to master in the report commit. Run the check from the branch against master's files. Add contact values and posting titles, and handle facts shorter than 40 characters.

**M16. Dropping the copy breaks reproduction of #86's baseline.** (R2-IR-13, R2-CB-14)

- **Fix:** keep the copy, or a `pg_dump` file in `.prototype/`, until #86 has measured.

### 🟡 Major: clarity

**M17. Unclear terms.** (R2-CO-1..5, R2-SY-1..8, R2-SD-2, R2-SD-3)

- **The three builds:** "with and without the model layer" could mean two builds or four. Name them.
- **"Label":** it means both the eval labels and the F1-F20 fact ids. Call the ids "fact tags".
- **"On the existing labels only":** say "graded in code only".
- **Line 102:** the clause is garbled.
- **"The list":** name each of the three lists.
- **"Spend cap":** define it as a prototype-only limit, distinct from the product's Budget.
- **"Settles how #86 builds":** this contradicts the settled no-model build.
- **Gateway sentence:** it applies only to the gateway case.
- **Reuse:** it is written as existing, then made conditional.
- **Certification rule:** unclear.
- **The local model:** name it.
- **"The resume stands for CVs":** line 236's limits contradict this.
- **"32 requirements":** it should say "at most 32".

### 🟢 Nits and cuts

- **N1. Cut the timing sum from "task traces".** No code writes `tasks.trace`, and the 10% decision doesn't need timing. (R2-CB-1, a Blocker downgraded by me; R2-DE-N6, R2-IZ-9)
- **N2. Cut moving `titles.ts` into the routing list.** It would make "dev" route in chat. (R2-ZO-7, R2-IZ-9)
- **N3. Collapse the three follow-up lists into one, and drop the process history.** (R2-ST-N4, R2-SD-N)
- **N4. Item 6 should say gists are copied and need no model.** Item 7 should ask about #86's 200 ms on-read budget. (R2-DE-N8, R2-IC-7)
- **N5. Fix the rebuild check's pass condition.** "Only nodes those facts touch change" conflicts with gists picked by neighbour count. Count node sets and fact links, and report gist changes separately. Give the gist tie-break a final key (fact id). (R2-IC-6, R2-DE-N3)
- **N6. Clean up the node and edge rules.** Company is not a node kind. Role facts need the full "Title at Company" phrase. (R2-DE-N3)
- **N7. Complete the token table.** It lacks `interview_prep` and `reevaluate`. (R2-DE-N5)
- **N8. Mark the earlier-answer threshold as indicative.** It is fitted on 2-3 repeats. (R2-DE-N7)
- **N9. Collect the alternatives in one short block.** Lowered from 🟡, because step 3 already makes the "no map" comparison. (R2-ST-1, R2-DE-N9)
- **N10. "Send every fact" is one more value in step 3's sweep.** Lowered from 🟡. (R2-ZO-5)
- **N11. Labelling is a coding-agent session, not a Provenfit call.** Lowered from 🟡. Reword step 1 to "no Provenfit model call". (R2-IC-5)
- **N12. Commit order.** `offline.run.ts` is needed in commit 5 but arrives in commit 6, and `grade.ts` appears in no commit. (R2-CB-N1)
- **N13. The cache mark in `generate()` needs the `instructions` form.** Each per-round sum matches its row only on successful runs and only with `usageOf`. (R2-CB-N2, R2-CB-N3)
- **N14. Wording and formatting polish.** (R2-CO-6..14, R2-SY-N, R2-SD-N, R2-ST-N1..N6)

### Changes that belong in #86, not #85

Out of scope for this review, but found here. These are for the #86 review or the next edit of #86.

| Conflict                  | Change                                                                              |
| ------------------------- | ----------------------------------------------------------------------------------- |
| Gists                     | #86:37 and :212 should adopt copied gists; `describeMap` then writes summaries only |
| `ats_check` / `pick_jobs` | #86:161, commit 6 and line 73 still use them; remove them and point to #101         |
| Common words              | #86:244 should defer to #85's report                                                |
| Outline placement         | #86:24 should stop asking whether the outline goes in the instructions              |

## Round-1 Blockers and Majors: where they stand

| Round 1                                                 | Status                  | Evidence in the revised doc, and what's left                                                                                                                                                                                                     |
| ------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **A1 🔴 Scope cut**                                     | **Resolved**            | The bake-off, learning from use and `pick_jobs`/`ats_check` moved to #99-#101; earlier answers and reuse run last. Leftovers: postings as an input (M1) and the `titles.ts` move (N2).                                                           |
| **A2 🔴 Copied database, seams with no side effects**   | **Partly**              | The copy, guard, seams and "which rows count" are specified (149-168). Open: how the copy script runs, and the guard clash (M9); test setup that would empty the copy (M9); the harness prompt (M7); summing spend (M8).                         |
| **A3 🔴 Grading defined**                               | **Partly**              | Grader table, label schemas, fixed requirements, blind sample and relabel rule are added (170-201). Open: requirement labels need a forbidden model call, and the labeller's inputs contradict each other (B3).                                  |
| **A4 🔴 Steps, report path, files**                     | **Resolved, with gaps** | Seven numbered steps, a report path, a file table, a commit order and `.gitignore`. Gaps: the ignore line on master, the personal-data check on master (M15), the guard-test file (M9).                                                          |
| **A5 🟡 Gate and wider cheap fixes**                    | **Partly**              | The S/C gate, the 10% bar, limit tuning and a history fix are in. Open: no rule for picking limits, a history fix that can't take effect, and which half the gate uses (M10, M12).                                                               |
| **A6 🟡 Cache provider path**                           | **Resolved**            | 240-244: the gateway zero isn't counted, and the mark is measured only with a direct key. Mechanism for the direct key is still open (M8).                                                                                                       |
| **A7 🟡 Boosts out; don't amend Rule 7**                | **Resolved**            | Moved to #100 "under the approval rule".                                                                                                                                                                                                         |
| **A8 🟡 Whole-word routing; gists not facts**           | **Partly**              | `mentions` is used, gists are copied facts, summaries are built from counts, and a not-evidence heading is added. Open: the capital rule can't be built on `mentions`, `stated` is a substring test (M2), and #86 still has a model write gists. |
| **A9 🟡 Outline and `recall` within the cap and cache** | **Mostly resolved**     | The outline goes with the facts, capped at 1,500, and `recall` replaces `retrieve` (115-118). Open: no `recall` spec (M13), and mid-turn coverage is lost compared with #86 (B1).                                                                |
| **A10 🟡 Real score; held-out split**                   | **Resolved**            | The score threshold was dropped ("Not doing", 390-391); everything is fitted on one half and reported on the other (215-216).                                                                                                                    |
| **A11 🟡 Map builds and update test**                   | **Partly**              | Both builds are specified, and the rebuild test covers five kinds of change. Open: project nodes get no facts (B2), postings as an input (M1), no batch merge rule (M4), personal details (M5).                                                  |
| **A12 🟡 Eval inputs and per-round record**             | **Partly**              | Counts and coverage of the scripts, `onRound`, and records kept out of `model_calls` are specified. Open: who writes the scripts and how postings are picked (M11), the harness prompt (M7).                                                     |
| **A13 🟡 Carry-over to the bake-off issue**             | **Moved**               | Now #99. I did not check that `followups/85.md` carries per-model prompts, the licence, rerank placement and the re-embed switch-over.                                                                                                           |

The three new Blockers did not exist in round 1. B1 and B2 come from the rewrite's added detail: #85 now specifies its routing and its no-model build exactly, which exposes their conflicts with #86 and with how `import_github` writes facts. B3 comes from the new fixed-requirements design.
