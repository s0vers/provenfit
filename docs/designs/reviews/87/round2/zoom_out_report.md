# Round 2, Stage 5: Initial Zoom Out report

Target: `docs/designs/87-prototype-a-turn-as-visible-steps-that-can-resume.md` as revised, 239 lines, full file.
Reviewers: `egm-zoom-out` (completed) and `egm-inventive-catalyst` (completed), each spawned directly with one round.
The reviewers were told which decisions the author has settled. They raise those decisions only where one breaks something concrete.

GoldfishContext:

- ARCHITECTURE.md and AGENTS.md
- designs #85 and #86
- `lib/worker/tasks.ts`, `lib/threads/index.ts` and `lib/threads/reply.ts`
- `lib/ai/generate.ts` and `lib/ai/prices.ts`
- `test/prompt-size.test.ts`
- `app/actions.ts`
- `lib/db/migrations/0001-initial.ts`

Checked in this session:

- **ZO2-B1.** Holds. `model_calls` lives in the database that the dump restores.
- **IC2-2.** Holds. `converse` writes `record()` only once the stream ends or in its `catch` (generate.ts, about L319-329). At each `finish-step` it adds up usage in memory and does not write it.

## Part A: Zoom Out

Verdict: **Revise.** 1 Blocker, 3 Major, 4 Nit.

The reviewer checked the "Today" claims against the code and found them accurate:

- stored tool output is cut at 2,000 characters;
- the history cuts each message at 1,200 characters;
- `maxRounds = 6`;
- 22 callables;
- the step list lives in memory;
- `tasks.trace` is never written.

### ZO2-B1 🔴 Blocker: restoring the dump erases the spend record the $3 cap is summed from (L111, 119, 170, 217)

- **What breaks.** The cap is "summed from `model_calls` since it began". The dump is taken after the warm-up and restored before every run, so each restore rolls `model_calls` back to the warm-up rows. Earlier runs' spend disappears, and the cap never stops anything.
- **The check fails too.** L217 says "total matches `model_calls`, at most $3". That cannot hold, because the table no longer has the total.
- **The opening check is missed.** It runs before the prototype database exists (run order 1-2, commits 2-3). Its calls land in the user's own database, which the sum never reads.
- **Fix.** Keep a running total outside the restored database, for example in `results.json`, or by copying each run's rows out before the next restore. Check the cap against that total.

### ZO2-M1 🟡 Major: "answered from storage" has nothing to match a skill call against (L14, 54, 193)

- **How repeats are found today.** By `name + JSON(input)` (reply.ts L166-169).
- **What is stored.** Tool messages store their input. Skill messages store only `result` (reply.ts L216), and `addMessage` has no input field for skills.
- **Effect.** A resumed `find_jobs` or `pick_jobs` cannot be matched, so it runs again. These are the paid steps L16 names. "A skill that finished is not run again" holds only for skills whose own storage removes repeats (reviews, documents).
- **Fix.** Store a skill's input with its result message, as `tool` already does.

### ZO2-M2 🟡 Major: a call answered from storage gets a 2,000-character cut, not the original answer (L14, 54, 96, 143)

- **The gap.** Stored tool output goes through `shortened()` (reply.ts L79-84, L190). The original turn read the whole page; "from here" would give the model the cut version. Conversation 5 was chosen for exactly this case.
- **Effect.** "From here" may look cheaper because it sends less text. The cards-and-job-ids check would not catch a weaker answer that still produces the same `connect_board` card.
- **Fix.** Store the full output on the branch, or report the cut as a confound in the L143 rule.

### ZO2-M3 🟡 Major: the history rule measures the wrong thing for its own question (L77, 144)

