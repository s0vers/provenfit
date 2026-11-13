# Round 2 · Stage 6: Comprehension Test — #82

Target: revised doc. FeatureRange 1–114, DetailedRange 115–168. Reviewer: egm-comprehension (completed), which read the document alone.

### What this proposes

The app now has one conversation. The plan replaces it with many chats, stored as `threads` rows of kind `general` or `report`, and needs no new tables. `/` becomes an unsaved new chat that shows a computed greeting. When the first message is sent, the chat is stored together with that greeting, and the address changes to `/chat/<id>` while the reply is still streaming. Once the chat has started, a cheap model call outside the turn's task names it in three to six words. The name is written only while the title is still empty, so a name the user chose always wins. Users can rename and delete chats from the chat header. Chats are listed in a new scrolling area of the Today panel, or in a side sheet below 1280px. Each morning report with at least one search becomes its own date-titled report chat. Replies can run in several chats at once, but each chat still runs one reply at a time. The work ships as seven commits in order.

### How the existing system works, per this document

There is one `general` thread, titled 'Chat' and enforced as a singleton by `threads_one_general`. The app reaches it through `generalThread()` and shows it at `/`. The greeting messages are written into it when a page loads (`openingOnce`) or when a model is saved (`welcomeConnected`). Morning reports from the daily worker are also written into it. A reply runs as a task. `runningTask` finds a chat's running task and closes running tasks that the calling process does not hold as failed. Before a model is connected, `connectFromMessage` stores the user's message with a key shortened. Every turn sends the model the last 20 messages. Raised setup steps are kept in an array setting, which is updated by read-modify-write.

### Findings

**CO-R2-1 🟡 `threads_one_general` vs `unique (kind, subject_id)` (lines 33, 36, 123).** Line 33 says the unique rule "does not stop two chats"; line 36 drops `threads_one_general` without saying what it is, so the two lines read as contradictory. Say it is the partial unique index on `kind` where `kind = 'general'` that enforces the single conversation today.

**CO-R2-2 🟡 `runningTask`'s rule is never stated (lines 58, 63, 95, 138).** Four parts of the design depend on it. Define "held by this process" and name the app and worker processes.

**CO-R2-3 🟡 Setup steps and "raised" undefined (line 54, commit 2).** It gets a whole commit. Is it what drives the Next steps chips?

**CO-R2-4 🟡 `connectFromMessage`, "the key is shortened" (lines 53, 70, 124, 137).** "The key", "shortened" and "the token taken out" name one behaviour three ways. Say what it does.

**CO-R2-5 🟡 `dropLastReply` and `daily_search` cards (line 142).** Neither is defined, so the edge case cannot be checked.

**CO-R2-6 🟢** Where morning reports go today (36, 121, 142): line 121 quotes "writes a morning report thread", which reads as though they already have their own thread.

**CO-R2-7 🟢** "Has something to report" (23) vs "at least one search" (62). Does a run with zero matches make a chat?

**CO-R2-8 🟢** Undefined UI terms: rail, Next steps chips, Needs you, evergreen/amber, the "Resume" button (125).

**CO-R2-9 🟢** Model tiers (83).

**CO-R2-10 🟢** Skill and `reply()` (22, 88).

**CO-R2-11 🟢** `Sent`, "the helper", `Page`, the "22-callable cap", `lastFailure` are not introduced.

**CO-R2-12 🟢** Line 95 says the address changes on `{ chat, taskId }`; line 136 answers `{ chat }`. Say the address changes whenever `chat` is present.

### Overall (reviewer)

Every section could be paraphrased, so no Blocker. Feature and design connect, and rejected alternatives come with reasons. The main gaps are existing-system behaviours the design depends on but never states (CO-R2-1 to -5). Round 1 had eight comprehension Majors; this round has five, all about context rather than mechanism.
