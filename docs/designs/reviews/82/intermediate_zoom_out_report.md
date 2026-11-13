# Stage 8: Intermediate Zoom Out — #82 Hold several conversations

Target: full file, lines 1–72 (unchanged since Stage 5). Reviewer: egm-zoom-out (completed). It read the Stage 5–7 reports, AGENTS.md, ARCHITECTURE.md, DESIGN.md, sibling docs #83 and #87, and the relevant code.

**Verdict: needs revision, mostly by deleting.** Applying every Stage 5–7 fix as written would take the document from 72 lines to about 120: Alternatives and Risks sections, a task lease, an owner column, a date column with a time-zone rule, cursor tie-breakers, page boundaries, bounded `turnsSpent`, summary invalidation, 23505 mapping, pre-index cleanup, a step claim, and cross-chat data flows. Four clauses the issue does not need cause about 30 of those findings.

## Findings

**ZO-8-1 🟡 Line 35: delete "its task records that chat, so a failed morning run shows where it would have reported". Do not add a lease.** This clause causes the false-failure blocker (DE-7-B1 / IC-5-2), the re-run on delete (IC-5-4 / DE-7-M1) and CO-6-10. Nothing in Why or What the user sees asks for it, and today a failed run shows in no chat (`daily.ts` inserts the task with no `thread_id`). A lease or owner column builds task-ownership machinery just before #87 redesigns restart and resume. Instead, `daily.ts` creates the report chat when it writes the report after a successful run, and its task stays unlinked.

**ZO-8-2 🟡 Line 25: drop "with the report date as its subject". No date column.** `isDue` already guarantees one run per local day. Report chats with null `subject_id` are allowed (nulls are distinct under `unique (kind, subject_id)`, as the comment in `0004-one-general-thread.ts` notes). The date goes in the title (line 16). Nothing has to find "today's report chat", because it is created in the step that writes the report. This removes DE-7-B2, ZO-5-4, IC-5-5 and the report part of CO-6-1.

**ZO-8-3 🟡 Lines 29, 62: move the partial unique index out of #82.** The two-sends race exists today in the one thread; several chats do not widen it, since `runningTask` is already per thread. The index brings in stale-row cleanup before creation, the clash with the lazy cleanup in `runningTask`, an unhandled unique violation in `startTask`, an undefined loser response, and a longer naming lock. Make it its own bug fix with a failing test first (AGENTS.md). This removes ZO-5-8, IC-5-3, DE-7-M3, CO-6-4 and Done-when line 62.

**ZO-8-4 🟡 Lines 19, 27, 42, 47, 50–56, 64, part of 66: delete the summary; move paging and Measure first to a follow-up.** Splitting into chats already fixes the slowness on line 7: new chats, report chats and #83's job chats are short, and only the migrated general thread stays long. `summarize_thread` settles the history shape that #87 is scheduled to measure ("History across the user's messages"), and #85 claims reuse of earlier context. Correct paging costs a tie-break cursor, an index, turn-aligned pages, bounded `turnsSpent`/`lastFailure` and a lazy tool-row fetch. Tool output is already capped at 2,000 characters. #82 keeps the full load; a follow-up measures after the split and pages only if a budget fails. This removes ZO-5-1, -2, -6, IC-5-7, -9, DE-7-M5, -M6, CO-6-2, -12, -13, SY-7-M1, -M2, -M3, -M5, -M7, ST-7-3 and ST-7-7. _Differs from ZO-5-3:_ delete the summary, not defer it.

**ZO-8-5 🟡 Do not add Alternatives and Risks sections (ST-7-1/2, DE-7-B3/B4).** After ZO-8-1 to -4, only three unweighed choices remain: when naming runs, the onboarding opening in an empty chat, and Delete during a reply. Each fits in one sentence where it applies. The sibling docs #83 and #87 use the same house layout without these sections.

**ZO-8-6 🟡 The fixes that are needed, kept small.**

- _Onboarding (lines 11, 36; IC-5-1, DE-7-M4, ZO-5-5, CO-6-6). This is the one remaining blocker._ An empty chat shows the opening or welcome as its empty state, worked out from settings, and stores it as the agent's first message when the first user message is sent. "The first chat" stops being a concept, line 60 stays true, and the page-load writes in `app/page.tsx:19-21` go. The Settings path (`saveProvider` → `welcomeConnected(generalThread())`, `app/actions.ts:75`) needs the same rule.
- _Naming trigger (lines 26, 41; IC-5-6, DE-7-M8, CO-6-3, DE-7-M9)._ "While the title is empty, a reply also asks for a name, started alongside the model call." A failure retries on the next reply, the answer never waits behind naming, and the migrated general thread only needs its title cleared from 'Chat' to be named.
- _Delete while running (line 15; ZO-5-7, DE-7-M2)._ "Delete stops the reply first." With ZO-8-1 applied, the cascade on `tasks` is harmless.
- _Running dots (line 12; DE-7-M7, ST-7-4)._ The dot is read from running tasks when the list renders, not pushed live to chats that are not open. _Differs from DE-7-M7:_ a few hundred rows a year need no list limit or paging.

**ZO-8-7 🟢 Line 37 / IC-5-8: no atomic step claim.** A duplicate ask needs two chats replying at once during onboarding, and the cost is a question asked twice. Keep the single-statement append.

**ZO-8-8 🟢 Line 17 / IC-5-10: no reuse of the newest chat about a job.** That would build #83 early. Accept one-turn chats for one release.

**ZO-8-9 🟢 Line 13: keep the side sheet.** _Differs from ZO-5-3:_ without it, below 1280px the only chat you can reach is a new one at `/`. Name DESIGN.md Shell line 26 for update on line 65 (ST-7-10).

## Net effect (reviewer's estimate)

Data drops from 5 bullets to 3, Server from 5 to 4, Model calls from 2 to 1. Measure first and two Done-when lines go, and ZO-8-6 adds about four one-line statements back. The result is about 60 lines. What remains of Stages 6–7 is wording: undefined terms, the Needs you mismatch, and links.
