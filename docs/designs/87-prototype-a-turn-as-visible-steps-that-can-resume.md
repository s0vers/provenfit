# Prototype: a turn as visible steps that can resume

GitHub issue: s0vers/provenfit#87. Part of a series #82 to #88, built one after another in that order.

## Why

The user wants to see what the agent is working on as it goes, not "working, thinking" and then a finished message. When a turn fails partway, it should resume from where it stopped, with what it already found, so the tokens spent so far are not wasted. This prototype measures both before #88 builds either. "Better" is defined by the rules in [What would change #88](#what-would-change-88).

## Today

- Steps are already reported live as tools and skills, with each one's name, what it is working on, and how long it took (`lib/worker/tasks.ts`). There is no plan, so the user learns what the turn set out to do only afterwards. The list of steps and their times lives in memory and is gone once the turn ends.
- Within one turn, each round is the model's thinking, then a tool or skill call, then its result. The rounds pile up, and every round sees all the rounds before it. A turn has at most 6 rounds (`maxRounds` in `lib/ai/generate.ts`).
- Provenfit sets no `display` for thinking. The installed `@ai-sdk/anthropic` 4.0.102 documents `"omitted"` as the default from Opus 4.7 on, so the thinking comes back empty. Whatever does arrive is merged into one reasoning block per reply.
- Every tool call is stored as a `tool` message, its output cut to 2,000 characters, and every skill result as a message with its card, while the turn runs (`lib/threads/reply.ts`). A failure, Stop or a restart leaves them in place.
- So a turn can already be resumed by hand. If the user writes "carry on", the next turn sees the stored work as `[used fetch_page]` and `[ran find_jobs: ...]` and goes on from there. What it loses is a tool's output. `[used fetch_page]` says a page was read, not what it said. Calls answered once are remembered only within one turn, so a repeated call in the next turn runs again.
- Try again re-runs the whole turn. `dropLastReply` deletes the reply and every tool and skill message after the user's last message, and every chat round is sent again. Reviews and written documents are returned from what is stored and not paid twice. Job searches and chat rounds are paid again.
- A turn cut off by a restart is marked failed by `runningTask`. Its stored messages survive.
- Between the user's messages the history is rebuilt as shortened text. It holds the last 20 messages, cuts each one over 1,200 characters, reduces tool results to `[used fetch_page]` and drops the thinking.
- `tasks.trace` exists and nothing writes it.

## The four cells

The prototype is a 2×2 of a plan tool on or off by notes between tool calls on or off. Today's loop is the off/off cell.

| Cell | Plan tool | Notes |
| ---- | --------- | ----- |
| A    | off       | off   |
| B    | on        | off   |
| C    | off       | on    |
| D    | on        | on    |

A step is one tool or skill call. With a plan, the plan's items group those calls.

**The plan tool.** In a turn with two or more steps, the model's first call is `plan`, with each item naming the tool or skill it expects to call ("Search frontend jobs" with `find_jobs`). The app marks an item running and done from the calls themselves, so the model calls `plan` again only when the plan changes. There is no separate planner call.

**Notes.** The model writes short notes between tool calls, such as "Found 42 postings. Ranking them against your React work next." Each note is shown in order above the step it led to, instead of one merged block per reply. The opening check decides which setting asks for them.

### The opening check

Before any cell runs, one short call per setting, through the user's gateway, on the chat's model (Sonnet 5.5, the middle tier):

1. `thinking: { type: "adaptive", display: "updates" }`. The installed SDK sends the beta header `thinking-display-updates-2026-08-18` for it and documents it as "thinking updates are returned between tool calls".
2. `thinking: { type: "between_tools" }`. The SDK documents it for Sonnet 5.5 as no thinking up front, with progress notes between tool calls, at low, medium or high effort. The chat runs at low.
3. `thinking: { type: "adaptive", display: "summarized" }`. The SDK documents it as returning the thinking itself. It is longer than a note and reads as reasoning, not as a report of progress, so it is used only if the first two come back empty.

