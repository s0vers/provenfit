# Consolidated EGM review, round 2 — #82 Hold several conversations

Target: [`docs/designs/82-hold-several-conversations-each-named-from-what-it.md`](../../../82-hold-several-conversations-each-named-from-what-it.md), revised (168 lines).
Mode: consolidated, all five stages, one round per critic stage, review only.
Split: `## Implementation plan` at line 115, so FeatureRange 1–114 and DetailedRange 115–168.
GoldfishContext: AGENTS.md, ARCHITECTURE.md, DESIGN.md, `followups/82.md`, #83, #85, #87 (the doc's own links), plus code.
Settled decisions passed to every reviewer: #89/#90/#91 split-outs; greeting as the empty state of `/`; daily task unlinked; report chats with a null subject and the date in the title; old conversation as an ordinary chat. **No reviewer found that a settled decision breaks anything.** One suggestion (C5 below) goes beyond them; it is flagged.

| Stage | Report                                                                   | Reviewers (all completed)                         | 🔴  | 🟡  | 🟢  |
| ----- | ------------------------------------------------------------------------ | ------------------------------------------------- | --- | --- | --- |
| 5     | [zoom_out_report.md](zoom_out_report.md)                                 | zoom-out, inventive-catalyst                      | 1   | 7   | 9   |
| 6     | [comprehension_report.md](comprehension_report.md)                       | comprehension                                     | 0   | 5   | 7   |
| 7     | [critic_report.md](critic_report.md)                                     | design, structural, style                         | 0   | 8   | 18  |
| 8     | [intermediate_zoom_out_report.md](intermediate_zoom_out_report.md)       | zoom-out                                          | 0   | 5   | 3   |
| 9     | [implementation_readiness_report.md](implementation_readiness_report.md) | implementation-readiness, codebase-details, style | 2   | 26  | 20  |

About 110 raw findings, down from about 160 in round 1, consolidated to 2 blockers, 12 majors and nits.

**Verdict: close, not ready to build.** The design (lines 1–114) has no blocker and every round-1 blocker is resolved. The two blockers are new defects in mechanisms the revision added: the delete path and the message ordering in `newThread`. Each has a one-line fix. Most majors are about the implementation plan: commits that break existing tests, and choices left to the implementer.

---

## 🔴 Blockers

### A1. Deleting a chat loses the cost of the reply it stops

**Lines 36, 75, 107, 128.** `stopTask` only aborts (`tasks.ts:224-227`). `deleteChat` then deletes the thread, and `tasks.thread_id on delete cascade` (`0007:8`) deletes the task row. `converse` writes its single `model_calls` row at the end of the turn, in its `catch` after the abort, with `call.taskId` (`generate.ts:122-132, 320-329`). That id no longer exists, so the insert fails the foreign key and the whole turn's cost is never recorded. This breaks AGENTS.md "every model call … recorded with its cost" and Done when 5. Commit 6's planned test only covers rows written before the delete, so it passes while the bug ships.
**Smallest fix (ZO8-1):** migration 0010 also changes `tasks.thread_id` to `on delete set null`. The cascade argument on line 63 no longer applies, because the daily task stays unlinked. Keep `stopTask`. Test: delete while a mocked `converse` is pending, then assert its `model_calls` row exists.
_Sources:_ IC-R2-1, DE-R2-1, IR-R2-B2, ZO8-1. Verified in code.

### A2. `newThread`'s +1 ms spacing can put the agent's answer above the user's message

**Lines 43, 70, 136–137.** The user's message is stored at `now() + 1ms`. Two answers are written straight after in a new statement with plain `now()`, often less than 1 ms later: `connectFromMessage`'s `askAgain`, the first thing a new user sees after typing "hi" with no model, and the refused-token reply. They sort before the user's row (`messagesIn` orders by `created_at, ctid`), and `dropLastReply`/`lastFailure` (`created_at > asked`) stop seeing them.
**Two fixes; the author picks:**

- (a) Store only the user's message and keep the greeting a view of `/` (ZO8-5). This removes the ordering scheme, its `rewindTo` test, and the shown-vs-stored greeting mismatch (IC-R2-7, DE-R2-N3). It goes beyond the settled decision, which covers showing the greeting, not storing it.
- (b) Keep storing the greeting, but anchor the last message at `now()` and step earlier ones back by 1 ms each (IC-R2-3, IR-R2-B1).

Either way, add a test: no provider, first message "hi", order is [(greeting), user, askAgain].
_Sources:_ IC-R2-3, IR-R2-B1, ZO8-5, IC-R2-7, DE-R2-N3.

---

## 🟡 Major

### B1. `runningThreads()` as written fails the worker's live morning run

