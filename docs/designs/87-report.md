# #87 report: a turn as visible steps that can resume

Plan: [`docs/designs/87-prototype-a-turn-as-visible-steps-that-can-resume.md`](87-prototype-a-turn-as-visible-steps-that-can-resume.md). Numbers: `prototype/87/results.json` on the prototype branch `claude/87-steps-2e573d`, with the figures below under `summary`. Every paid call went through the user's gateway (`nghi/claude-sonnet-5.5` for chat) against `provenfit_87`, a copy of their database. Spend was **$2.63 of the $3 cap**, kept in a ledger outside the copy.

## Recommendation for #88

- **Cell A: no plan tool, no notes.** Steps stay as they are shown today.
- **Notes are not shown.** `between_tools` brings them through the gateway, but they cost 11% to 56% of a turn's chat cost (median 34%), against a limit of 15%. They also filled the chat's 1,200-token output ceiling and ended four turns early.
- **No plan tool.** It cost 15% to 31% of a turn's chat cost and added up to two rounds. In two of the six turns that planned, the plan named items that were never called or matched.
- **Ship Try again from here, with Continue on the same path.** It was the cheapest way back after all three failures. The page it had already read was not read again.
- **Show the failed turn's tool output in the history.** This is what saved the money; the `answered` seeding never fired (0 hits). #88 can build from here as "keep the tool and skill messages, show them with their input and output" and leave the seeding out.
- **Keep shortened history on the gateway.** Full text cost 2.6 times as much over ten turns.
- **Dropped:** cells B, C and D; Continue as a "carry on" message; full history; and the seeding as a mechanism, since it was measured unused.

## What was run

| Run                    | Result                                                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Opening check          | `updates`: notes before the first call and after the last, none between. `between_tools`: a note between the calls. `summarized` was not needed. $0.004 |
| Warm-up and `warmup-1` | Conversations 1, 3 and 4 stored their reviews, resume and cover letter, and recorded their feeds. $0.22, plus $0.10 lost to a failed first attempt      |
| Cells A, B, C, D       | Five conversations each. C1, C5, D1 and D5 were run again with room for notes (see Confounds)                                                           |
| Resume on A            | A forced error in conversations 1 and 5, each taken back three ways; a killed process in conversation 1, taken back two ways                            |
| Resume on B            | A forced error in conversation 1, then from here                                                                                                        |
| History                | Ten turns, shortened and full, on cell C                                                                                                                |
| From here in the app   | The killed flagship, taken back with the button, with screenshots kept locally. $0.09                                                                   |

Nothing planned went unmeasured. The screen recordings of each cell's flagship were **not made**: the runner drives turns outside the app's process, so there was nothing live to record. Screenshots of the recommended path, from here in the app in light mode, are kept locally in `prototype/87/local/shots/`. The dark screenshot came out in the app's light theme, so dark rests on the dry-run check.

## Cells

Chat cost and rounds per conversation. Skill cost is reported apart and is not compared.

| Conversation                      | A                 | B                  | C          | D                  |
| --------------------------------- | ----------------- | ------------------ | ---------- | ------------------ |
| 1, the flagship                   | $0.033, 5 rounds  | $0.032, 5 (1 plan) | $0.037, 4  | $0.060, 6 (1 plan) |
| 2, one question                   | $0.015, 2         | $0.020, 2          | $0.015, 1  | $0.023, 2          |
| 3, a pasted posting, two messages | $0.041, 5         | $0.047, 6 (1 plan) | $0.045, 5  | $0.057, 6 (1 plan) |
| 4, search with no writing         | $0.021, 3         | $0.027, 4 (1 plan) | $0.030, 3  | $0.038, 4 (1 plan) |
| 5, a careers link                 | $0.021, 2         | $0.021, 2          | $0.031, 2  | $0.053, 3 (1 plan) |
| All five                          | $0.131, 17 rounds | $0.147, 19         | $0.157, 15 | $0.232, 21         |

**Notes rule.** Note tokens as a share of the same turn's chat cost, at Sonnet's output price: C was 35%, 56%, 11%, 33% and 36%; D was 41%, 18%, 18%, 34% and 34%. Every turn is above 15% except C3, so notes fail the cost rule. The user's reading of the notes was not asked for, since the cost rule already decides.

**Plan rule.** These are within-turn shares and named pairs, on conversations 1, 3 and 5.

