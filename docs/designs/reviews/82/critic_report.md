# Stage 7: Critic Review — #82 Hold several conversations

Target: `docs/designs/82-hold-several-conversations-each-named-from-what-it.md`, FeatureRange 1–72. Round 1 only (review-only run: no fixes applied, so no further rounds).
Standard for design and structural: `feature-spec-standard.md`. Context: AGENTS.md, ARCHITECTURE.md, DESIGN.md.

| Reviewer       | Status    | Blockers | Majors | Nits |
| -------------- | --------- | -------- | ------ | ---- |
| egm-design     | completed | 4        | 9      | 4    |
| egm-structural | completed | 2        | 3      | 5    |
| egm-style      | completed | 0        | 8      | 13   |

The orchestrator checked these claims against the code: `runningTask()` fails any `running` row the current process does not hold (`lib/worker/tasks.ts:72-85`); `tasks.thread_id` cascades on delete (`0007-task-thread.ts:8`); `runDailyIfDue` decides from the newest `daily_search` row (`lib/worker/daily.ts:42-45`); the general thread is created with `title = 'Chat'` (`lib/threads/index.ts:36`); `saveProvider` writes the welcome into `generalThread()` (`app/actions.ts:75`); `threads_one_general` is a partial unique index (`0004-one-general-thread.ts:8`).

## egm-design (verdict: revise)

**DE-7-B1 🔴 The app marks the worker's running daily task failed (lines 35, 63).** The daily run is in the worker process. Once its task carries a `thread_id`, opening or sending in the report chat calls `runningTask`, which fails the row because it is not in the app's in-memory `live` map. The user sees a false failure, the one-reply guard lifts, and the worker's later `done` overwrites the row. Fix: no `thread_id` until the run finishes, an owner-process column, or a heartbeat/lease.

**DE-7-B2 🔴 "Report date as its subject" does not fit the schema (line 25).** `subject_id` is `uuid`; only `unique (kind, subject_id)` exists; nothing enforces one report chat per day. Name the column/type, the constraint, and whose time zone sets the date.

**DE-7-B3 🔴 No Alternatives section.** Unweighed choices: keyset vs offset paging (47); partial unique index vs advisory lock / `for update` (29); naming inside the reply vs its own task or in parallel (41); rolling summary vs bigger window or retrieval (42); one report chat per day vs one report thread (16); side sheet vs collapsible panel (13).

**DE-7-B4 🔴 No Risks and Mitigations section.** The failure modes in B1, M1–M3, M5, M7 are unaddressed.

**DE-7-M1 🟡 Deleting a report chat makes the daily run happen again (lines 15, 29, 35).** Cascade deletes the task; `runDailyIfDue` then sees no run today and searches again, spends budget, and recreates the chat. A failed run deleted this way loses its error. Fix: `on delete set null`, or a separate last-run record.

**DE-7-M2 🟡 Delete while a reply runs (line 15).** The in-memory task keeps calling the model; `addMessage` fails on the foreign key; `finish` updates zero rows; spending continues. Fix: delete calls `stopTask` first, or is refused while running.

**DE-7-M3 🟡 Partial unique index: no migration plan, no defined loser response (line 29).** Leftover `running` rows from a crash or today's race can make `create unique index` fail. `startTask` (`tasks.ts:154-158`) does not handle a unique violation, so the second send gets a 500. Fix: migration fails stale rows first; map 23505 to `{ error: busy }`.

**DE-7-M4 🟡 "Nothing saved until first message" vs onboarding and Settings (lines 11, 36).** `openingOnce` writes on page load; `saveProvider` writes the welcome into `generalThread()`. With no chat at `/`, the opening has nowhere to go and a model connected on Settings has no chat for the welcome. "First chat" is undefined, including after it is deleted. Without a rule, `welcomeConnected` fires in every new empty chat.

**DE-7-M5 🟡 Paging by time skips or repeats (line 47); `turnsSpent` unbounded.** Ties are broken today by `ctid`, which is not a cursor. Key on `(created_at, id)` with index `messages (thread_id, created_at, id)`. `turnsSpent` (`tasks.ts:117-141`) joins every task's model calls for the whole chat, which alone may break the server-time budget.

**DE-7-M6 🟡 Summary has no unit and Edit/Try again can make it wrong (lines 27, 42).** The window is 20 messages (`reply.ts:13`), including tool rows; "ten turns" mixes units. `rewindTo`/`dropLastReply` crossing `summarized_through` leave withdrawn words in the summary, breaking ARCHITECTURE "Editing removes that message and everything said after it". Where the call sits in the reply, and its cost on a local model, are unstated.

**DE-7-M7 🟡 Chat list grows without limit; running dots unspecified (lines 12, 16, 28).** One report chat a day plus one per job-page button; `listThreads` has no limit; each row needs a running check and a first-message lookup. `watchTask` is per task and exists only while that chat is open, so nothing updates the dot for other chats. Specify the query, limit or paging, and how dots update.

