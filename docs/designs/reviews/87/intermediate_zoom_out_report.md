# Stage 8: Intermediate Zoom Out report

Target: `docs/designs/87-prototype-a-turn-as-visible-steps-that-can-resume.md`, lines 1-71, unchanged since Stages 5-7.
Reviewer: `egm-zoom-out` (completed), given the Stage 5, 6 and 7 reports and asked to judge the proposed additions at altitude and to settle conflicts between them.

Verdict: **Revise.** 1 Blocker, 5 Major, 2 Nit. Most earlier findings are best settled by cutting scope, not by adding detail.

Elephant check: Z8-1's code claims were verified in this session. `lib/threads/reply.ts` stores each chat tool call as a `tool` message inside the call (`keep`, around L186-201) and each skill result as a message right after `runSkill` (around L214-216). `messageLine` (L59-76) renders them as `[used X]` and `[ran kind: brief]`. `dropLastReply` (`lib/threads/index.ts` L115-131) deletes every agent message after the user's last one, except an `import_document` card for an attached file and the daily report.

## Z8-1 🔴 Blocker: resume mostly works already, and the plan never measures that (L13-15, 44-45, 48-53, 60)

Tool and skill results are written during the turn, survive a failure, Stop or restart (only Try again's `dropLastReply` deletes them), and the next turn sees them as short accounts. The prompt forbids repeating a call with the same input, and "Spending once" returns stored reviews and documents. So "carry on" after a failure already resumes from step accounts. The cheap build: Try again from here = `dropLastReply` that keeps the failed turn's tool and skill messages; Continue = send that as a message. Line 60 compares resume against a full re-run; the fair baseline is the existing path. The real caveat to measure: `[used fetch_page]` drops tool output, so a resumed turn may fetch again.

This settles IC-3 (one owner: messages), IC-4 and DC-9 (messages are already durable per step), CO-6 and IC-1 (`brief` and `messageLine` write the accounts) and DC-6 and CO-5 (a step is a tool or skill call when there is no plan).

## Z8-2 🟡 Major: drop the dependency on #85 (L24, 53)

`turnsSpent` (tasks.ts L117-141) already gives tokens, cost and time per task; rounds can be counted from stored tool and skill messages or step events. L53 is unnecessary for a prototype. #85 itself kept its map in memory and left storage to the next issue (#85 L126). Settles ZO-7, DC-11 and CO-2.

## Z8-3 🟡 Major: cut the history experiment (L30-37, 63)

The only reachable provider never reads its cache back (ARCHITECTURE.md L118-119), so the result is known. The full-history arm is a build (message arrays, replayed signed thinking, DC-7), not a measurement. IC-1's third arm is moot under Z8-1. Cutting it removes CO-1, ST-4, SY-1, CO-3, CO-4. Leave one line under "Left out".

## Z8-4 🟡 Major: cut the Go gate (L43)

It needs a cost estimator that does not exist, a paused state `tasks.state` lacks, and scripted approval; none bears on which version wins. ARCHITECTURE.md L49-50 asks only that the estimate be shown first. Leave to #88. Settles DC-10, IC-6 and SY-7 by removal.

## Z8-5 🟡 Major: cut the matrix to a 2×2 (L17-22, 57-66)

Drop version 3: skills already run as separate calls, it depends on #85/#86's map, and it costs the most to build. Drop the separate fast-tier planner. That leaves plan tool on/off × notes on/off, with today's loop as off/off. Measure resume only on the two no-notes cells, against the existing path. Instead of per-cell estimates, state a run order with one run per cell, and report cells the $3 cap does not reach as not measured.

## Z8-6 🟡 Major: keep four one-line rules; downgrade the Risks Blocker

A full Risks section (DC-1, ST-1) is too much for a throwaway prototype. Keep:

1. The same starting state for every run (reuse #85's local snapshot, #85 L95), so run order does not set skill costs.
2. Recordings, screenshots and snapshot stay local and git-ignored; only numbers are committed.
3. The plan arm's confounds: `maxRounds = 6` (generate.ts L229) and the 22-tool cap in `test/prompt-size.test.ts`. Raise the round cap equally for all arms, or count plan rounds separately.
4. A minimal correctness check: a resumed or continued turn ends with the same skill cards and job ids as an uninterrupted run.

Drop: stale accounts, trace growth, facts changing between failure and resume, trace shape (ST-6), the H3 restructure (ST-5), a formal Goals section. A "Left out" list as in #85 (L45-48) covers non-goals: history, Go, version 3, separate planner, step editing.

## Z8-7 🟢 Nit: name two failure injection points (L60)

A forced error after the Nth tool call, and a process kill mid-turn (the only way to test restart-resume).

## Z8-8 🟢 Nit: small fixes that survive the cuts

L28 "If neither works" (CO-8); L57 list the five conversations (CO-17, ST-10, SY-9); L22 move the beta header and model names into the check (ZO-10, SY-4). Other term and style nits are the author's call.

## Smallest set of changes

1. Make the existing stored-messages path the resume baseline; reframe the new resume as "keep the failed turn's messages, then Continue"; rewrite Design (L48-53) around messages, not `tasks.trace`.
2. Remove the #85 dependency; delete L53.
3. Add a "Left out" list: history, Go, version 3, separate planner, step editing.
4. Restate the test set as a 2×2 of plan and notes, resume measured on the no-notes cells, a run order, and not reached = not measured.
5. Add the four one-line rules of Z8-6.
6. Name the two failure points.

Keep as is: the opening check (L28), step editing left out (L46), the exit in "Done when", the facts in "Today", the cost cap.
