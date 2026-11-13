# Round 2, Stage 8: Intermediate Zoom Out report

**Target:** `docs/designs/87-prototype-a-turn-as-visible-steps-that-can-resume.md`, lines 1-239. The file has not changed since Stages 5-7 of this round.

**Reviewer:** `egm-zoom-out` (completed). It was given the round 2 reports from Stages 5, 6 and 7, and asked to:

- judge the proposed additions at altitude
- settle any findings that conflict
- size the plan against $3

**Verdict: Revise.** 1 Blocker, 6 Major, 6 Nit.

The overall shape is sound:

- the 2×2 grid
- resume built on stored messages
- a plan tool rather than a separate planner call
- the warm dump and the recorded feeds

Most of the extra rigour proposed in Stages 5-7 is not needed. What is needed is a short set of fixes that make the runs comparable, keep the money guard working, and reduce spend.

## What the reviewer confirmed in the code

- `converse` writes one `model_calls` row, either at the end or in its `catch`.
- The `answered` key is `name + JSON(input)` and lasts for one turn.
- Skill results are stored without their input.
- `shortened()` cuts tool output.
- `turnsSpent` sums every row of a task, so extra rows break nothing.
- Tasks run in the app process, so a kill is a server kill.
- Settings are rows in `settings`.
- `find_jobs` and `pick_jobs` are skills. `search_jobs` is the tool that `find_jobs` uses.
- `connect_board` and `fetch_page` read the live web.

## Ruling on the additions proposed in Stages 5-7

| Proposal                                                                         | Ruling                       | Why                                                                                                                                                |
| -------------------------------------------------------------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spend ledger outside the restored DB (ZO2-B1, DC2-1)                             | Needed                       | Without it the cap does nothing.                                                                                                                   |
| A dump right after each failure, restored before each way back (DC2-2)           | Needed                       | It is the only way all three ways back start from one failure, and it is cheaper than failing three times.                                         |
| A forced error that ends the turn (DC2-11, CO2-4)                                | Needed                       | An error thrown in `execute` goes back to the model as a tool error, so the turn never fails.                                                      |
| Store skill input and seed `answered` from it (ZO2-M1, DC2-7, IC2-1 seeding)     | Needed                       | Otherwise `find_jobs` and `pick_jobs` run again.                                                                                                   |
| One `model_calls` row per round (IC2-2, DC2-4)                                   | Needed, as the single source | It covers rounds, rounds spent on `plan`, and the killed turn.                                                                                     |
| Defined comparison pairs and a recorded yes/no judgement (CO2-6, ST2-2, SY2-4/5) | Needed, minimal              | One line each.                                                                                                                                     |
| Script the ten-turn history conversation (DC2-16)                                | Needed, minimal              | The two shapes can't be compared on unscripted input.                                                                                              |
| Repeat runs (DC2-5)                                                              | Over-engineering             | Use within-run measures (M5).                                                                                                                      |
| Uncut tool output, or testing with and without the cut (ZO2-M2, IC2-1)           | Over-engineering             | Measure what #88 would ship, and name the cut as a limit.                                                                                          |
| Separate dumps without stored skills (DC2-3)                                     | Rejected                     | Today's Try again also gets reviews and documents from storage, so the warm dump keeps the real gap: chat rounds plus `find_jobs` and `pick_jobs`. |
| Record `connect_board` / `fetch_page` (ZO2-N3, CO2-8)                            | Over-engineering             | Run conversation 5 in one sitting and note the confound.                                                                                           |
| Light and dark screenshots for every cell (ZO2-N4)                               | Cut                          | Take the pair only for the recommended cell.                                                                                                       |
| Structural moves (ST2-3/4/5, SY2-17)                                             | Optional                     | Editorial only.                                                                                                                                    |

## Findings

### Z8-B1 🔴 Blocker: every restore erases the cap's ledger, and the opening check is not counted (L111, 119, 123-124, 170, 217)

Fix:

- Before each restore, `run.ts` appends that run's `model_calls` rows (or their sum) to `results.json`.
- `check.ts` writes its own spend to `results.json`.
- The cap and the L217 check read `results.json`, not the table.

Copying the rows out is simpler than keeping `model_calls` out of the restore, because the table has a foreign key to `tasks`.

### Z8-M1 🟡 Major: the opening check runs a cold flagship on the user's own DB and live feeds (L46, 119, 123-124, 204-206)

Fix: drop the flagship from the check.