- **The mismatch.** L77 asks whether full text "saves enough repeated calls and rounds to pay for them". The rule at L144 compares only chat input tokens. Full text sends more input by construction, so the rule decides the outcome in advance.
- **Fix.** Make the rule total turn cost, chat plus skills, over the ten turns.
- **Why keep the experiment.** The reviewer notes `followups/82.md` points long-chat context at it, so it is kept rather than cut. This file was not supplied as context; the reviewer found it on its own.

### ZO2-N1 🟢 Nit: `plan` belongs beside the skills as a chat callable, not in the tool registry (L192, 198)

- **The rule.** ARCHITECTURE says a tool "knows nothing about the task it serves".
- **Fix.** Define `plan` in reply.ts's `callables`.
- **What else this fixes.** On the `chatTools` path, `plan` would be stored as a tool message and replayed as `[used plan]` in later history (reply.ts L64). That adds noise to the history experiment.

### ZO2-N2 🟢 Nit: "notes stored with the tool message of the round" misses skill rounds and rounds with several calls (L58, 231)

A skill round stores a result message, not a tool message. Say "the first message the round stores".

### ZO2-N3 🟢 Nit: only `search_jobs` is replayed, and conversation 5 is live (L96, 112, 197)

- **Live reads.** `connect_board` and `fetch_page` read live sites. Record them too, or note the confound.
- **The worker.** L170 does not say whether the worker points at the prototype database. If it does, the scheduled daily search could spend money and change data during a run.

### ZO2-N4 🟢 Nit: light and dark screenshots for every cell go beyond the question (L107, 149)

Neither question depends on the theme. Keep the pair only for the recommended cell.

The reviewer found these fine:

- resume on `dropLastReply` and stored messages;
- caps raised only on the branch and stated openly (L113-114);
- the dump and the recorded feeds, which the plan justifies.

## Part B: Inventive Catalyst

The overall shape holds. One record of the turn and a plan tool in place of a planner call are not false compromises. 2 Major, 1 Nit.

### IC2-1 🟡 Major: "from here" answers from a 2,000-character cut (L54, 143, 227)

This is the same gap as ZO2-M2, with three effects:

- (a) Part of the saving is less text, not skipped calls.
- (b) The L143 rule ("showing the failed turn's tool output is what #88 keeps") tests a version #88 would not necessarily keep.
- (c) The cards check passes even when the model reasoned over less of the page.

**Proposal.** On the branch, keep the full output on the same row, either uncut or in a full-output field only the "from here" path reads. Seed the existing `answered` map (reply.ts L166) from the stored calls, instead of writing a second lookup. If the cut is kept on purpose, report "from here with a 2k cut" and test both versions.

**Liabilities.**

- Larger rows.
- More personal page content stored at rest.
- #88 must decide whether to keep it.
- A field on the same row is deleted with the row, so Edit and Try again stay consistent.

### IC2-2 🟡 Major: `model_calls` is not a complete ledger for a killed process (L68, 104, 119, 217)

- **The gap.** `converse` writes one row per turn, when the turn ends or in its `catch`. A process killed while a skill runs reaches neither, so the chat rounds already paid are never recorded.
- **Effect on the restart test.** The killed-process case is the only restart test. Its failed half reads as $0, which flatters "carry on" and "from here".
- **Effect on the cap.** The $3 cap and the `results.json` check undercount by the same amount.
- **Already in reach.** L191 already counts rounds at `finish-step`, but it does not record spend there.

**Proposal.** On the branch:

- write a `model_calls` row at each `finish-step` with that round's usage, which is in hand at generate.ts L307-310;
- keep the rough count for the cut-off round in the `catch`;
- report the killed-process cost as a lower bound, because the round in flight at the kill is still lost.

**Liabilities.** About five times as many rows per turn. Readers that assume one chat row per turn must change.

### IC2-3 🟢 Nit: notes on skill rounds have no defined place (L58, 193, 231)

This is the same gap as ZO2-N2. Store a note on whichever message the round produces. Hold a note from a round that stores nothing for the next stored message or the final reply. Add one line to the edge cases.