The first setting that returns text between two tool calls is the one cells C and D use. If none does, cells C and D are not run, and the report says the gateway does not return notes. The check makes only the calls it needs to see the notes. The warm-up's chat rows then give the measured cost that replaces the estimate in [Spend](#spend).

## Resume

Resume is built on the stored messages. They are the one record of a turn, and `tasks.trace` stays unwritten. Messages already survive a failure, Stop and a restart, and Edit and Try again already remove them in step with the conversation. A trace would be a second record that those two would have to keep in step.

What the prototype adds:

- **Try again from here.** `dropLastReply` with an option to keep the failed turn's tool and skill messages. The turn is then answered again with no new message from the user. The failed turn's tool messages are shown to the model with their input and stored output, not as `[used fetch_page]`. The calls they record are answered from storage, so a page already read is not fetched again and a skill that finished is not run again. A call that failed is run again. To make that work, a skill's result message also stores the skill's input (today it stores only the result, `reply.ts` L216), and the turn seeds the existing `answered` map from the failed turn's kept tool and skill messages, skipping failed ones. A match is exact on `name + JSON(input)`: a skill answers with `brief(result)`, a tool with its stored output. Seeding, instead of running the wrapper again, also keeps a second card from being stored. Misses are counted.
- **Continue** after Stop is the same path.
- After a restart the conversation shows the failure as today, with Try again from here under it.
- The whole-turn Try again stays beside it. It is the re-run the measurements compare against.
- Notes are stored with the tool message of the round they came from, in the `reasoning` column messages already have, so a resumed turn still shows them.

### Three ways back from a failure

Each is measured after the same failure, on cells A and B:

1. **Re-run.** Today's Try again.
2. **Carry on.** The user writes "carry on". This path exists today and needs no code.
3. **From here.** Try again from here, as above.

Failures are made two ways, each by a named switch in the branch-only setting:

- **A forced error.** An error thrown inside a tool goes back to the model as a tool error and the turn carries on, so the error is thrown by `converse` itself before model round N+1, with N set per conversation.
- **A killed process.** The runner exits the process when a paid skill the warm dump does not serve starts (`pick_jobs`), then calls `runningTask` so the task is marked failed, as after a real restart.

After each failure the runner takes a dump and restores it before each way back, so all three ways start from the same failure and its cost is paid once.

**How the runner drives turns.** Server actions call `revalidatePath` and cannot run from a script, so the runner calls the same pieces directly: `addMessage`, then `startTask("reply", chat, …)`, then `watchTask` until it ends; Try again from here calls `retryFromHere`'s inner function the same way. It runs with `tsx` and the repo's path aliases, added as a dev dependency on the branch for that purpose. Each conversation runs in its own chat, made with #82's `newThread`, so no conversation sees another.

### History between messages

On the user's gateway only, which never reads its prompt cache back, two shapes are measured over one ten-turn conversation. It runs on cell C when notes come through, and on cell A otherwise.

- **Shortened text**, as today.
- **Full text.** Every message kept, no 1,200-character cut, tool output as stored, and notes included as text.

Full text is not the provider's native shape. Thinking is not replayed as signed thinking blocks, so this measures what the extra text costs and whether it saves calls, not the native format. With no cache, full text sends more tokens on every round, so the question is whether it saves enough repeated calls and rounds to pay for them. The report makes no claim about a provider that caches.

## What the user sees

- In cells B and D, a plan appears only for a turn with two or more steps. A one-step message shows no plan, as today.
- With a plan, a checklist in the reply shows each item pending, running, done or failed, with what it is working on and its time. A finished item folds into its result card. The turn's cost shows under the reply, as today.
- In cells C and D, notes appear in order above the step each one led to.
- In every cell, a failed step says why, with **Try again from here** and **Try again**.
- After Stop, **Continue** picks up at the next step.
- Steps are not edited in the prototype. The user can say "skip the cover letter" in words.

## Measured

Five scripted conversations, the same on every cell:

