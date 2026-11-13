# Consolidated review, round 2: #87 Prototype: a turn as visible steps that can resume

Target: [`docs/designs/87-prototype-a-turn-as-visible-steps-that-can-resume.md`](../../../87-prototype-a-turn-as-visible-steps-that-can-resume.md), as revised from the [round 1 report](../consolidated_review_report.md). 239 lines. Nothing was edited during the review.

Mode: a consolidated report covering all five stages, run without checkpoints. This is a review only.

The split found was FeatureRange 1-176 and DetailedRange 177-239 (`## Implementation plan`).

## How it ran

| Stage                      | Reviewers                                                     | Status    | Report                                                                   |
| -------------------------- | ------------------------------------------------------------- | --------- | ------------------------------------------------------------------------ |
| 5 Initial Zoom Out         | egm-zoom-out, egm-inventive-catalyst                          | completed | [zoom_out_report.md](zoom_out_report.md)                                 |
| 6 Comprehension            | egm-comprehension (document only)                             | completed | [comprehension_report.md](comprehension_report.md)                       |
| 7 Critic                   | egm-design, egm-structural, egm-style                         | completed | [critic_report.md](critic_report.md)                                     |
| 8 Intermediate Zoom Out    | egm-zoom-out, given stages 5-7                                | completed | [intermediate_zoom_out_report.md](intermediate_zoom_out_report.md)       |
| 9 Implementation Readiness | egm-implementation-readiness, egm-codebase-details, egm-style | completed | [implementation_readiness_report.md](implementation_readiness_report.md) |

- **Spawning and rounds.** Each reviewer was spawned directly, with a fresh context and one round per stage. Resolution was skipped, as asked.
- **Settled decisions.** These were passed to every reviewer as given: the 2×2 grid, version 3 and the planner left untested, Go moved to #104, history only on the gateway, resume on stored messages with no `tasks.trace`, and a round cap of 10 on the branch. Reviewers were told to raise them only if one breaks something concrete. None did.
- **GoldfishContext.** ARCHITECTURE.md, AGENTS.md, designs #85 and #86 (both now linked from the document), `lib/worker/tasks.ts`, `lib/threads/index.ts`, `lib/threads/reply.ts`, `lib/ai/generate.ts`, `lib/ai/prices.ts`, `test/prompt-size.test.ts`, `app/actions.ts` and the first migration. Stage 9 reviewers could read the whole repository.
- **Checked in the code here.** Every Blocker below was checked directly:
  - `find_jobs` calls `searchSources` and not the `search_jobs` tool.
  - `converse` records once, at the end of a turn or in its catch.
  - A skill result is stored without its input.
  - `spentToday` sums `model_calls`.
  - The schedule runs only with `ROLE=worker`.
  - There is one `general` thread today, `latest` controls the 1,200-character cut, and every action calls `revalidatePath`.

Raw counts before deduplication: 11 Blockers, 55 Majors, 67 Nits. After deduplication: 4 Blockers, 10 Majors and 10 Nits, listed below.

## Overall judgement

Round 2 is a large improvement:

- Every round-1 Blocker and Major has been either resolved or reduced.
- The "Today" section and the SDK claims check out against the code and the installed SDK.
- The shape of the plan holds: the 2×2 grid, resume on stored messages, the plan as a tool, a warm dump and recorded feeds.

What remains is mostly mechanical. Most of it sits in the new implementation plan, which round 1 never saw. Three gaps would make the numbers wrong without anyone noticing:

1. The spend ledger is erased by every restore.
2. The job recording sits on a function the flagship never calls.
3. Skill calls cannot be answered from storage.

The fourth Blocker is that the runner is under-specified, so the implementer would have to design it.

Stage 8 judged that most of the extra rigour proposed in stages 5-7 is unnecessary for a throwaway prototype: repeat runs, uncut output, dumps without stored skills, and recording every live source. This synthesis agrees, and those proposals do not appear as action items below.

## Action items

### 🔴 Blockers

**B1. Keep the spend ledger outside the restored database, and keep the opening check out of the user's database.** (L46, 111, 119, 123-124, 170, 186-188, 204-206, 217)

