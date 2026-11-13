# Consolidated review: #87 Prototype: a turn as visible steps that can resume

Target: [`docs/designs/87-prototype-a-turn-as-visible-steps-that-can-resume.md`](../87-prototype-a-turn-as-visible-steps-that-can-resume.md) (71 lines, unchanged during the review).
Mode: consolidated report, run without checkpoints. Review only: nothing in the design doc was resolved or edited.

## How it ran

| Stage                      | Reviewers                             | Status         | Report                                                             |
| -------------------------- | ------------------------------------- | -------------- | ------------------------------------------------------------------ |
| 5 Initial Zoom Out         | egm-zoom-out, egm-inventive-catalyst  | both completed | [zoom_out_report.md](zoom_out_report.md)                           |
| 6 Comprehension            | egm-comprehension (document only)     | completed      | [comprehension_report.md](comprehension_report.md)                 |
| 7 Critic                   | egm-design, egm-structural, egm-style | all completed  | [critic_report.md](critic_report.md)                               |
| 8 Intermediate Zoom Out    | egm-zoom-out, given stages 5-7        | completed      | [intermediate_zoom_out_report.md](intermediate_zoom_out_report.md) |
| 9 Implementation Readiness | —                                     | **not run**    | —                                                                  |

- **Stage 9 was not run.** The document has no implementation-plan section, so DetailedRange is N/A. The skill runs stages 5-8 only in that case. The codebase-accuracy checks that Stage 9 would make were covered anyway: four reviewers checked the "Today" claims against the code, and all of them hold.
- **How reviewers were run.** Each reviewer was spawned directly from the main context in a fresh context, with one round per stage. The review loop's resolve step was skipped, as this run was asked to do.
- **GoldfishContext.** Every stage except 6 got ARCHITECTURE.md, AGENTS.md, the #85 design, `lib/worker/tasks.ts`, `lib/threads/index.ts`, `lib/threads/reply.ts` and `lib/db/migrations/0001-initial.ts`. The document has no Markdown links, so Step 1.3 added nothing. These files were chosen because the document names them or depends on them.
- **Claims verified directly.** The claims behind A1 were checked here in `reply.ts` and `index.ts`.

Raw counts before deduplication: 3 Blockers, 43 Majors, 48 Nits. They collapse to the 2 Blockers, 9 Majors and 9 Nits below.

## Overall judgement

The problem is real and the "Today" section is accurate. The opening check (L28), leaving step editing out (L46) and the cost cap are sound. The plan is not ready to build, for two reasons.

The first is that it misses that resume mostly exists already. Tool and skill results are stored as messages while the turn runs, and only Try again deletes them. The plan never measures that baseline, and it designs a second store (`tasks.trace`) for the same record.

The second is that the matrix is too large for $3 and has confounds that would make the numbers misleading. Stored results make run order decide cost. The plan tool runs into the 6-round cap and the 22-tool test.

The stages disagree on whether to add detail or cut scope. Stage 8 argues for cuts, and this synthesis agrees on the measurement questions. Cutting the Go gate and the history experiment is a product call for the author, because those came out of the design conversation, so they are listed as decisions, not as fixes.

## Action items

### 🔴 Blockers

**A1. Measure the resume that already exists, and design resume around stored messages.** (L13-15, 44-45, 48-53, 60)

`reply.ts` stores each tool call as a `tool` message and each skill result as a message during the turn. Neither a failure, Stop nor a restart deletes them; only `dropLastReply` does (`index.ts` L115-131). `messageLine` already renders them as `[used X]` and `[ran kind: brief]`.

So "carry on" after a failure already resumes from step accounts. Try again from here can be `dropLastReply` that keeps the failed turn's tool and skill messages, and Continue can be a message.

Do these:

- Add this path as the resume baseline. L60 compares resume only against a full re-run.
- Say why the plan needs `tasks.trace` on top of it, or drop the trace. The trace is a second record of the turn, and rewind and Try again don't keep it in step with messages.
- Measure the known gap: `[used fetch_page]` drops the tool's output, so a resumed turn may fetch the page again.