1. "Find frontend jobs and write a resume for the best one." The flagship, which calls `find_jobs`, `pick_jobs`, `review_job` and `build_resume`.
2. "What do you know about my React work?" A single question that needs no steps.
3. A posting's text pasted with "Is this a fit?", then "Write a cover letter for it." Two messages, calling `read_posting` and `review_job`, then `write_cover_letter`.
4. "Find backend jobs in Berlin and tell me the top three." Search and ranking with no writing.
5. A company's careers link with "What do they do, and is anything there for me?" Uses `fetch_page` and `connect_board`, the case where a resumed turn might read the page again.

Per turn, from `model_calls` and the stored messages:

- Chat input and output tokens and cost, apart from skill cost (calls are recorded by name).
- Rounds, and the rounds `plan` calls took.
- Time.
- Turns that hit the round cap.
- After a failure, for each way back, the cost of the failed turn plus the cost of getting back, against the same turn uninterrupted, and how many calls were run again.
- For cells C and D, whether the notes arrived and how many output tokens they added.
- Across messages, input tokens per turn for each history shape over the ten turns.
- A screen recording of each cell's flagship turn while it works, and screenshots of the finished turn in light and dark.

### Fair runs

- **The same start.** Stored reviews and documents would make whichever cell runs first pay for `review_job` and `build_resume`, and the rest get them almost free. So a warm-up turn of conversations 1 and 3 runs once on cell A, the database is copied to a local dump, and the dump is restored before every run. Every cell then starts with the same stored work, and the cells differ only in the chat loop. Skill cost is reported apart.
- **The same jobs.** Job feeds change during a day. `find_jobs` calls `searchSources` in `lib/jobs/sources/index.ts` directly, so the recording sits there. On the branch, `searchSources` writes each answer to `prototype/87/local/feeds.json`, keyed by source and query, while recording, and answers from that file while replaying. A replay that misses the file fails the run instead of going live. The warm-up runs every conversation that searches (1, 3 and 4), so every query the runs make is recorded. Conversation 5's `connect_board` and `fetch_page` read live sites; its comparisons run in one sitting and the report notes this as a confound.
- **The same round cap.** A `plan` call takes a round, and the flagship needs about five. The cap is raised from 6 to 10 for every cell, and rounds spent on `plan` are counted on their own.
- **The tool count.** `test/prompt-size.test.ts` allows 22 callables, and `plan` is the 23rd. The cap is raised to 23 on the prototype branch on purpose. If #88 keeps the plan tool, it has to fit under the cap or raise it in its own commit.
- **The same result.** Each conversation is labelled with the skill cards it should end with and their job ids. A resumed turn must end with the same cards and job ids as the uninterrupted run, with no card, fact or posting stored twice. A cell or a way back that skips work fails this and its numbers are not compared.

### Spend

The prototype calls the user's real provider, capped at $3. Because the dump is restored before every run, and `model_calls` lives in it, spend is kept in a ledger outside the database: `prototype/87/local/ledger.json`. Before each restore the runner appends that run's `model_calls` rows (their tokens and cost) to the ledger, and the cap and the checks read the ledger, never `model_calls`. The opening check points at the prototype database and writes its spend to the ledger too, so nothing is recorded in the user's own database or counted against their daily budget. A run starts only if the spend so far plus that run's estimate stays under the cap, and a run that starts is finished. The estimate, a guess from list prices in `lib/ai/prices.ts`, is that a chat round sends 2k to 8k tokens to Sonnet 5.5 at $2 per million, so a five-round flagship turn's chat costs $0.05 to $0.10, and the warm-up, which pays for a review on Opus 5.5 and a resume with its claim check once, costs $0.30 to $0.60. The check replaces this with a measured number before anything else runs.

Run order, one run per cell. Whatever the cap stops is reported as not measured:

1. The opening check.
2. The warm-up and the dump.
3. Cell A, all five conversations. The flagship runs in the app with the recording on.
4. Resume on cell A. A forced error in conversations 1 and 5, each followed by the three ways back, and a killed process in conversation 1, followed by carry on and from here.
5. Cell C.
6. Cell B.
7. Resume on cell B. A forced error in conversation 1, followed by the three ways back.
8. Cell D.
9. The ten-turn history conversation, both shapes.

### Privacy

Recordings, screenshots, the dump, the recorded job feeds and raw logs show the user's real facts and jobs. They stay on this machine in a git-ignored folder. Only numbers are committed.

