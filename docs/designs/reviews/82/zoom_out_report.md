# Stage 5: Initial Zoom Out — #82 Hold several conversations

Target: `docs/designs/82-hold-several-conversations-each-named-from-what-it.md`, full file (lines 1–72).
Context given to reviewers: AGENTS.md, ARCHITECTURE.md, DESIGN.md. Both reviewers also read code under `lib/` and `app/` to check claims.

| Reviewer               | Status    | Blockers | Majors | Nits |
| ---------------------- | --------- | -------- | ------ | ---- |
| egm-zoom-out           | completed | 0        | 6      | 6    |
| egm-inventive-catalyst | completed | 2        | 6      | 2    |

## egm-zoom-out (verdict: needs revision)

**ZO-5-1 🟡 `summarize_thread` is speculative scope (lines 27, 42).** The Why (line 7) names three problems: one pile, no fresh start, slow to open. Forgetting early turns is not one of them. `lib/threads/reply.ts:13` already sends a 20-message window. The summary adds a model call, two columns and a trigger rule without a stated need (AGENTS.md "Earn every addition"). Edit and Try again (`rewindTo`, `dropLastReply`) can delete messages the summary covers, leaving `summarized_through` pointing at a deleted row. Fix: drop it from #82.

**ZO-5-2 🟡 Solutions fixed before the measurement (lines 19, 47, 50–56, 64).** Paging by time, a 30-turn first load and lazy tool I/O are chosen before measuring. Tool output is already cut to 2,000 characters when stored (`reply.ts:79`), so lazy tool I/O may save little but costs a fetch path, a loading state and e2e. Budgets are "set from that baseline" with no target, so the pass rule cannot fail. Fix: state budgets as targets; commit only to paging; keep lazy tool I/O as a fallback.

**ZO-5-3 🟡 Too much in one issue (lines 9–19, 21–48).** Bundles multiple chats, report chats, concurrent replies, long-chat performance and summarization, plus an unrelated cost-meter fix (line 48) and a new below-1280px layout (line 13). Fix: keep #82 to chats + report chats + per-chat concurrency; split performance out; drop summarization; land the cost-meter fix alone.

**ZO-5-4 🟡 Report chat's subject does not fit the schema (line 25).** `threads.subject_id` is `uuid` (`lib/db/migrations/0001-initial.ts:124`) with `unique (kind, subject_id)`; a date cannot go there. The doc does not say how two runs on one day find the same chat. Fix: say how a report chat is found for a date (e.g. task id, or a date column).

**ZO-5-5 🟡 Onboarding conflicts with "nothing saved until the first message" (lines 11, 36).** `app/page.tsx:19-21` writes `openingOnce` / `welcomeConnected` on page load. The doc does not say which chat is "the first chat" before any exists, whether visiting `/` unconnected creates a chat, or what a new chat shows while no model is connected. ARCHITECTURE.md Onboarding is binding and line 65 commits to changing it, so the new rule must be stated.

**ZO-5-6 🟡 Paging by time alone loses or repeats messages (line 47); `messagesPage` duplicates `messagesIn` (line 34).** `messagesIn` (`lib/threads/index.ts:81`) and `dropLastReply` already break ties on `created_at, ctid`. A second read function breaks ARCHITECTURE Rule 2. Fix: extend `messagesIn` with a cursor that includes a tie-breaker such as `(created_at, id)`.

**ZO-5-7 🟢 Deleting a chat with a reply running (line 15).** `tasks.thread_id` cascades (`0007-task-thread.ts`); the in-process task keeps calling `addMessage` against a gone thread. State "Delete stops the running reply first" or disable Delete while running.

**ZO-5-8 🟢 Partial unique index vs restart cleanup (line 29).** Orphaned `running` rows are closed lazily in `runningTask()` (`lib/worker/tasks.ts:72-85`); a `startTask` before that cleanup hits a unique violation. Say cleanup runs before insert and what the losing request sees.

**ZO-5-9 🟢 Low-level details at the wrong altitude.** Line 33 zod uuid (already a project rule), line 34 function list, line 37 statement shape, line 41 "about 50 output tokens", line 47 "30 or so turns", line 48 `min-h-0`.

**ZO-5-10 🟢 Fast-tier fallback described as new (line 41).** Already exists (`lib/ai/gateway.ts:63-71`, `lib/ai/connect.ts:98-99`).

**ZO-5-11 🟢 `threads (updated_at desc)` index unjustified (line 28).** Hundreds of rows sort without an index; justify from measurement or drop.