**DE-7-M8 🟡 Naming inside the reply's task keeps the chat locked (line 41).** Up to 20s of Stop, dot and refused sends after the answer; worse on local models. Skill-only button turns produce no model answer: does naming run? After a failed or stopped first reply? Define the trigger.

**DE-7-M9 🟡 No migration for existing data (lines 25–26, 35).** The existing general thread has `title = 'Chat'`, so it will never be auto-named. Earlier morning reports stay inside it. State the migration.

**DE-7-N1 🟢** Line 12 vs 48 vs DESIGN.md:22 on Needs you.
**DE-7-N2 🟢** Line 16 "marked in the list": name the mark; evergreen and amber are reserved.
**DE-7-N3 🟢** Line 41 restates existing tier fallback.
**DE-7-N4 🟢** Chat icon always going to blank `/` loses the chat the user was in; job-page buttons fill the list until #83; budgets not recorded anywhere, so line 64 cannot be checked from the spec.

## egm-structural (verdict: fail)

**ST-7-1 🔴 No Alternatives Considered section** (same list as DE-7-B3, plus naming once vs re-naming, and `kind = 'report'` vs a separate table).

**ST-7-2 🔴 No Risks & Limits section.** Unlisted failure modes: `name_thread` timeout inside the reply; a bad summary sent on every later reply; delete during a reply; unknown or stale chat id; migrating the existing general thread when `threads_one_general` is dropped; index creation failing on existing data; fast-tier cost against the daily budget.

**ST-7-3 🟡 "The benchmark checklist" (line 52) is unlinked** and not found in AGENTS.md, ARCHITECTURE.md or DESIGN.md, yet the pass gate (56, 64) depends on it.

**ST-7-4 🟡 Design section lists parts but no data flows (21–48).** Missing: how the list learns of new/renamed/deleted chats; how the running dot reaches rows of unopened chats; how the side sheet and Today panel share one source; how "switching away and back shows the running one picking up" works when `Conversation` is keyed and remounts (line 46).

**ST-7-5 🟡 Line 3 references.** `s0vers/provenfit#82` is not a link; the series is "#82 to #88" but only #82–#87 docs exist; #83 and #85 are not linked to their docs.

**ST-7-6 🟢** Non-goals sit last, after Done when; no Goals heading.
**ST-7-7 🟢** "Measure first" sits after Design, contradicting its own ordering.
**ST-7-8 🟢** Line 12 vs 48 on Needs you.
**ST-7-9 🟢** `threads_one_general` undefined in the doc.
**ST-7-10 🟢** DESIGN.md has no "chat header" section to update; DESIGN.md line 26 ("Narrower layouts... are not built yet") changes with line 13 and should be named.

## egm-style

**SY-7-M1 🟡 Speed claims cannot be checked and disagree with the pass test (7, 19, 64).** "Instantly" / "as fast as a short one" vs budgets from a baseline; line 7 asserts slowness before it is measured.
**SY-7-M2 🟡 "Message" and "turn" mixed (19, 42, 47, 54).** Define a turn once or pick one unit.
**SY-7-M3 🟡 "The window" undefined (27, 42).**
**SY-7-M4 🟡 Hedged thresholds (41, 42, 47):** "about 50", "about ten", "30 or so". Give the numbers.
**SY-7-M5 🟡 Line 42 overclaims:** a summary does not mean the early part "is remembered".
**SY-7-M6 🟡 Line 33 too broad:** settings, profile and search actions have no chat.
**SY-7-M7 🟡 Lines 52, 54:** unlinked checklist; seed mix "realistic" is not reproducible, so budgets are not repeatable.
**SY-7-M8 🟡 "Chat", "conversation", "thread" used for one thing.** ARCHITECTURE Domain defines Thread as about a match, question, learning or report; this adds a general kind, but line 65 does not list the Domain table for update.

Nits (🟢): line 3 redundancy; line 11 "usual suggestions" (DESIGN.md calls them Next steps chips); line 12 "as today", "three numbers" (ARCHITECTURE Success shows two), Needs you omitted, "Newest first" by what; line 13 unnamed "chats button"; line 14 "set once" vs rename ("The automatic name is set once"); line 16 how it is marked; line 25 `threads_one_general` and "subject"; line 34 "goes"; line 36 undefined messages and "first chat"; line 37 "raised step"; line 41 "mid model" vs "middle tier", new or existing; line 48 "fixed" used in two senses; line 55 measurement point; line 61 "picking up where it is"; line 71 "the map".

## Orchestrator note on severity

The two structural blockers (ST-7-1, ST-7-2, mirrored by DE-7-B3, DE-7-B4) come from the EGM feature-spec template. The sibling design docs #83–#87 use the same house layout without those sections. The consolidated report keeps the substance (unweighed choices and unlisted failure modes) at 🟡 Major. Most of the specific failure modes are already counted as their own findings.