## What would change #88

With one run per cell, a difference under 10% is reported as no difference.

- **Notes are shown** if the check gets them through the gateway, they add at most 15% to chat cost per turn against the same cell without them, and the user, looking at the recordings, finds they say what the turn is doing. Otherwise steps stay as today.
- **The plan tool is kept** if, on conversations 1, 3 and 5, it adds at most one round and 15% chat cost per turn, every item it named was called or dropped by a later plan, and cell D shows something cell C does not. Otherwise #88 has no plan.
- **Try again from here ships** if failed plus from here costs less than failed plus re-run, and both end with the same cards and job ids. If carry on costs within 10% of from here, #88 makes Continue send that message and builds no new path. If carry on reads a page again and from here does not, showing the failed turn's tool output is what #88 keeps.
- **Full history is recommended for the gateway** only if, over the ten turns, it sends no more input tokens than shortened text. Otherwise shortened text stays.

## Done when

- A short report with the numbers for each cell and each way back, each cell not reached marked not measured, and the total spend.
- Recordings and screenshots for each cell reached, kept local.
- A recommendation for #88 that applies the rules above. It names which cell, whether notes are shown and with which setting, which way back from a failure, which history shape on the gateway, and which of the four cells and three ways back are dropped.

## Considered, not tested

- **Each step as its own short call**, with only the context that step needs. Skills already run as their own calls with their own context, and choosing what context a step needs is the profile map's job ([#85](85-prototype-a-profile-map-that-decides-what-retrieva.md), [#86](86-memory-shows-the-profile-map-kept-up-to-date.md)).
- **A separate fast-tier planner call.** It adds a call to every turn with several steps. The plan tool adds none.

## Not doing