**ZO-5-12 🟢 Today panel / DESIGN.md inconsistency (lines 12, 48, 13, 65).** Line 12's fixed header omits Needs you, line 48 includes it, and Needs you has no cap, so it can squeeze both scroll areas. DESIGN.md Shell says narrower layouts are not built; line 13 makes that partly false, but line 65 does not list the Shell section for update.

Reused correctly: `kind = 'report'`, `tasks.thread_id`, per-thread `runningTask`. Not reused: `messagesIn` (ZO-5-6), tier fallback (ZO-5-10).

## egm-inventive-catalyst

**IC-5-1 🔴 First visit has no chat to open in (lines 11, 36, 60).** Line 11/60: nothing saved before the first message. Line 36: opening and welcome go to "the first chat". Today `app/page.tsx` writes both on load. Either loading stores a chat (breaking 11 and 60) or the opening has nowhere to go (breaking ARCHITECTURE Onboarding). "First chat" is also undefined once it is deleted. _Transform (inversion):_ render the opening/welcome as what an empty chat shows, derived from settings; on first send, store the shown greeting as the agent's first message in the same write that creates the chat. Liabilities: shown and stored text must match; `connectFromMessage` must create the chat before writing.

**IC-5-2 🔴 Linking the morning task to a chat lets the app mark the live worker run failed (line 35, with 29, 16).** `runningTask()` (`lib/worker/tasks.ts:72-85`) marks any `running` task for the thread that is not in this process's in-memory `live` map as failed ("Provenfit restarted before this finished"). The daily run lives in the worker process, so it is never in the app's map. Today harmless because the daily task has no `thread_id`; line 35 gives it one, so opening or sending in the report chat mid-run marks the run failed, and the worker's later `done` overwrites it. _Transform:_ a heartbeat/lease on the task row, or link the daily task to the chat only when the report is written and never show it as a running reply.

**IC-5-3 🟡 Partial unique index blocked by restart leftovers (line 29).** Same mechanism as ZO-5-8: the check moves into the database but stale-row cleanup stays in the reader. _Transform:_ sweep unowned `running` rows at boot, or a lease-aware insert.

**IC-5-4 🟡 Deleting a report chat cascades away the daily task, so the daily run fires again (lines 15, 35).** `tasks.thread_id` is `on delete cascade`; `isDue` (`lib/worker/daily.ts:42-45`) decides from the latest `daily_search` task. Delete the report chat → no run today → search, rank, second report and second push. _Transform:_ `tasks.thread_id on delete set null`; `deleteThread` cancels the chat's running task first.

**IC-5-5 🟡 Report subject does not fit the schema; nothing enforces one report chat per run (line 25).** Same as ZO-5-4. _Transform:_ `subject_id` = daily task id; existing `unique (kind, subject_id)` gives one chat per run; date shown from the task's `created_at` in the user's time zone.

**IC-5-6 🟡 Naming inside the reply's task holds the chat locked after the answer (line 41, with 18, 29).** For up to 20s after the answer appears the task is still `running`: Stop stays, the list dot stays on, and the unique index refuses the next message. _Transform:_ start `name_thread` alongside the reply from the first user message, or end the turn first then name with cost still recorded against the task id.

**IC-5-7 🟡 `summarize_thread` is unrequested and conflicts with Edit / Try again (lines 27, 42).** Same as ZO-5-1, plus: it counts "turns" against a window that is 20 _messages_; `rewindTo` before `summarized_through` leaves removed words in the summary. _Transform:_ drop it and let #85 own it; if kept, invalidate in `rewindTo`/`dropLastReply` and use one unit.

**IC-5-8 🟡 One onboarding step can be raised in two chats at once (line 37, with 18).** `setupNote()` (`lib/threads/setup.ts:122-139`) reads `setupRaised` at reply start and records after the reply. Two concurrent chats both raise the same step, breaking "Each open step is brought up in one reply". Atomic append prevents a lost write, not a duplicate ask. _Transform:_ claim the step atomically at reply start, release on failure/stop.

**IC-5-9 🟡 Paging by time skips or repeats; "30 turns" undefined (lines 19, 47).** Same tie problem as ZO-5-6; `ctid` cannot be a cursor across requests. A page boundary can split a reply's tool-call group. `turnsSpent(thread)` and `lastFailure` in `app/page.tsx` still read the whole thread, so the 2,000-message budget may fail on other reads. _Transform:_ page on `(created_at, id)` or a sequence; page boundaries at user messages; limit `turnsSpent`.

**IC-5-10 🟢 Interim job buttons create one-turn chats (line 17).** Until #83 every job-page button makes a new chat. Reuse the newest chat about that job, or state the interim cost.

**IC-5-11 🟢 Fast-tier fallback restates existing behaviour (line 41).** Same as ZO-5-10.