**Lines 58, 127.** "Every running row" includes the `daily_search` row (running, null `thread_id`, held by the worker process). Each Chats-list render in the app would mark it failed. The worker's later `state = 'done'` (`daily.ts:54-57`) never clears `error`, so a successful run keeps "Provenfit restarted before this finished." This reintroduces the hazard line 63 rejects, and it writes during a render. **Fix (ZO8-2):** a read-only query of running tasks inner-joined to general/report chats, kept to the ids this process holds. Restart cleanup stays in `runningTask`. Test that a null-thread running row is untouched. _Sources:_ IC-R2-2, DE-R2-2, CD-R2-7, IR-R2-M7, ZO-R2-6, ST-R2-3 (side effect), ZO8-2.

### B2. The commit sequence breaks tests and hides history (line 119 is false)

- Commit 1 breaks `test/worker.test.ts:126,144,163,180`, which read the report from `generalThread()`. Move them in commit 1, and drop `daily.ts` from commit 3's caller list.
- Commit 3 breaks:
  - `test/migrate.test.ts:34` (expects `"9"`);
  - `test/threads.test.ts:201-241, 309-344` (including line 343's assertion that `connectFromMessage` stores the message) and `:586-597`;
  - `e2e/screens.spec.ts:5` (the `/` h1 "Chat", accessibility check, chat shots), `:82-100` (`toHaveURL(/\/$/)`) and `:183-198` (the seeded card at `/`).
- Also missing: `lib/db/migrations/index.ts` registration, `seed.sql` lines 58, 92 and 99, the files `send.ts`, `job-actions.tsx` and `connect-github.tsx`, and Create/Modify/Delete marking.
- From commit 1 to 4, report chats exist that no screen shows. From commit 3 to 4, the old conversation is reachable only by uuid.
- **Fix (ZO8-7):** order the commits as addresses → list → naming → reports → rename/delete → sheet, with commit 2 gone (B9). List every test and spec each commit rewrites.

_Sources:_ IR-R2-M1, M2, M10, CD-R2-1, 3, 4, 8, 9, IC-R2-5, ZO8-7, SY-R2-9 nits.

### B3. The action helper and action tests are undesigned

- **Lines 76, 124, 126.** The helper has no name, signature, home or callback shape. Every action stores something between check and start (`say()`, token check, `rewindTo`, `dropLastReply`, document read, `newThread`), so it cannot be a plain check-then-start.
- Commit 3 tests "an action on a deleted chat", but the helper that checks arrives in commit 4.
- No test imports `app/actions`. Name the test file, the mocks for `next/cache` and `next/navigation`, and how a test awaits naming that runs beside the task, or a stray write lands after the next `truncate`.

_Sources:_ IR-R2-M3, M4, IC-R2-9.

### B4. How the chat id reaches cards, and how page buttons make a chat

- **Lines 69, 71.** `doWithJob` and `importMyGithub` gain a required id, but their in-chat callers are cards (`job-actions.tsx:58`, `connect-github.tsx:31`) reading `SendContext`, whose `Chat` (`send.ts:11-19`) has no id. Decide: `chat` on the context, or `run` passes it.
- `doWithJobFromPage`/`askInChat` call `doWithJob`, which refuses null. Undecided: whether the chat is made before or after the job lookup (a missing job could leave an empty chat), and whether it carries a greeting.
- `newThread`'s message type is undefined: a `SkillResult` on line 62, strings on line 70, and a file part for uploads.

_Sources:_ CD-R2-5, IR-R2-M5, M6, IC-R2-10, DE-R2-N2.

### B5. Before a model is connected, the first message must be stored with the key hidden

**Lines 53, 70, 137.** Today `connectFromMessage` stores `hideKeys(text)` (`setup.ts:49`). The plan moves storing into `newThread` without saying the text passes through `hideKeys`. Unchanged, it puts the API key in `messages` and later in prompts, against ARCHITECTURE Onboarding. Also unstated: what stores a second pre-connection message in an existing chat. Line 53 says "key … shortened" and line 137 says "token taken out"; use one term. _Sources:_ CD-R2-6, CO-R2-4, SY-R2-9-M6.

### B6. Naming retries forever on the same input

**Lines 84, 87.** Naming reads the _first_ three user messages and retries on every null. After the third message the input never changes, so a chat that opens "hi / ok / thanks", or with a pasted (shortened) key, pays a fast-tier call every turn and never gets a name. **Fix (ZO8-8):** the _last_ three user messages. Add a test. _Sources:_ ZO-R2-2, DE-R2-3, ZO8-8.

### B7. When a report chat is made, and where the notification leads

**Lines 23, 62, 109, 158.**

- Line 23 says "has something to report", but line 62 makes a chat on any run with a search, even with nothing new. One saved search means a chat at the top of the list every day.
- The push notification still clicks to `/` (`notify.ts:9,28`), which is now a blank chat.

**Fix (ZO8-4):** make a report chat only when `daily.ts` already notifies (fresh postings or an early stop), and optionally pass that chat's path as the notification's link. Add report chats to "Chats pile up". _Sources:_ DE-R2-5, ZO-R2-5, IC-R2-4, CO-R2-7, ZO8-4.

### B8. The welcome ignores a turned-down background step

**Line 52.** `greeting()` returns the resume request whenever there is a provider and no facts. `openSetup()` closes `background` when it is in `setupSkipped` (`setup.ts:83-100`). A user who said "later" is asked in every new chat. **Fix:** return the welcome only while `openSetup()` includes `background`, and add a fourth test case. _Source:_ IC-R2-6. Verified.

### B9. Drop commit 2, the atomic `stepRaised` append

**Lines 54, 122.** A lost write only raises a step once more, the outcome line 54 already accepts. As specified it also contradicts itself: one statement plus a schema check on the result needs a transaction. **Fix:** delete commit 2 and add one Edge-cases line. _Sources:_ ZO-R2-1, ZO8-3, IR-R2-M8, CD-R2 nit.

### B10. The GitHub renewal race: one Risks line and a follow-up

`githubAccess()` renews with a one-time refresh token and calls `forgetGithub()` on failure (`github/app.ts:143-161`). Two GitHub imports in two chats inside the 5-minute window can wipe the connection. The app and worker can already race today; concurrent chats make it routine. Recovery is "Connect GitHub again". **Fix:** a Risks line, and a fourth entry in `followups/82.md`. _Sources:_ DE-R2-4, ZO8-6. Verified.

### B11. Tests weaker than their Done-when criteria, and one test that cannot be built

- Commit 1's "time zone a day ahead of UTC" cannot pass at the fixture's 08:30 UTC. Name the zone and the `now`, and say the title is formatted from `now` (e.g. `en-GB`, `{day:"numeric", month:"short", timeZone}`).
- Done when 6's Edit and Try again isolation and "come back and see its steps" are untested.
- Done when 4 says restart, but the test reloads.
- Done when 5's "written documents stay" is unchecked.
- Line 159 claims the mid-turn remount is covered, but against a dead provider the task may fail first.
- Done when 3 promises "the next turn names the chat"; the design only tries.

_Sources:_ CD-R2-2, SY-R2-9-M1..M5, SY-R2-7, IR-R2 nit N1.

### B12. Interface details left to the implementer

- **The chat header:** what it shows while unnamed and on `/`, and how the name field sits in the `<h1>`.
- **The Chats row:** there is no relative-time helper anywhere; the accessible name, `aria-current` and the empty state are undecided.
- **Seeds:** the seeded chat's and report chat's titles.
- **Chips:** a greeting hides starter chips today (`conversation.tsx:543`), so "greeting and Next steps chips" is ambiguous.
- **E2E collisions:** the light and dark projects run in parallel on one database, so renaming or deleting the seeded chat breaks the other. Each test should make its own chat.
- **DESIGN.md:26** is misquoted: it also says "and a phone layout".
- The New chat button and "a button outside a chat makes a new chat" have no Done-when item.

_Sources:_ IR-R2-M9, M11, N2, N5, ST-R2-6, ST-R2-7, CD-R2 nit.

---

## 🟢 Nits

- **C1. Structure.** Not doing and Risks sit below the plan; there are no feature-level alternatives (one conversation plus "start fresh"; a free first-message label instead of a model name); Risks omit forward-only migration, the 900 characters sent for naming (and that naming reads only the shortened key), and the single-user assumption on raw ids. _Sources:_ ST-R2-1, 2, 3, DE-R2-N1.
- **C2. Existing-system context a newcomer needs.** What `threads_one_general` is; `runningTask`'s "held by this process" rule; setup steps and "raised"; `dropLastReply` and `daily_search` cards; where reports go today. One gloss each. _Sources:_ CO-R2-1..6, SY-R2-8.
- **C3. References.** `followups/82.md` says "not filed" while the doc cites #89–#91; follow-ups cited by title at 147–149; #83 unlinked at line 24; no anchor for "See Model calls". _Sources:_ ST-R2-4, 5, SY-R2-9 nit.
- **C4. Code accuracy.** "About 12" callers (9 in `actions.ts`); `revalidatePath("/")` at `actions.ts:132,343,386` now revalidates the wrong page; `connectGithubInChat` has no provider check, so line 136's "no task starts" is wrong for it; no `app/not-found.tsx`; `renameThread`/`deleteThread` belong to no commit. _Sources:_ CD-R2 nits, IR-R2 nits, SY-R2-9-M5.
- **C5. Minor design.** The name can arrive after the last refresh (emit `saved`, or say it shows at the next render); `runningTask` and `runningThreads` should share one query; the header's New chat button repeats the rail icon; the side sheet makes only the Chats list reachable when narrow; on a local model, naming competes with the reply. _Sources:_ IC-R2-8, ZO-R2-3, 4, 6, 7.
- **C6. Wording.** "Conversation" still used for chats (line 24 especially); line 7 states slowness, then retracts it, with no #90; "already", "anyway", "can then not"; "so nothing is lost" overclaims; line 7's "find by name" vs no search. _Sources:_ SY-R2-1..9, ST-R2-8, 9.

---

## Round-1 Blockers and Majors: status

| Round 1                                              | Status                         | Notes                                                                                                                                                           |
| ---------------------------------------------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1 First message has no chat; onboarding has no home | **Resolved, with new defects** | `greeting()`, `newThread`, `Sent.chat`, `router.replace` and `notFound()` close it. The fix brought A2 (ordering), B5 (`hideKeys`) and B8 (skipped background). |
| A2 Daily task linked to report chat                  | **Resolved**                   | Unlinked, with reasons (line 63). `runningThreads` reintroduces the same hazard by another route (B1).                                                          |
| A3 Report date as subject                            | **Resolved**                   | Null subject, date in title.                                                                                                                                    |
| B1 Scope too big                                     | **Resolved**                   | #89, #90, #91 split out.                                                                                                                                        |
| B2 `summarize_thread`                                | **Resolved**                   | Moved to #90.                                                                                                                                                   |
| B3 Paging and Measure first                          | **Resolved**                   | Moved to #90; Risks states the inference.                                                                                                                       |
| B4 Partial unique index                              | **Resolved**                   | Moved to #89.                                                                                                                                                   |
| B5 Naming trigger, lock, failure, existing data      | **Partly resolved**            | Runs beside the task, conditional write, skill-only turns, 'Chat' cleared. Open: retries on the same input (B6), name arriving after refresh (C5).              |
| B6 Delete while a reply runs                         | **Partly resolved**            | `stopTask` first, but the stopped turn's cost is lost (A1).                                                                                                     |
| B7 Which actions change, how the id travels          | **Partly resolved**            | Actions listed and `Sent.chat` added. Open: card id and page-button chat creation (B4).                                                                         |
| B8 Call sites, file list, commit order, test plan    | **Partly resolved**            | Seven commits, named tests, `seed.sql` fix. Open: commits 1 and 3 break tests, files missing, history hidden (B2), no action harness (B3).                      |
| B9 Chat list dots and growth                         | **Partly resolved**            | Refresh-time read is stated. Open: `runningThreads` scope (B1), report-chat clutter (B7).                                                                       |
| B10 Interface spec gaps                              | **Partly resolved**            | Sheet, `alert-dialog`, `Page.title`, mockup and DESIGN updates planned; cost meter moved to #91. Open: header and row details, e2e collisions (B12).            |
| B11 Alternatives and Risks sections                  | **Mostly resolved**            | Inline rejected alternatives and a Risks section. Nit: placement and feature-level alternatives (C1).                                                           |
| B12 Chat / conversation / thread terms               | **Resolved**                   | Terms section. Nit: "conversation" still used in places (C6).                                                                                                   |

## Traceability (new items)

| Item | Raw findings                                                 |
| ---- | ------------------------------------------------------------ |
| A1   | IC-R2-1, DE-R2-1, IR-R2-B2, ZO8-1                            |
| A2   | IC-R2-3, IR-R2-B1, ZO8-5, IC-R2-7, DE-R2-N3                  |
| B1   | IC-R2-2, DE-R2-2, CD-R2-7, IR-R2-M7, ZO-R2-6, ST-R2-3, ZO8-2 |
| B2   | IR-R2-M1, M2, M10, CD-R2-1, 3, 4, 8, 9, IC-R2-5, ZO8-7       |
| B3   | IR-R2-M3, M4, IC-R2-9                                        |
| B4   | CD-R2-5, IR-R2-M5, M6, IC-R2-10, DE-R2-N2                    |
| B5   | CD-R2-6, CO-R2-4, SY-R2-9-M6                                 |
| B6   | ZO-R2-2, DE-R2-3, ZO8-8                                      |
| B7   | DE-R2-5, ZO-R2-5, IC-R2-4, CO-R2-7, ZO8-4                    |
| B8   | IC-R2-6                                                      |
| B9   | ZO-R2-1, ZO8-3, IR-R2-M8                                     |
| B10  | DE-R2-4, ZO8-6                                               |
| B11  | CD-R2-2, SY-R2-9-M1..M5, SY-R2-7                             |
| B12  | IR-R2-M9, M11, ST-R2-6, ST-R2-7                              |
