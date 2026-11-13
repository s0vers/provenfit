# Round 2 · Stage 8: Intermediate Zoom Out — #82

Target: full file, lines 1–168. Reviewer: egm-zoom-out (completed). It read this round's Stage 5–7 reports, `followups/82.md`, and code (`tasks.ts`, `daily.ts`, `setup.ts`, `reply.ts`, `github/app.ts`, `github/read.ts`, `notify.ts`, migrations 0001/0002/0007). It found that no settled decision breaks anything concrete.

**Verdict: no blocker, revise.** Four small changes remove most of this round's findings: a foreign-key change in 0010, a read-only spinner query, report chats gated on the notify condition, and dropping commit 2. Two more cut weight: storing one first message, and moving the GitHub race to a follow-up.

## Needed to build safely

**ZO8-1 🟡 Fix delete-cost with the foreign key in 0010, not a step order in `deleteChat` (lines 36, 75, 107, 128; IC-R2-1, DE-R2-1).** Add `tasks.thread_id … on delete set null` to migration 0010. It covers late `converse` records and calls a skill makes after the delete, and lets the stopped task close its own row through `finish`. Line 63's cascade argument no longer matters, since the daily task stays unlinked. Keep `stopTask`. Commit 6's test deletes while a mocked `converse` is pending, then checks the late call is recorded. Refusing Delete while running is worse: after Stop, a skill keeps the chat busy until its next model call.

**ZO8-2 🟡 `runningThreads()` should be a read-only filter, not a second closer (lines 58, 127; IC-R2-2, DE-R2-2, ZO-R2-6, ST-R2-3).** Query running tasks inner-joined to general/report threads, kept to the ids this process holds. It writes nothing, skips null-thread rows (the daily run and any orphans from ZO8-1), and leaves restart cleanup to `runningTask` when a chat is opened or used. Test: an unheld running row shows no spinner and is left as it is; a null-thread running row is left as it is.

## Complexity this issue does not need

**ZO8-3 🟡 Drop commit 2, the single-statement `stepRaised` (lines 54, 122).** A lost write makes `setupNote` raise the step again later, the very outcome line 54 already accepts. The new array-append API has one caller and a commit of its own. Replace it with one Edge-cases line.

**ZO8-4 🟡 Make a report chat only when the run notifies (lines 23, 62, 109, 121, 158; DE-R2-5, ZO-R2-5, IC-R2-4).** `daily.ts` already notifies only when there are fresh postings or the run stopped early. Using the same condition makes line 23 true, removes most of the clutter (otherwise one search means a chat every day), and gives every push a chat to point to. The notify link then becomes one optional field, or a follow-up. Done when 7 adds: searches but nothing fresh makes no chat.

**ZO8-5 🟡 Store one message when a chat is made; keep the greeting a view of `/` only (lines 43, 70, 103, 124; IC-R2-3, IC-R2-7, DE-R2-N3).** Storing the greeting caused the +1 ms ordering scheme, the answer that can sort above the question, and the shown-vs-stored mismatch. The model does not need it: `setupNote` already tells every turn which steps are open, and `connectFromMessage` answers whatever was typed. `newThread(kind, title, message)` takes one message; the line-43 paragraph and its `rewindTo` test go; Done when 1 drops "holding the greeting shown". If the user wants the greeting in history, IC-R2-3's backward offset is the smallest fix that keeps it. _Orchestrator note:_ the settled decision is that `/` shows the greeting as its empty state, which this keeps. Whether the greeting is also stored was a round-1 suggestion, not a stated decision. Flag it for the author.

**ZO8-6 🟢 The GitHub renewal race goes to a follow-up, plus one Risks line (DE-R2-4).** `githubAccess` has one caller (`readRepos`, once per import). The race needs two imports in two chats inside a 5-minute window, and recovery is "Connect GitHub again". Serialising the renewal is GitHub-module work. Add a fourth entry to `followups/82.md`.

**ZO8-7 🟢 Commit order moves `daily.ts` twice and hides report chats for four commits (lines 121, 123; IC-R2-5).** Order: addresses (3), list (5), naming (4), reports (1), rename/delete (6), sheet (7), with commit 2 gone. Each caller moves once, and everything a commit adds is reachable.

**ZO8-8 🟢 Naming retries: pass the last three user messages, not the first three (line 84).** One word, no counter or cap. Picks one of the options ZO-R2-2 and DE-R2-3 offered.

## Not needed here

- Rolling back 0010 (ST-R2-3): migrations only go forward; one clause at most.
- Fully defining every existing-system term (CO-R2-1..5): short glosses are enough.