The dump is restored before every run, and `model_calls` lives in it. Each restore therefore rolls the spend back to the warm-up rows, so the $3 cap can never trip and the L217 check cannot pass.

The opening check runs in commit 2, before the prototype database exists. It writes to the user's own database by default. Because `spentToday` sums `model_calls`, that spend counts against the user's daily budget for the unattended search. This contradicts L170.

The cap also arrives only with the runner in commit 8, after the check and the warm-up have already spent money. Nothing runs the warm-up conversations before commit 8.

Smallest fix:

- Before each restore, the runner appends that run's rows (or their sum) to `results.json` or a local ledger. The cap and the check read the ledger.
- `check.ts` points at the prototype database (or a throwaway one) and writes its spend to the ledger.
- Drop the flagship turn from the check. The warm-up's chat rows give the measured estimate.
- Move the cap, and the runner part that drives the warm-up, ahead of the first paid step.

**B2. Put the job-feed recording on `searchSources`, and record every query the runs make.** (L112, 197, 206)

`find_jobs` calls `searchSources` in `lib/jobs/sources/index.ts` directly, and `search_jobs` is not a chat tool. As planned, the replay changes nothing, so every cell reads live feeds and the job-id comparison means nothing. The warm-up records only conversations 1 and 3, so conversation 4's Berlin query is never recorded.

Say:

- who writes the recording;
- its file and format under `prototype/87/local/`;
- what it is keyed by;
- what happens on a miss (fail, or go live).

Conversation 5's `connect_board` and `fetch_page` read live sites. Stage 8 suggests running conversation 5's comparisons in one sitting and noting this as a confound, rather than recording them.

**B3. Store each skill's input, and answer from storage by seeding the existing `answered` map.** (L54, 193)

A skill result is stored with only its `result` (reply.ts L216). The key `name + JSON(input)` therefore has nothing to match, so `find_jobs` and `pick_jobs`, the paid steps "from here" exists to save, run again.

On the branch:

- Store the input on the result message.
- Seed `answered` from the failed turn's kept tool and skill messages, skipping `failed` ones.
- Return `brief(result)` for a skill and the stored output for a tool.
- State the match rule: exact `name + JSON(input)`, with misses counted by L104.

Seeding instead of re-running the wrapper also keeps a second card from being stored, which would fail L115.

**B4. Specify how the runner drives turns and makes the failures.** (L68, 126, 129, 186-189, 205-210)

- **Entry point.** Server actions call `revalidatePath` and cannot be called from a script. Name the entry point, for example `addMessage` + `startTask("reply")` + `watchTask`, and the from-here call.
- **Running TypeScript.** The repo has no TypeScript runner that resolves `@/`. Name the one to be added.
- **Kept apart.** Conversations must not see one another. Today everything goes to one `general` thread, and after a restore it holds the warm-up's conversations. #82, which lands before this branch, adds more threads. Say that each conversation runs in its own thread, or that the thread is cleared.
- **Forced error.** An error thrown inside a tool's `execute` goes back to the model as a tool error, and the turn carries on. Inject the error at the next model request instead, for example "`converse` throws before round N+1", with N set per conversation through a named switch.
- **Kill.** `process.exit` when a named paid skill that the warm dump does not serve starts (Stage 8 suggests `pick_jobs`). Then call `runningTask` so the task is marked failed.
- **Same failure for every way back.** Take a dump right after each failure and restore it before each way back, so all three start from the same failure and its cost is paid once.

### 🟡 Major

**M1. Record spend and rounds per round.** (L98-106, 191; generate.ts L297-329)

`converse` writes one `model_calls` row per turn, at the end or in its catch. Because of that:

- rounds, rounds spent on `plan`, hitting the cap (which ends silently through `stepCountIs`) and note tokens cannot be read;
- a killed turn records none of its chat spend.

On the branch, write a row at each `finish-step` with that round's usage, tagged with the round number and whether it called `plan`. Count notes by text length, split at `start-step`. Report the round that was in flight at a kill as a lower bound. `turnsSpent` already sums rows, so nothing downstream breaks.