This one item also settles several others: two owners for a turn's record, when the trace is written, restart-resume, who writes the short accounts, and what a "step" is in versions with no plan.

**A2. Make the runs comparable.** (L57-61, 66)

Four confounds:

- **Stored results.** "Spending once" returns reviews and documents already stored. Whichever version runs first pays for `review_job` and `build_resume`, and the later ones get them almost free. Reset to the same snapshot before each run (#85 L95), or report skill cost apart from the chat loop.
- **Round cap.** The flagship conversation needs about five rounds in a row, and `maxRounds = 6` (`generate.ts` L229). A `plan` call plus its updates can cut the turn off, so version 2 would look worse for a reason that has nothing to do with planning. Raise the cap equally for every arm, or count plan rounds separately.
- **Tool-count test.** `test/prompt-size.test.ts` caps the tool list at exactly 22, and adding `plan` breaks it. Raise the cap on purpose, as #85 did.
- **Correctness.** Every metric is cost, tokens or time, so a version can win by skipping work. Check that a resumed turn ends with the same cards and job ids as an uninterrupted run.

### 🟡 Major

**A3. Fit the matrix to $3.** (L17-22, 57-66)

The plan has about seven variants × five conversations, plus failure, resume and re-run for each, plus two ten-turn history runs. All of it goes through a gateway with no cache, and the reviews run on the smart tier. One run per cell would likely pass $3, and the plan names no priority when the cap stops it.

Stage 8 proposes a 2×2: plan tool on or off × notes on or off, with today's loop as off/off. It drops version 3 and the separate planner, measures resume on the two no-notes cells, sets a run order, and reports any cell not reached as not measured. At minimum, rank the arms.

**A4. Version 3 is undefined and overlaps skills.** (L21)

The plan does not say who picks "only the context that step needs". Design #85 gives that job to the profile map, which #86 builds. Skills already run as their own calls with their own context. Either define version 3's context rule and report it with and without retrieval, or drop it and list it under "considered, not tested".

**A5. Decision: the history experiment cannot give its promised result.** (L30-37, 63, 70)

The only provider measured is the user's gateway, and it never reads the cache back. On it, full history can only cost more, so "full history where cache reads work" (L37, L70) rests on nothing this prototype measures. The full-history arm is also a build, not a setting. `converse` sends one prompt string, and replaying thinking needs provider-native message arrays and signed thinking blocks.

Options:

- cut the experiment to "Left out" (Stage 8's choice);
- add a direct provider that reads its cache;
- narrow the recommendation to the gateway.

The section also points to "the diagram's turns 1.1-1.3 / 2.1", and no diagram is in the document or linked from it.

**A6. Decision: the Go gate is new product work inside a measuring prototype.** (L43)

Nothing in `lib/` estimates a skill's cost today. `tasks.state` has no paused state, so a task waiting on Go either locks its thread and fails on restart, or ends and needs a resume. The scripted runs would need to approve automatically. ARCHITECTURE.md L49-50 asks only that the estimate be shown first, not for a wait.

Options:

- move it to #88 (Stage 8's choice);
- keep it, and specify the waiting state, the estimator and scripted approval.

If it stays, Inventive Catalyst suggests running the steps that need no approval first and pausing only at the first step that does, since the search and ranking are what make the writing estimate meaningful.

**A7. Remove or pin down the dependency on #85.** (L24, 53)

#85's per-round records and reuse across chats live on a throwaway branch. Nothing guarantees they are on master when #87 starts. "Where it has shipped" (L53) also conflicts with L3, which says the issues are built in order. `turnsSpent` already gives tokens, cost and time per task, and rounds can be counted from the stored messages. Either drop the dependency or name the base branch.

**A8. Privacy of recordings and screenshots.** (L64, 70)

They show the user's real facts and jobs. Adopt #85's rule: recordings, screenshots and the snapshot stay local and git-ignored, and only the numbers are committed (AGENTS.md: their data stays on their machine).

**A9. Missing sections: Non-goals and a short risks list.** (whole document)

Structural and Design Critic each rated the missing Risks section a Blocker under the feature-spec standard. This synthesis rates it Major: for a throwaway prototype, A2's four rules plus A8 are the risks that matter. Add a "Left out" list as #85 has (L45-48) to hold the cuts and the step-editing exclusion. The rest of the proposed risks can stay out: stale accounts, trace growth, and facts changing between a failure and its resume.

**A10. Version 4 is stated as fact while L28 says it is unconfirmed.** (L12, 22, 28, 62)

L22 says the models return notes with `display: "updates"`. L28 and L62 treat that as unconfirmed. Move the beta header and model names into the check. Drop the unsourced "as DeepSeek and Claude's current models do". Say what `summarized` gives the user compared with `updates`, and what "neither" means in "If neither works" on L28.

**A11. Define "better".** (L7, 68-70)

The Why section never ties its goal to the metrics on L59-64 or the decision on L70. Say which result would lead #88 to pick each option.

### 🟢 Nits

- **N1** (L60): name the failure injection points. Use a forced error after the Nth tool call, and a process kill mid-turn, which is the only way to test restart-resume.
- **N2** (L57): only two of the "five scripted conversations" are named. List all five or say where they live.
- **N3** (L26, 30, 55): two H3s under "The four versions compared" are not versions. "Measured" is an H3 in #85.
- **N4** (L3, 24, 43, 53): link #85 and ARCHITECTURE.md.
- **N5** (L14): "job searches and chat rounds are" should be "… are paid again".
- **N6** (L12): "these models" has no antecedent, and the `omitted` default is unsourced.
- **N7** (L45): say what restarts, and whether Continue is how the user resumes after a restart.
- **N8** (L44): say whether the whole-turn Try again stays beside Try again from here.
- **N9** (L3, 20, 70): cut "one after another in that order", "as Claude Code's task list works" and "short". Say what "what is dropped" was dropped from.

## Traceability matrix

| Action | Raw findings                                                                          |
| ------ | ------------------------------------------------------------------------------------- |
| A1     | Z8-1, ZO-1, ZO-11, IC-2, IC-3, IC-4, DC-9, DC-15, CO-6, CO-12, ST-6, ZO-8             |
| A2     | ZO-5, DC-3, DC-5, DC-2 (correctness part), Z8-6 (rules 1, 3, 4), ST-1 (re-run safety) |
| A3     | ZO-4, IC-7, DC-4, Z8-5                                                                |
| A4     | ZO-2, IC-5, CO-7, DC-13, ST-3                                                         |
| A5     | ZO-6, IC-1, DC-7, DC-8, SY-3, Z8-3, CO-1, CO-3, CO-4, ST-4, SY-1                      |
| A6     | ZO-3, IC-6, DC-10, SY-7, Z8-4, CO-18 (which estimate)                                 |
| A7     | ZO-7, DC-11, CO-2, SY-8, Z8-2                                                         |
| A8     | DC-12, ST-1 (privacy), Z8-6 (rule 2)                                                  |
| A9     | DC-1, ST-1, ST-2, DC-14, Z8-6                                                         |
| A10    | ZO-10, SY-4, SY-5, CO-8, CO-9, ST-8, SY-12                                            |
| A11    | SY-2, DC-2                                                                            |
| N1     | DC-16, Z8-7                                                                           |
| N2     | CO-17, ST-10, SY-9                                                                    |
| N3     | ST-5, ST-9                                                                            |
| N4     | ST-7, CO-14                                                                           |
| N5     | SY-6                                                                                  |
| N6     | SY-5, CO-9                                                                            |
| N7     | CO-15                                                                                 |
| N8     | CO-16                                                                                 |
| N9     | SY-10, SY-11, SY-13                                                                   |

Not carried forward as separate items: CO-10, CO-11 and CO-13 (terms such as Provenfit, skill and round are defined in ARCHITECTURE.md, which the series assumes the reader knows), and DC-6 and CO-5 (settled by A1).