- Waiting for **Go** before paid steps. [ARCHITECTURE.md](../../ARCHITECTURE.md) asks for the estimate to be shown first. The wait, the estimator and a paused task state move to #88.
- Writing `tasks.trace`. Messages are the record of a turn.
- Any claim about history on a provider that caches.
- Replaying thinking as signed blocks.
- Editing steps.
- Keeping step times after a turn ends.
- Reuse of work across chats. That is [#85](85-prototype-a-profile-map-that-decides-what-retrieva.md)'s, and nothing here depends on it.

## Risks

- **Run order deciding cost.** Handled by restoring the warm dump before every run.
- **The user's live data.** The dump is restored into a separate prototype database on the same Postgres server, never over the user's own. The app and the runner are pointed at it by the database address.
- **The round cap and the tool count.** Raised equally for every cell, as above.
- **A cell winning by skipping work.** Caught by the labelled cards and job ids.
- **The gateway dropping the beta header.** Found by the opening check before any money is spent on cells C and D.
- **Personal data in the outputs.** Kept local and git-ignored.
- **One run per cell.** Small differences are noise, so the rules above ignore any under 10%.

## Implementation plan

On a throwaway branch from master, cut when #86 has landed, kept for the report. Nothing on it merges. #88 builds what the report recommends.

### Files

| File                                                  | Change                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.gitignore`                                          | Ignore `/prototype/87/local/`                                                                                                                                                                                                                                                                     |
| `prototype/87/check.ts`                               | The opening check: one call per thinking setting, prints what came back between tool calls                                                                                                                                                                                                        |
| `prototype/87/snapshot.ts`                            | Creates the prototype database, dumps it after the warm-up, restores it before each run                                                                                                                                                                                                           |
| `prototype/87/run.ts`                                 | Drives turns through `addMessage`, `startTask` and `watchTask`, one chat per conversation; makes the failures; appends spend to the ledger before each restore; writes the numbers                                                                                                                |
| `package.json`                                        | `tsx` as a dev dependency on the branch, to run the prototype scripts with the repo's path aliases                                                                                                                                                                                                |
| `prototype/87/conversations.ts`                       | The five conversations and the cards and job ids each should end with                                                                                                                                                                                                                             |
| `lib/settings/`                                       | A branch-only key naming the cell (plan on or off, notes on or off) and the history shape, read by the app and the runner                                                                                                                                                                         |
| `lib/ai/generate.ts`                                  | Round cap 10, rounds counted from `finish-step`, the thinking setting when notes are on, reasoning reported per round                                                                                                                                                                             |
| `lib/tools/plan.ts`, `lib/tools/index.ts`             | The `plan` tool: items, each with a title and the tool or skill it expects to call                                                                                                                                                                                                                |
| `lib/threads/reply.ts`                                | `plan` in the chat tools when the cell has it; notes saved on each round's tool message; the failed turn's tool messages shown with output; each skill's input stored on its result message; `answered` seeded from the kept messages; the full-text history shape behind the branch-only setting |
| `lib/threads/index.ts`                                | `dropLastReply` with the option to keep the failed turn's tool and skill messages                                                                                                                                                                                                                 |
| `app/actions.ts`                                      | A `retryFromHere` action beside `retryReply`                                                                                                                                                                                                                                                      |
| `components/conversation/`                            | The checklist from the `plan` message, notes above their step, the Try again from here and Continue buttons                                                                                                                                                                                       |
| `lib/jobs/sources/index.ts`                           | On the branch, `searchSources` records to and replays from `prototype/87/local/feeds.json`, keyed by source and query; a replay miss fails the run                                                                                                                                                |
| `test/prompt-size.test.ts`                            | Cap raised to 23 callables                                                                                                                                                                                                                                                                        |
| `prototype/87/results.json`, `prototype/87/report.md` | Numbers and recommendation, the only committed outputs                                                                                                                                                                                                                                            |

### Commit order

1. Ignore the local folder.
2. The prototype database, the dump and restore script, the ledger and the spend cap. Nothing paid runs before this.
3. The opening check, against the prototype database, writing its spend to the ledger, and its result in `results.json`. It decides the setting commit 5 uses.
4. The recorded job feeds on `searchSources`, the runner's driver, and the warm-up that records them.
5. The cell setting, the round cap and counting, and notes per round.
6. The plan tool, its checklist and the raised tool cap.
7. Try again from here and Continue.
8. The runner, the conversations and their labels, and the failures. (The warm-up runs through the runner's driver, so the driver part of the runner lands before the warm-up in commit 4.)
9. The results and the report.

### Checks for each Done-when line

| Done when                          | Check                                                                                                                                                                                             |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Numbers for each cell and way back | `results.json` has an entry or a "not measured" mark for each of the four cells, the resume runs on A and B, and the history run; their total matches the ledger and is at most $3                |
| The same result                    | For each resumed turn, the runner compares the cards' kinds and job ids with the uninterrupted run and counts cards, facts and postings for duplicates; a mismatch is written next to the numbers |
| Recordings kept local              | `git check-ignore` passes for every file in `prototype/87/local/`, and `git status` shows none of them                                                                                            |
| Recommendation                     | `report.md` names its choice for each rule in [What would change #88](#what-would-change-88) and the number it rests on                                                                           |
| The branch still works             | `pnpm test` and `pnpm typecheck` pass with the raised caps                                                                                                                                        |

### Edge cases

- In a turn that fails before any call, from here is the same as re-run.
- A skill that fails partway leaves no message, so from here runs it again. Its own stored work, such as a review already written, is returned from storage.
- A tool call that failed is stored with `failed` and is run again, not answered from storage.
- Edit removes the kept messages with the rest, as today.
- A resumed turn is a new task, so the turn's cost is split across two rows of `turnsSpent`. The report adds them.
- One task runs per thread, so from here starts only once the failed task has ended.
- Notes before a Stop are kept on the tool messages already stored.

## Before building

This plan went through two Elephant-Goldfish review rounds, the last one by agreement. Round 2's blockers are fixed in this text. Its majors are not: before the first commit, work through the majors in `docs/designs/reviews/87/round2/consolidated_review_report.md` and settle each in this doc or in the code.

## Follow-ups

Split out during the Elephant-Goldfish review, each its own issue:

- s0vers/provenfit#104: Wait for Go before paid steps
- s0vers/provenfit#105: Full history on a provider that reads its cache
- s0vers/provenfit#106: Drop tasks.trace if messages stay the record of a turn
