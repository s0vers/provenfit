# Consolidated EGM review — #82 Hold several conversations, each named from what it is about

Target: [`docs/designs/82-hold-several-conversations-each-named-from-what-it.md`](../../82-hold-several-conversations-each-named-from-what-it.md) (72 lines)
Mode: consolidated report, all five stages, no checkpoints. Review only: the design doc was not edited and no findings were resolved, so each critic stage ran one round.
Split: no "Implementation Plan" heading. FeatureRange = 1–72; DetailedRange = 21–72 (`## Design` onward, which names concrete code).
GoldfishContext: AGENTS.md, ARCHITECTURE.md, DESIGN.md (the doc has no in-repo links). Reviewers could read the code.

| Stage                      | Report                                                                   | Reviewers (all completed)                         | 🔴  | 🟡  | 🟢  |
| -------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------- | --- | --- | --- |
| 5 Initial zoom out         | [zoom_out_report.md](zoom_out_report.md)                                 | zoom-out, inventive-catalyst                      | 2   | 12  | 8   |
| 6 Comprehension            | [comprehension_report.md](comprehension_report.md)                       | comprehension                                     | 0   | 8   | 9   |
| 7 Critic                   | [critic_report.md](critic_report.md)                                     | design, structural, style                         | 6   | 20  | 22  |
| 8 Intermediate zoom out    | [intermediate_zoom_out_report.md](intermediate_zoom_out_report.md)       | zoom-out                                          | 0   | 6   | 3   |
| 9 Implementation readiness | [implementation_readiness_report.md](implementation_readiness_report.md) | implementation-readiness, codebase-details, style | 9   | 39  | 13  |

Raw findings: about 160 across eight reviewers. Consolidated below to 21 action items.

**Verdict: not ready to build.** Three blockers, each raised independently by four to eight reviewers and each checked against the code by the orchestrator. Stage 8's main point is that most of the 160 findings come from four clauses the issue does not need. Deleting or splitting those clauses is cheaper than specifying them.

---

## 🔴 Blockers

### A1. The first message at `/` has no chat to go into, and onboarding has no home

**Lines 11, 33, 36, 46, 60.** Line 11 says nothing is saved before the first message. Line 36 sends the opening and welcome to "the first chat". Line 33 says every action takes a chat id. Today:

- `app/page.tsx:19-21` writes `openingOnce` / `welcomeConnected` when the page loads.
- `saveProvider` writes the welcome into `generalThread()` (`app/actions.ts:75`).
- `connectFromMessage` writes before any model exists.

None of these has a target under the new design. "First chat" is undefined, including after it is deleted. Also undecided:

- which action creates the row on first send, and how the client learns the id;
- how the address becomes `/chat/<id>`;
- whether keying `Conversation` by id remounts it mid-stream and drops the first reply's task (`conversation.tsx:434-486`);
- what an unknown or deleted id returns.

**Suggested shape (IC-5-1, endorsed by ZO-8-6):** an empty chat renders the opening or welcome as its empty state, worked out from settings. The first send creates the chat, stores that greeting as the agent's first message, then the user's message, in one write, and returns the id. "First chat" stops being a concept. Specify the address change so the conversation does not remount mid-reply.
_Sources:_ IC-5-1, ZO-5-5, DE-7-M4, CO-6-6, IR-9-B2, IR-9-B3, CD-9-B2, CD-9-B3, SY-9-M7, SY-9-M4, ZO-8-6.

### A2. Linking the morning run's task to the report chat breaks the run (false failure, and a rerun on delete)

**Line 35.**

- `runningTask()` (`lib/worker/tasks.ts:72-85`) fails any `running` row this process does not hold in its in-memory `live` map. The daily run lives in the worker process, so once its task has a `thread_id`, opening or sending in the report chat mid-run marks the live run failed ("Provenfit restarted before this finished"), and the worker's later `done` overwrites it.
- `tasks.thread_id` is `on delete cascade` (`0007-task-thread.ts:8`) and `runDailyIfDue` decides from the newest `daily_search` row (`daily.ts:42-45`). So deleting the report chat deletes the run record, and the worker searches, spends and reports again the same day.
- Creating the chat before the run also leaves an empty "Morning report" when there are no searches (`daily.ts:59`).

**Suggested shape (ZO-8-1):** delete the clause "its task records that chat, so a failed morning run shows where it would have reported". The worker creates the report chat when it writes a successful report; the task stays unlinked. Do not build a lease or heartbeat now: #87 redesigns restart and resume.
_Sources:_ IC-5-2, IC-5-4, DE-7-B1, DE-7-M1, IR-9-B4, IR-9-M8, CO-6-10, SY-9-M6, ZO-8-1.