|               | Plan share of chat cost | Rounds against its pair |
| ------------- | ----------------------- | ----------------------- |
| B1 against A1 | 18%                     | +0                      |
| B3 against A3 | 15%                     | +1                      |
| B5 against A5 | no plan (one step)      | +0                      |
| D1 against C1 | 25%                     | +2                      |
| D3 against C3 | 17%                     | +1                      |
| D5 against C5 | 16%                     | +1                      |

- **Items called or dropped.** This failed twice. B1's plan named `review_job`, and the model never called it. D5's plan wrote descriptions where tool names belong ("fetch_page on the Figma careers link"), so no call matched an item.
- **Whether D shows something C does not.** This was not asked of the user, since the plan already fails the cost and item rules.

## Ways back

Each line is the cost of the failed turn plus the cost of getting back, chat and skills together.

| Failure                                        | Re-run                  | Carry on                                 | From here                           |
| ---------------------------------------------- | ----------------------- | ---------------------------------------- | ----------------------------------- |
| Conversation 1, error before round 4           | $0.141                  | $0.082                                   | $0.082                              |
| Conversation 5, error after the page was read  | $0.026, page read again | $0.027, page read again                  | **$0.012**, page not read again     |
| Conversation 1, killed in `pick_jobs`          | not run                 | $0.068, a new resume for a different job | **$0.035**, every card from storage |
| Conversation 1 on cell B, error before round 5 | not run                 | not run                                  | $0.083                              |

- **From here against re-run.** From here is cheaper in both pairs where both ran, by 42% and 53%.
- **Carry on against from here.** Carry on is within 10% of from here only in the first row, where the failed turn had already done everything but the final answer. Elsewhere it cost 1.9 to 2.2 times as much, and after the kill it changed the result. So Continue does not become a "carry on" message.
- **Reading a page again.** Carry on read the page again and from here did not, so showing the failed turn's tool output is what #88 keeps.
- **Seeding.** The `answered` map was seeded in every from-here turn that had something to seed, and it answered nothing. Each time, the model used the output shown in the history and did not repeat the call.
- **Same result.** From here stored no card, fact or posting twice in any run. After the kill it ended with the uninterrupted run's cards and job. After both conversation 1 errors, the failed turn itself had already skipped the review and written a resume for a different job, so all three ways back inherit that difference. That comes from the failure, not from how the turn came back.

## History on the gateway

|                     | Total cost over 10 turns | Input tokens | Rounds |
| ------------------- | ------------------------ | ------------ | ------ |
| Shortened, as today | $0.207                   | 48,604       | 14     |
| Full text           | $0.546                   | 201,406      | 18     |

Full text sent 4.1 times the input tokens and cost 2.6 times as much. Shortened text stays. Both shapes ran on cell C before the output ceiling was raised: 5 shortened rounds and 3 full rounds stopped at 1,200 tokens, and the shortened turns did less work. That noise is far smaller than the gap.

## Confounds

- **One run per cell.** The model's own choices varied more than the cells did. Asked the same thing, the flagship reviewed one job, two jobs, or none before writing (A1 reviewed; B1, C1 and D1 did not). The first warm-up's flagship stopped at `propose_search` and waited for titles, so the flagship now names its titles.
- **The output ceiling.** With notes on, a long note used up the chat's 1,200 output tokens before its call, and the round ended on `length`. This happened in four cell turns and eight history rounds. The branch now gives cells with notes 4,000 tokens, and those four turns were run again. Their first runs are kept in `results.json` beside the reruns.
- **Conversation 3 skill cost.** Each cell's read of the pasted posting stored a new job, so its review and cover letter were paid again ($0.03 to $0.05 a run). That is skill cost, which is reported apart.
- **Conversation 5 read live sites.** Its runs were made in one sitting.
- **A bug fixed mid-run.** A skill card's stored input was dropped on reading, so the cell A from-here turns saw skill results without their input and were seeded with tools only. None of them called a finished skill again, so their numbers stand. It was fixed, with a test, before resume on B.
- **The killed turn's cost is a lower bound.** The round in flight at the kill is never recorded.

## Checks

- `pnpm typecheck`, `pnpm lint` and `pnpm test` (257 tests) pass on the branch.
- `prototype/87/local/` is git-ignored. It holds the ledger, the recorded feeds, the raw turns and the screenshots, and none of it is committed.
- The user's `provenfit` database was read once, to make the copy, and never written.