**M2. Fit the run order to $3.** (L119-131)

Stage 8 estimates the plan at about $2.75-6.35. The stated arithmetic is also off: 10k-40k input tokens at $2 per million is $0.02-0.08, not $0.05-0.10. The cap is priced at list prices, not at what the gateway charges.

Trims proposed by Stage 8, which bring it to about $1.8-3.6:

- the check without a flagship (B1);
- one failure per test (B4);
- the kill and resume on cell B followed by "from here" only;
- the history conversation built from warm conversations, so only chat is paid, with its estimate added to Spend.

Then name which item the cap gives up first. Stage 8 suggests cell D before history.

**M3. Make the decision rules decidable.** (L139-144)

- **Noise.** One more or one fewer round in a five-round turn moves the cost by about 20%, which is above the 15% thresholds. Use measures within a single run: plan rounds and their tokens as a share of the same turn's chat cost, and note tokens as a share. Keep "at most one more round" with the pairs named: B against A, and D against C.
- **Undefined comparisons.** "D shows something C does not" and "the notes say what the turn is doing" each need a recorded yes or no with one sentence. "Every item named was called or dropped" needs a measure: compare the stored `plan` messages against the calls made.
- **L143.** "Build no new path" and "keep the tool output" can both be true at once. Say which wins.
- **L144.** Compare total turn cost (chat plus skills) over the ten turns. Comparing input tokens alone decides the result in advance.

**M4. Design how notes are captured and stored.** (L36, 58, 191, 193, 196, 231)

- `onReasoning` receives cumulative, merged text. Reset it at `start-step`.
- Most flagship steps are skills, which store result messages, not tool messages. Store each note on whichever message its round stores. `addMessage` already accepts `reasoning` alongside a result. Carry a note from a round with no message, or from the final round, to the next message.
- Limit `said()` to the last round's note, or every note is stored twice.
- Say which call gets the note when a round makes several in parallel.
- To show notes live above their step, `TaskEvent` (tasks.ts L8) has to carry them per step. Add `tasks.ts` to the file list.

**M5. Specify the `plan` tool, and keep the size test meaningful.** (L34, 114, 192-193, 196, 198, 208, 221)

- Give the zod input and output, the instruction text, and how calls map to items: the same tool twice, a failed item, and a re-plan.
- Say whether the checklist is built from stored messages or from live events.
- Add a `stepLabels` entry.
- `chatTools` is static. If `plan` is added only at runtime, `prompt-size.test.ts` never counts it. If it is added statically, cells A and C get it. Decide which.
- The size test also caps `instructions + list` below 6,500 characters and `longest` at 260 or fewer. Raise those on the branch as well.
- Stage 5 and Stage 8 suggest defining `plan` beside the skills in `reply.ts` rather than in `lib/tools`. Either way, it must not appear in later history as `[used plan]`.

**M6. Close the gaps in the resume path.** (L54-57, 84-85, 194-196)

- `latest` is true only for the last message. A pasted posting (conversation 3) is cut to 1,200 characters on resume. Make `latest` mean the user's last message.
- The kept messages count toward the 20-message limit and can push that message out.
- The keep option must preserve `dropLastReply`'s exceptions (the `import_document` and `daily_search` cards). Say whether Stop's partial text is kept, and give the rows that survive.
- Continue has nothing to show it. A cancelled task ends without an error, and `lastFailure` returns only failed tasks. Add that state.
- `retryFromHere` copies `retryReply`'s guards.
- "A failed step says why" needs a per-step display, because a skill that fails leaves no message.

**M7. State that stored tool output is replayed as cut, and what shape it has.** (L14, 54, 75, 96, 143)

`shortened()` cuts output over 2,000 characters into a string. A `fetch_page` answered from storage therefore returns a cut string where the original call returned `{url, text}`.

Stage 8 accepts the cut, since it is what #88 would ship. This synthesis agrees, with two conditions: say so in Risks, and say that conversation 5 is judged by its card. Because the shape changes from an object to a string, the model's behaviour can change, so name that too.

The same cut applies to "full text" history (L75), and full text also has to lift the 20-message limit.