### A3. "The report date as its subject" does not fit the schema

**Line 25.** `threads.subject_id` is `uuid` with `unique (kind, subject_id)` (`0001-initial.ts:124,128`), so a date cannot go there and nothing enforces one report chat per day. The doc also says nothing about the time zone.
**Suggested shape (ZO-8-2):** leave `subject_id` null for report chats (nulls are distinct under the unique constraint) and put the date in the title. `isDue` already guarantees one run per local day, and with A2's shape nothing ever has to find "today's report chat". The alternative, if a lookup is wanted, is `subject_id` = the daily task id (IC-5-5).
Also say plainly that the match, question and learning kinds are untouched (SY-9-B1).
_Sources:_ ZO-5-4, IC-5-5, DE-7-B2, CO-6-1, IR-9-B1, CD-9-B1, SY-9-B1, ZO-8-2.

---

## 🟡 Major

### B1. Scope: one issue holds five changes

**Lines 9–48.** It covers multiple chats, report chats, concurrent replies, long-chat performance and summarization, plus a cost-meter fix. Several of the reviewers' blockers and most of the majors sit in the last three. **Suggested:** keep #82 to chats, report chats and per-chat replies (with the side sheet: ZO-8-9 says that without it, narrow screens can reach no chat but a new one). See B2–B4 for the rest. _Sources:_ ZO-5-3, ZO-8-1..4.

### B2. Drop `summarize_thread` and the two summary columns

**Lines 27, 42.**

- Nothing in Why asks for it.
- It is unimplementable as written: the window is never sized, the turn and message units are mixed against `remembered = 20` rows, and there is no timeout or output limit (AGENTS.md requires both).
- It breaks ARCHITECTURE "Editing removes that message and everything said after it" when `rewindTo` / `dropLastReply` cross `summarized_through`.
- It settles the history shape that #87 is scheduled to measure, and that #85 claims.

Stage 5 said defer it; Stage 8 says delete it. _Sources:_ ZO-5-1, IC-5-7, DE-7-M6, CO-6-2, SY-7-M3, SY-7-M5, SY-9-B2, SY-9-M2, SY-9-M9, IR-9-M6, CD-9-M9, ZO-8-4.

### B3. Move long-chat paging and "Measure first" to a follow-up, or specify them fully

**Lines 19, 34, 47, 50–56, 64.** As written:

- The page cursor on time alone skips or repeats rows; the code already breaks ties with `ctid`, which cannot be a cursor.
- "30 or so turns" is not a number, and `limit` counts rows.
- `messagesPage` duplicates `messagesIn` (ARCHITECTURE Rule 2), and its signature is not valid TypeScript.
- `turnsSpent` is unbounded on page load.
- Lazy tool I/O removes the collapsed row's label (`workingOn(part.args)`, `conversation.tsx:135`), and tool output is already capped at 2,000 characters.
- `router.refresh()` on every save re-sends the newest page.
- The benchmark checklist is unlinked, the seed is not reproducible, there is no metric for "visible", and budgets are chosen after the build, so line 64 cannot fail. Line 19 promises "as fast as a short one" while the test compares against trunk.

**Suggested (ZO-8-4):** splitting into chats is itself the fix for line 7. Keep the full load in #82 and open a follow-up that measures after the split, paging only if a stated budget fails. If paging stays: cursor `(created_at, id)` with index `messages (thread_id, created_at, id)`, page boundaries at user messages, extend `messagesIn` instead of adding a function, bound `turnsSpent`, and keep tool input up front.
_Sources:_ ZO-5-2, ZO-5-6, IC-5-9, DE-7-M5, CO-6-12, CO-6-13, ST-7-3, ST-7-7, SY-7-M1, M2, M4, M7, IR-9-M5, IR-9-M11, CD-9-M10, CD-9-M11, CD-9-M13 (cost part), CD-9-N1, SY-9-M5, SY-9-M11, SY-9-M12, ZO-8-4.

### B4. The partial unique index on running tasks: split it out, or specify it

**Lines 29, 62.**

- Leftover `running` rows can make `create unique index` fail.
- `startTask` (`tasks.ts:154-158`) does not catch 23505, so the losing send gets a 500.
- Every action stores the user message before `startTask` (`actions.ts:120-135`, plus `doWithJob`, `connectGithubInChat`, `importMyGithub`, `uploadDocument`), so the loser also leaves a duplicate user turn.
- The race exists today in the one thread, and several chats do not widen it.