- The warm-up already runs conversation 1 on cell A. Its `chat` rows are the measured number that replaces the L119 estimate.
- `check.ts` makes only model calls, using two dummy tools and a prompt that requires both to be called in order.

This saves $0.30-0.60 and removes the database problem.

### Z8-M2 🟡 Major: the ways back can't share one failure, and the failure may never happen (L60-68, 126, 129)

Fix:

- **Forced error:** the model request after step N fails, with N = 2 for conversation 1 and N = 1 for conversation 5. `converse` throws before the next round.
- **Kill:** `process.exit` when `pick_jobs` starts. It is paid and is not served from the warm dump.
- **Post-failure dump:** take a dump after each failure and restore it before each way back.

### Z8-M3 🟡 Major: "answered from storage" has no key for skills and must not store a second card (L54, 193)

Fix:

- Store the skill's input on its result message.
- Seed the existing `answered` map from the messages that were kept. Don't add a second lookup.

Seeding is also what stops a resumed skill from calling `addMessage` again. A separate lookup would store the card twice and fail L115.

State the match rule: exact `name + JSON(input)`. When the model rephrases its input, the call misses the match, and L104's "calls run again" already counts that.

### Z8-M4 🟡 Major: rounds, `plan` rounds, note tokens and the killed turn are not in the named sources (L98-106, 191)

Fix: on the branch, write one `model_calls` row at each `finish-step`, tagged with the round number and whether it called `plan`.

- Notes are counted by text length, split at `start-step`.
- The round in flight at a kill is still lost. It is lost equally for every way back because of M2's dump, so report it as a lower bound.

### Z8-M5 🟡 Major: the decision rules can't be decided, and the 15% tests sit inside one-run noise (L139-144)

Use within-run measures:

- **Plan cost:** plan rounds and their tokens as a share of the same turn's chat cost. Keep "at most one more round", comparing B with A and D with C.
- **D against C:** a recorded yes/no with one sentence: "Did the checklist tell the user something before it ran that the notes did not?"
- **Plan items:** "named items called or dropped" is checked from the stored `plan` messages.
- **Notes:** note tokens as a share of chat cost in the same turn, plus a recorded yes/no.
- **L143:** "carry on within 10%" wins only if carry on did not read the page again. Otherwise "from here" ships.
- **L144:** compare total turn cost (chat plus skills), not input tokens.

### Z8-M6 🟡 Major (new): the run order is not sized to $3 (L119-131)

Estimated from the plan's own inputs:

| Item                            | Estimate             |
| ------------------------------- | -------------------- |
| Opening check                   | $0.35-0.70           |
| Warm-up                         | $0.30-0.60           |
| Four cells × five conversations | $0.80-1.60           |
| Resume on A                     | $0.50-1.20           |
| Resume on B                     | $0.20-0.45           |
| History                         | $0.60-1.80           |
| **Total**                       | **about $2.75-6.35** |

Fix:

- Apply M1 and M2.
- The kill in conversation 1 runs "from here" only.
- Resume on B runs "from here" only.
- Script the history run on the warm conversations, so only chat is paid.
- Add the history estimate to Spend.
- Name what the cap gives up first: cell D before history.

These bring the total to about $1.8-3.6.

### Z8-N1 🟢 Nit: keep the 2k cut and say so (L54, 96, 143)

Add one sentence in Risks: part of the "from here" saving may come from less text, and conversation 5 is judged by its card.

### Z8-N2 🟢 Nit (new): the cell setting lives in the DB the restore overwrites (L111, 190)

`run.ts` sets the cell after every restore, reads the value back, and writes it to `results.json`.

### Z8-N3 🟢 Nit: `plan` belongs in reply.ts's `callables`

It still stores a message for the checklist (L196). That message must not appear in history as `[used plan]`.

### Z8-N4 🟢 Nit: `prompt-size.test.ts` also caps instructions plus descriptions below 6,500 characters

Raise both caps on the branch.

### Z8-N5 🟢 Nit: wording

- Add one sentence on the gateway (generate.ts L278-279).
- Write "`search_jobs` (the tool `find_jobs` uses)".
- Name #104, #105 and #106 on the "Not doing" lines.
- State that no scheduled worker runs against the prototype DB.

### Z8-N6 🟢 Nit (new): the flagship's "best one" must be the same job in every cell (L92, 111)

A cell that picks a different job pays for a cold Opus review. Note this under skill cost.

## Smallest change set

B1, M1-M6 and N2. Everything else is either covered by these or editorial.

With the M6 trims the plan fits its $3 cap. Without them it probably does not.