**M8. Snapshot mechanics.** (L111, 170, 187, 190)

Name:

- how the prototype database is created (`pg_dump`/`pg_restore`, or `CREATE DATABASE … TEMPLATE`);
- whether the tools run on the host or through `docker compose exec`;
- the database name and the environment variable that points the app and runner at it.

A drop fails while the app's pool holds connections, so either stop the app or close those connections first.

The cell setting lives in `settings` and is reset by every restore. The runner sets it again after each restore and records the value it reads back.

**M9. Make the file list exact.** (L183-199)

Replace directories with files, and mark each one Create or Modify. Add:

- `lib/settings/index.ts`, with the key and schema;
- `lib/jobs/sources/index.ts`;
- `lib/worker/tasks.ts`;
- `components/conversation/steps.ts` and `conversation.tsx`;
- the hook locations for the error and the kill;
- `package.json`, if a runner is added;
- any migration, if rounds or skill input get columns.

Give the shape of `results.json`.

**M10. Document clarity and structure.** (L40, 70-77, 72, 146-150, 159-161, 213-221, 237-239)

- Define "the gateway" and how it relates to the provider, citing generate.ts L278-279 for "never reads its cache back".
- "Not doing" says Go moves to #88, but Follow-ups says #104. Name the issue that owns each "Not doing" line (#104, #105, #106).
- Move "History between messages" out from under Resume.
- "Checks for each Done-when line" has two rows that are not Done-when lines, and Done when leaves out the history and check results.

### 🟢 Nits

- **N1.** Say that no worker (`ROLE=worker`, the daily search and the board refresh) is pointed at the prototype database. _Downgraded from Major: the schedule does not start in the app process._
- **N2.** A restart is marked failed only when `runningTask` is next called. After a resume, `turnsSpent` may attach the failed task's cost to a kept tool message in the middle of the reply.
- **N3.** The flagship's "best one" must be the same job in every cell. Otherwise a cell pays for a cold Opus review, which belongs under skill cost.
- **N4.** Replaying stored page text brings content that could carry prompt injection back into later turns. Today `[used fetch_page]` keeps it out. List this as a risk for #88.
- **N5.** Take light and dark screenshots for the recommended cell only.
- **N6.** No unit tests are planned for keep, seeding or item matching. That is acceptable on the branch, but say so.
- **N7.** L13: the default is documented from Opus 4.7 on, while the chat runs on Sonnet 5.5. "Comes back empty" contradicts "whatever does arrive".
- **N8.** L62 claims more than the run order runs: the kill skips re-run, and B gets only one error. Make it match.
- **N9.** "Reasoning" and "notes" are used for the same thing; pick one. Other wording issues: "throwaway" vs "kept" (L179), where `check.ts` writes its output (L186 vs L204), and `report.md` described as numbers only (L135, L199).
- **N10.** Smaller style items: "built one after another in that order" (L3), "Better" with no antecedent (L7), "those two" (L50), "almost free", "about five" and "on purpose" (L111-114), "their total" (L217), the redundant `git status` (L219), "rows of `turnsSpent`" (L229), "Elephant-Goldfish review" (L235), and five risks repeated from earlier sections.

## Round 1 status