**Suggested (ZO-8-3):** its own bug fix with a failing test first (AGENTS.md). If it stays: close stale rows in the migration, insert the task before the message, and map 23505 to the existing `busy` answer.
_Sources:_ ZO-5-8, IC-5-3, DE-7-M3, CO-6-4, IR-9-B4, CD-9-M6, SY-9-M3, ZO-8-3.

### B5. Naming: trigger, lock, failure and existing data

**Lines 14, 26, 41.**

- Running `name_thread` after the answer inside the reply's task keeps the chat `running` for up to 20s: Stop stays, the dot stays, and sends are refused.
- Skill-only first turns (job buttons, GitHub import, some uploads) never call `reply()`, so they are never named.
- Line 26 implies retry on failure; line 41 says only after the first answer.
- "Empty" could mean `''` or null (`title` is `not null`). A rename during the call is overwritten unless the write is conditional.
- The existing thread is titled `'Chat'`, so it would never be named.

**Suggested (ZO-8-6):** "while the title is empty, the next model call also asks for a name, in parallel. The write is `update … where title = ''`, and a failure is retried on the next turn." The migration clears `'Chat'`. Say where the hook lives so skill-only turns are covered, give exact `maxOutputTokens`, and say a naming failure never fails the reply.
_Sources:_ IC-5-6, DE-7-M8, DE-7-M9, CO-6-3, SY-9-M1, SY-9-M8 (remaining part), IR-9-M4, IR-9-M7, CD-9-M8, CD-9-M12, ZO-8-6.

### B6. Delete while a reply runs

**Line 15.** The cascade removes the task row while the live task keeps calling the model. `addMessage` then fails on the foreign key, and `finish` updates nothing. **Suggested:** "Delete stops the reply first (`stopTask`)". Rely explicitly on `model_calls.task_id on delete set null` to keep spend correct. _Sources:_ ZO-5-7, DE-7-M2, CO-6-16, IR-9-M9, CD-9-M7, ZO-8-6.

### B7. Which actions change, and how the chat id reaches them

**Line 33.**

- "Every server action" is too broad: `saveBudget`, `decideProposal` and `saveSearchForm` have no chat.
- The changed set (`sendMessage`, `editMessage`, `retryReply`, `uploadDocument`, `doWithJob`, `connectGithubInChat`, `importMyGithub`, `askInChat`, `doWithJobFromPage`, `saveProvider`) and whether the id is bound or a form field are unstated.
- `SendContext`'s `Chat` (`send.ts:11-19`) and cards (`job-actions.tsx:58`, `connect-github.tsx:31`) carry no id.
- The Today panel's job buttons sit outside `SendContext` (`page.tsx:34`), so they take the redirecting page path and would leave the open chat for a new one on every click.
- Also unstated: what a missing chat returns.

_Sources:_ SY-7-M6, CD-9-B2, CD-9-M3, CD-9-M4, IR-9-M3, SY-9-M4.

### B8. Call sites, file list, commit order and test plan

- `e2e/seed.sql:55-56`'s `on conflict (kind) where kind = 'general'` stops working once `threads_one_general` is dropped, and lines 58, 92 and 99 select "the" general thread.
- About 12 `generalThread()` callers in `app/actions.ts`, plus four test files, one of which asserts the singleton (`test/threads.test.ts:70-71`).
- There is no file list and no commit order, so line 65's "same commits" names none.
- There is no test plan, and Done when omits testable promises: Delete keeps facts, a chosen name survives, report chats are marked, Stop/Edit/Try again stay in their own chat, the header shows the name.

_Sources:_ CD-9-M1, CD-9-M2, IR-9-M1, IR-9-M2, IR-9-M12, IR-9-N4, SY-9-M13.

### B9. The chat list: running dots and growth

**Lines 12, 16, 28.**

- `watchTask` exists only for the open chat, so nothing updates dots in other rows.
- A dot read from the database needs the same live-map rule as `runningTask`, or restart leftovers show as running.
- The list has no kind filter, and it is unstated whether a rename bumps `updated_at` and reorders the list.

**Suggested (ZO-8-6):** the dot is read when the list renders and is not pushed live. Stage 8 disagrees with DE-7-M7 on limits: a few hundred rows a year need no paging.
_Sources:_ DE-7-M7, ST-7-4, IR-9-N3, CD-9-M13 (dot part), ZO-5-11, ZO-8-6.

