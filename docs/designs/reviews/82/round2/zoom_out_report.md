# Round 2 · Stage 5: Initial Zoom Out — #82

Target: revised doc, full file (lines 1–168). Context: AGENTS.md, ARCHITECTURE.md, DESIGN.md, `followups/82.md`, #83, #85, #87, plus code. Reviewers were told which decisions the user settled (#89/#90/#91 split-outs, greeting as empty state, unlinked daily task, null subject with the date in the title, old conversation in the list) and to raise one only if it breaks something concrete. Neither did.

| Reviewer               | Status    | 🔴  | 🟡  | 🟢  |
| ---------------------- | --------- | --- | --- | --- |
| egm-zoom-out           | completed | 0   | 2   | 5   |
| egm-inventive-catalyst | completed | 1   | 5   | 4   |

Orchestrator checks in code: `record()` inserts `task_id` (`lib/ai/generate.ts:122-132`), a foreign key to `tasks` (`0002:12`), and `stopTask` only aborts (`tasks.ts:224-227`) — supports IC-R2-1. The daily row is inserted `running` with no `thread_id` (`daily.ts:47-48`) — supports IC-R2-2. `notify` always clicks to `http://localhost:7586` (`notify.ts:9,28`) — supports IC-R2-4. `openSetup` excludes skipped steps (`setup.ts:83-100`) — supports IC-R2-6.

## egm-zoom-out (no blockers)

**ZO-R2-1 🟡 Commit 2 (atomic `stepRaised` append) costs more than the race it prevents (lines 54, 122).** A lost write means a step is raised once more, which line 54 already accepts as an outcome. The race needs two replies finishing within milliseconds in different chats during onboarding. This breaks "Earn every addition". Fix: drop commit 2, and add one Edge-cases line.

**ZO-R2-2 🟡 Naming re-sends the same input every turn while it returns null (lines 76, 84, 87).** It always gets the _first three_ user messages, so after the third message the input never changes. A chat opening with "hi", "ok", "thanks" pays for the same null forever (ARCHITECTURE "Spending once"). Fix: use the latest user messages, or stop after three. Add a test to commit 4.

**ZO-R2-3 🟢 The side sheet is a partial narrow layout (lines 20, 97, 129).** Only the Chats list gets a narrow path. Consider a `/chats` page reached from a header button at every width. If the sheet stays, DESIGN.md should say only the Chats list is reachable when narrow, not that narrow layouts are built.

**ZO-R2-4 🟢 The header's New chat button repeats the rail's Chat icon (line 18).** Give it a reason or drop it.

**ZO-R2-5 🟢 "Chats pile up" understates it (lines 23, 158).** A report chat is made every day with searches, even with zero new postings, and goes to the top. Row delete is out of scope. Within weeks the list is mostly morning reports. State the risk.

**ZO-R2-6 🟢 `runningThreads()` copies `runningTask`'s rule (line 58).** Build `runningTask` on the same set query so the rule lives once (Rule 2).

**ZO-R2-7 🟢 Code-level detail.** The 1 ms spacing (line 43) belongs in a code comment; state the ordering rule instead. On a local model, naming beside the reply competes with the reply on one server (83–85): accept that, or name after the task there. The `replaceState` paragraph (line 95) is decision history.

Checked and sound: one action helper, naming outside the task, no new tables, reuse of `runningTask`/`lastFailure`/`alert-dialog`, the unlinked daily task, a single commit removing `generalThread`, and the #89–#91 split.

## egm-inventive-catalyst

**IC-R2-1 🔴 Deleting a chat loses the cost of the turn it stops (lines 75, 107, 128).** `stopTask` only aborts. `deleteChat` then deletes the thread, and `tasks.thread_id on delete cascade` deletes the task row. `converse` records a multi-round turn once, at its end or in its `catch` after the abort, with `call.taskId` pointing at the deleted row, so the insert fails the foreign key and the spend is never written. The same applies to calls made after the delete by skills that stop only "at the next" call. `on delete set null` protects only rows already written. Commit 6's test checks only calls recorded before the delete, so it passes while the bug ships. _Transform:_ `deleteChat` runs `update tasks set thread_id = null where thread_id = $1`, then stops the task, then deletes the thread. Test a call recorded after the delete. _Liabilities:_ orphan task rows with a null thread (see IC-R2-2), which end `failed`, not `cancelled`.

**IC-R2-2 🟡 `runningThreads` as written would fail the worker's live morning run (lines 58, 63).** "Every running row" includes the `daily_search` row (running, null `thread_id`, held by the worker process). It would be marked "Provenfit restarted before this finished." on every list render during the run, contradicting line 63's own reasoning. _Transform:_ scope to `thread_id is not null`, and test that a null-thread running row survives.

**IC-R2-3 🟡 `newThread`'s +1 ms per message can put the agent's answer before the user's message (lines 43, 70, 136–137).** The user's row sits at `now() + 1ms`, in the future. `connectFromMessage` (no network) and the refused-token `say()` add an agent row with `addMessage`'s plain `now()` within that millisecond. The answer then sorts above the question, and `dropLastReply` / `lastFailure` (`created_at > asked`) stop seeing it. _Transform:_ offset backwards. The last message gets `now()` and earlier ones 1 ms less each. Test with `addMessage` straight after `newThread`.

**IC-R2-4 🟡 The morning notification opens a blank chat (lines 23, 62, 160).** `notify` clicks to `/`, which is now an empty new chat, while the report sits in a list hidden below 1280px. _Transform:_ pass the report chat's path to `notify` (optional field, or a non-tool helper, given the 22-callable cap). Assert the Click header in commit 1.

**IC-R2-5 🟡 Intermediate commits hide history (lines 119–129).** Line 119 says each commit passes and ships. But from commit 1 to commit 4, report chats exist that no screen lists or opens, and from commit 3 the old conversation is reachable only by uuid until commit 5. Commit 3 also lists `daily.ts` as a `generalThread` caller to move, which commit 1 already moved. _Transform:_ land `listThreads` and a minimal list in or before commit 3, and move the report commit after it, or state that commits 1–5 ship together.

**IC-R2-6 🟡 The connected welcome ignores a turned-down background step (line 52).** `greeting()` returns the resume request whenever there is a provider and no facts. `openSetup()` treats `background` as closed when skipped. A user who said "later" is asked for a resume in every new chat. _Transform:_ return the welcome only while `openSetup()` includes `background`. Add a fourth `greeting()` test case.

**IC-R2-7 🟢 Which greeting is stored (lines 70, 103).** Say the action recomputes `greeting()` on the server, not taken from the client. Reword Done when 1 to "the greeting for the current state".

**IC-R2-8 🟢 The name can arrive after the last refresh (lines 21, 85, 96).** If naming lands after the task's `end`, the header and list keep the first-message label until navigation. Emit the task's `saved` event when the naming write lands while the task is live; otherwise say plainly that the name shows at the next render.

**IC-R2-9 🟢 The deleted-chat test lands one commit before its check (lines 76, 124, 126).** The helper arrives in commit 4; the test is in commit 3.

**IC-R2-10 🟢 Where the GitHub card gets its chat id (line 69).** `importMyGithub`'s only caller is `ConnectGithubCard` via `SendContext`. Say that `SendContext` carries `chat`.

Checked and sound: naming beside the task, `router.replace`, no list index, accepting a duplicate step raise.