| Round 1 item                                                                 | Severity | Status              | Notes                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------- | -------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A1 Measure the existing resume; design resume on stored messages             | 🔴       | **Resolved**        | "Carry on" is a measured way back. Resume is built on messages. `tasks.trace` is dropped (#106). New mechanics gaps are tracked as B3, M6 and M7.                                                                                    |
| A2 Make runs comparable (stored results, round cap, tool count, correctness) | 🔴       | **Partly resolved** | All four are addressed in the text: warm dump, cap 10 for every cell, tool cap 23, labelled cards. Still open: the restore wipes the ledger (B1), the ways back don't share a failure (B4), and the size test's character caps (M5). |
| A3 Fit the matrix to $3                                                      | 🟡       | **Partly resolved** | Now a 2×2 with a run order and a "not measured" rule, but still estimated at $2.75-6.35 (M2).                                                                                                                                        |
| A4 Version 3 undefined                                                       | 🟡       | **Resolved**        | Considered, not tested.                                                                                                                                                                                                              |
| A5 History experiment can't give its result                                  | 🟡       | **Resolved**        | Narrowed to the gateway, with no claim about caching (#105). Its decision rule now measures the wrong thing (M3).                                                                                                                    |
| A6 Go gate in a measuring prototype                                          | 🟡       | **Resolved**        | Moved out (#104). The owner is mislabelled on L159 (M10).                                                                                                                                                                            |
| A7 Dependency on #85                                                         | 🟡       | **Resolved**        | Nothing depends on #85. The branch is cut after #86.                                                                                                                                                                                 |
| A8 Privacy of recordings                                                     | 🟡       | **Resolved**        | Kept local and git-ignored, with only numbers committed. The opening-check data issue is separate (B1).                                                                                                                              |
| A9 Non-goals and risks                                                       | 🟡       | **Resolved**        | "Not doing" and "Risks" sections were added.                                                                                                                                                                                         |
| A10 Version 4 stated as fact                                                 | 🟡       | **Resolved**        | Moved into the opening check. The SDK claims were verified against `@ai-sdk/anthropic` 4.0.102.                                                                                                                                      |
| A11 Define "better"                                                          | 🟡       | **Partly resolved** | Rules exist, but two are unrecorded judgements, the 15% thresholds sit inside the noise, and L143 conflicts with itself (M3).                                                                                                        |

## Traceability matrix

| Item | Raw findings                                                                              |
| ---- | ----------------------------------------------------------------------------------------- |
| B1   | ZO2-B1, DC2-1, Z8-B1, IR-B2, CD-B2, CO2-3, DC2-6, Z8-M1, IR-M3, SY9-M3, SY2-2 (cap basis) |
| B2   | IR-B1, CD-B1, SY9-M1, CO2-8, ZO2-N3                                                       |
| B3   | ZO2-M1, DC2-7 (key), IR-B3, CD-B3 (skills), Z8-M3, CO2-2, IC2-1 (seeding)                 |
| B4   | IR-B4, IR-M2, CD-M10, DC2-2, DC2-11, CO2-4, CO2-5, CO2-7, Z8-M2                           |
| M1   | IC2-2, DC2-4, Z8-M4, IR-M1, CD-M5                                                         |
| M2   | Z8-M6, SY2-2, CO2-12, DC2-13, ZO2-N4                                                      |
| M3   | CO2-6, DC2-5, ST2-2, SY2-4, SY2-5, SY2-6, ZO2-M3, Z8-M5                                   |
| M4   | DC2-7 (notes), IC2-3, ZO2-N2, IR-M4, CD-M6, CO2-14, IR-N3                                 |
| M5   | IR-M5, IR-M6, CD-M7, DC2-10, ZO2-N1, Z8-N3, Z8-N4                                         |
| M6   | IR-M7, IR-M8, CD-M8, DC2-12, DC2-14, CD-N1                                                |
| M7   | ZO2-M2, IC2-1, DC2-8, CD-B3 (shape), CD-M11, Z8-N1, SY2-11                                |
| M8   | IR-M9, CD-M10 (dump), Z8-N2                                                               |
| M9   | IR-M10, CD-M4, IR-N2                                                                      |
| M10  | CO2-1, ST2-1, ST2-3, ST2-8, SY9-M2, CO2-15, Z8-N5                                         |
| N1   | CD-M9 (downgraded), DC2-15, ZO2-N3 (worker)                                               |
| N2   | CD-N2, CD-N3                                                                              |
| N3   | Z8-N6                                                                                     |
| N4   | DC2-9                                                                                     |
| N5   | ZO2-N4                                                                                    |
| N6   | IR-N1                                                                                     |
| N7   | SY2-1, CO2-11                                                                             |
| N8   | SY2-3, CO2-13                                                                             |
| N9   | SY9 nits, SY2-14                                                                          |
| N10  | SY2-7 to SY2-10, SY2-15 to SY2-17, CO2-9, CO2-10, CO2-16, ST2-4 to ST2-7, ST2-9, SY9 nits |