### B10. Interface spec gaps

- The mockup has no chat list, row, side sheet, rename or delete control.
- `components/ui` has no sheet or menu.
- DESIGN.md:26 ("Narrower layouts… are not built yet") changes but is not listed for update on line 65, and DESIGN.md has no "chat header" section.
- `Page` takes `title: string`, so a rename has no slot (`page.tsx:23,38`).
- Line 12 and line 48 disagree on whether Needs you is in the fixed header, and Needs you has no cap.
- The cost-meter "clipped edge" fix gives no cause or change, and "fixed" is used in two senses.
- How report chats are "marked" is not named; evergreen and amber are reserved.

_Sources:_ IR-9-M10, CD-9-N3, CD-9-N4, ZO-5-12, ST-7-8, ST-7-10, DE-7-N1, DE-7-N2, CO-6-9, SY-9-M10.

### B11. Alternatives and Risks sections (contested)

The EGM feature-spec standard marks their absence as a blocker (ST-7-1/2, DE-7-B3/B4). The sibling docs #83–#87 use the same house layout without them, and Stage 8 (ZO-8-5) argues that once B2–B4 are cut, only three choices remain unweighed: when naming runs, the onboarding empty state, and Delete during a reply. Each fits in one sentence where it applies. **Consolidated view:** do not add the sections; add a one-line "why this, not X" to the few remaining choices. Kept at Major so the author decides.

### B12. Terms used for one thing, and undocumented domain change

"Chat", "conversation" and "thread" are used for one entity. ARCHITECTURE's Domain table defines Thread as about a match, question, learning or report, and this adds a general kind, but line 65 does not list the Domain table for update. _Sources:_ SY-7-M8, SY-9-N1.

---

## 🟢 Nits

- **C1. Existing behaviour written as new work.** The tier fallback (`gateway.ts`: `fast: of("fast") ?? mid`; a local model serves all tiers) and the Chat icon going to `/` (`rail.tsx:21`). _Sources:_ ZO-5-10, IC-5-11, DE-7-N3, IR-9-N2, CD-9-N2. (SY-9-M8's claim that the fallback is missing is **refuted**.)
- **C2. There is no "Ask in chat" button (line 17).** `askInChat` is reached only from "Not a fit". _Source:_ CD-9-M5.
- **C3. `stepRaised` atomic append (line 37)** must live in `lib/settings`, keeping the zod check. A duplicate ask across two concurrent chats (IC-5-8) is accepted, per ZO-8-7. _Sources:_ IC-5-8, CO-6-5, IR-9-N1, CD-9-M14, SY-9-N3, ZO-8-7.
- **C4. Interim one-turn chats from job buttons** until #83, and the Chat icon always opening a blank `/` (losing the current chat). Accept and state them. _Sources:_ IC-5-10, DE-7-N4, ZO-8-8.
- **C5. References.** `s0vers/provenfit#82` is not a link; the series is "#82 to #88" but only #82–#87 exist; #83 and #85 are not linked; ARCHITECTURE.md and DESIGN.md are not linked; "the map" is undefined. _Sources:_ ST-7-5, CO-6-11, CO-6-14, CO-6-17, SY-9-N5.
- **C6. Wording.** Hedged numbers ("about 50", "about ten", "30 or so"); "usual suggestions" (DESIGN.md: Next steps chips); "three numbers" (ARCHITECTURE Success shows two); "Newest first" by what; "set once" vs rename; "goes" / "drop"; "after a restart" of what; "picking up where it is". _Sources:_ SY-7-M4, SY-7 nits, SY-9 nits, CO-6-15.
- **C7. Section order.** Non-goals sit after Done when; Measure first sits after Design. _Sources:_ ST-7-6, ST-7-7.
- **C8. Altitude.** CSS classes, token counts and function lists sit in a design doc. _Source:_ ZO-5-9.

---

## Traceability matrix

| Item | Raw findings                                                                                                                                                                                         |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1   | IC-5-1, ZO-5-5, DE-7-M4, CO-6-6, IR-9-B2, IR-9-B3, CD-9-B2, CD-9-B3, SY-9-M4, SY-9-M7, ZO-8-6                                                                                                        |
| A2   | IC-5-2, IC-5-4, DE-7-B1, DE-7-M1, IR-9-B4, IR-9-M8, CO-6-10, SY-9-M6, ZO-8-1                                                                                                                         |
| A3   | ZO-5-4, IC-5-5, DE-7-B2, CO-6-1, IR-9-B1, CD-9-B1, SY-9-B1, ZO-8-2                                                                                                                                   |
| B1   | ZO-5-3, ZO-8-1, ZO-8-2, ZO-8-3, ZO-8-4, ZO-8-9                                                                                                                                                       |
| B2   | ZO-5-1, IC-5-7, DE-7-M6, CO-6-2, SY-7-M3, SY-7-M5, SY-9-B2, SY-9-M2, SY-9-M9, IR-9-M6, CD-9-M9, ZO-8-4                                                                                               |
| B3   | ZO-5-2, ZO-5-6, IC-5-9, DE-7-M5, CO-6-12, CO-6-13, ST-7-3, ST-7-7, SY-7-M1, SY-7-M2, SY-7-M4, SY-7-M7, IR-9-M5, IR-9-M11, CD-9-M10, CD-9-M11, CD-9-M13, CD-9-N1, SY-9-M5, SY-9-M11, SY-9-M12, ZO-8-4 |
| B4   | ZO-5-8, IC-5-3, DE-7-M3, CO-6-4, IR-9-B4, CD-9-M6, SY-9-M3, ZO-8-3                                                                                                                                   |
| B5   | IC-5-6, DE-7-M8, DE-7-M9, CO-6-3, SY-9-M1, SY-9-M8, IR-9-M4, IR-9-M7, CD-9-M8, CD-9-M12, ZO-8-6                                                                                                      |
| B6   | ZO-5-7, DE-7-M2, CO-6-16, IR-9-M9, CD-9-M7, ZO-8-6                                                                                                                                                   |
| B7   | SY-7-M6, CD-9-B2, CD-9-M3, CD-9-M4, IR-9-M3, SY-9-M4                                                                                                                                                 |
| B8   | CD-9-M1, CD-9-M2, IR-9-M1, IR-9-M2, IR-9-M12, IR-9-N4, SY-9-M13                                                                                                                                      |
| B9   | DE-7-M7, ST-7-4, IR-9-N3, CD-9-M13, ZO-5-11, ZO-8-6                                                                                                                                                  |
| B10  | IR-9-M10, CD-9-N3, CD-9-N4, ZO-5-12, ST-7-8, ST-7-10, DE-7-N1, DE-7-N2, CO-6-9, SY-9-M10, SY-7 nit (line 48)                                                                                         |
| B11  | ST-7-1, ST-7-2, DE-7-B3, DE-7-B4, ZO-8-5                                                                                                                                                             |
| B12  | SY-7-M8, SY-9-N1                                                                                                                                                                                     |
| C1   | ZO-5-10, IC-5-11, DE-7-N3, IR-9-N2, CD-9-N2, SY-9-M8 (refuted)                                                                                                                                       |
| C2   | CD-9-M5                                                                                                                                                                                              |
| C3   | IC-5-8, CO-6-5, IR-9-N1, CD-9-M14, SY-9-N3, ZO-8-7                                                                                                                                                   |
| C4   | IC-5-10, DE-7-N4, ZO-8-8                                                                                                                                                                             |
| C5   | ST-7-5, CO-6-11, CO-6-14, CO-6-17, SY-9-N5                                                                                                                                                           |
| C6   | SY-7-M4, SY-7 nits, SY-9 nits, CO-6-7, CO-6-8, CO-6-15                                                                                                                                               |
| C7   | ST-7-6, ST-7-7                                                                                                                                                                                       |
| C8   | ZO-5-9                                                                                                                                                                                               |

## Disagreements between reviewers

- **Summary:** defer (ZO-5-3) vs delete (ZO-8-4). Consolidated: delete from #82.
- **Report chat identity:** a date column (DE-7-B2) vs the task id as subject (IC-5-5) vs no subject, date in the title (ZO-8-2). Consolidated: no subject.
- **Morning-run linkage:** a lease or heartbeat (IC-5-2, DE-7-B1) vs dropping the link (ZO-8-1). Consolidated: drop the link; #87 owns restart.
- **Alternatives and Risks sections:** required (ST-7, DE-7) vs not needed (ZO-8-5). Left to the author (B11).
- **Chat list paging:** needed (DE-7-M7) vs not (ZO-8-6). Consolidated: not needed.
- **Side sheet:** cut (ZO-5-3) vs keep (ZO-8-9). Consolidated: keep.
- **Fast-tier fallback:** missing (SY-9-M8) vs exists (five others). Checked in code: it exists.
