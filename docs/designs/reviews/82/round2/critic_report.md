# Round 2 · Stage 7: Critic Review — #82

Target: FeatureRange 1–114. One round (review only). Standard for design and structural: `feature-spec-standard.md`, judged on substance rather than template headings, since the project's design docs use their own house layout.

| Reviewer       | Status    | 🔴  | 🟡  | 🟢  |
| -------------- | --------- | --- | --- | --- |
| egm-design     | completed | 0   | 5   | 3   |
| egm-structural | completed | 0   | 3   | 6   |
| egm-style      | completed | 0   | 0   | 9   |

Orchestrator checks in code: `githubAccess()` (`lib/github/app.ts:143-161`) renews with a one-time refresh token and calls `forgetGithub()` when renewal fails, which supports DE-R2-4. DE-R2-1 and DE-R2-2 restate the Stage 5 findings IC-R2-1 and IC-R2-2, reached independently, and were already checked.

## egm-design

**DE-R2-1 🟡 Deleting a chat can lose the running reply's spend (lines 75, 107; commit 6).** Same mechanism as IC-R2-1: cascade deletes the task row, `converse` records at the end or in its `catch` with that `task_id`, and the foreign key fails. Commit 6's test is timing-dependent. _Fix:_ wait for the task's end event before deleting, set `tasks.thread_id` to `on delete set null`, or record with a null `task_id` when the row is gone. Test by deleting while a mocked `converse` is pending.

**DE-R2-2 🟡 `runningThreads` closes the worker's live daily run (line 58 vs 63).** Same as IC-R2-2. Scope it to `thread_id is not null`, and to general/report threads if that is the intent; extend commit 5's test.

**DE-R2-3 🟡 Naming can retry forever on the same input (lines 84, 87).** Same as ZO-R2-2. The onboarding chat that starts with a pasted, shortened key is a likely real case. Use the latest three, cap the null answers, or name once.

**DE-R2-4 🟡 Concurrent replies bring in a GitHub renewal race (lines 25, 54, Risks).** The refresh token works once. Two chats running `import_github`/`read_github` inside the 5-minute renewal window both send it, the second renewal fails, and `forgetGithub()` wipes the connection. The doc lists only the `stepRaised` race. _Fix:_ list the shared state concurrent turns touch, and serialise the renewal (an advisory lock, or compare-and-swap on `githubRefreshToken`) or send it to a follow-up; add it under Risks. (Orchestrator note: the app and worker processes can already race today, so this risk exists now, but concurrent chats make it routine.)

**DE-R2-5 🟡 When a report chat is made contradicts itself, and the clutter is unstated (lines 23, 37, 62, 158).** Line 23: "that has something to report". Line 62: any successful run with at least one search, even with zero new and zero reviewed postings. One saved search means 365 report chats a year at the top of the list. _Fix:_ align line 23, or make no chat when nothing is new or reviewed; add report chats to "Chats pile up".

**DE-R2-N1 🟢** No stated reason why a model-made name beats the free first-message label (line 45). Add one line.
**DE-R2-N2 🟢** `doWithJobFromPage` / `askInChat` today call `doWithJob` (which won't accept null). Say they call `newThread` with the user's message, then start the skill, and whether the greeting is included.
**DE-R2-N3 🟢** The stored greeting can differ from the one shown (lines 70, 103). Same as IC-R2-7.

Outside range, noted: commit 1 hides morning reports until commits 3 and 5 (same as IC-R2-5); line 13 limits chats to general/report, while #83 expects job chats in "#82's list", so `listThreads`/`findThread` widen there. Say so in #83.

## egm-structural (verdict: no blocker, revise)

Links resolve (`followups/82.md`, ARCHITECTURE.md, DESIGN.md, #83, #85, #87). The quoted ARCHITECTURE text exists at line 48, the named sections exist, `threads_one_general` exists (`0004`), and `0010` follows `0009-site-boards`.

**ST-R2-1 🟡 Not doing and Risks sit below the Implementation plan (lines 144–160),** so the declared feature range has neither. Move them above line 115.

**ST-R2-2 🟡 Alternatives weighed only for mechanics (lines 33, 63, 85, 95).** None at feature level: keep one conversation plus "start fresh" and paging; name without a model (the label on line 45, or a timestamp); user-only naming. Line 7 admits the speed benefit is inferred.

**ST-R2-3 🟡 Risks miss migration, security and read-path side effects (154–160).**

- _Rollback:_ once a second general chat exists, 0004's index cannot be recreated, so 0010 cannot be undone. Say so.
- _Exposure:_ naming sends up to 900 characters of user text in an extra provider call. That is within the outbound rule, but say it, and say that naming reads only the shortened copy of a pasted key.
- _Assumption:_ `renameChat`/`deleteChat` take a raw id under a single-user, local assumption; state it.
- _Side effect:_ `runningThreads()` writes during a list render.

**ST-R2-4 🟢** `followups/82.md` says "Drafts only, not filed", while lines 164–168 cite filed #89–#91 and line 3 says "drafted". Lines 147–148 name follow-ups without numbers.
**ST-R2-5 🟢** #83 is plain text on line 24 but a link on line 152; the series is unlinked; "See Model calls" (47) has no anchor.
**ST-R2-6 🟢** Line 129 misquotes DESIGN.md:26 ("Narrower layouts and a phone layout are not built yet").
**ST-R2-7 🟢** Done when has no item for the New chat button (18) or for "a button outside a chat starts a new chat" (24).
**ST-R2-8 🟢** `## Terms` here vs `## Words` in #83.
**ST-R2-9 🟢** Line 7 promises "find an old one by its name" while search is excluded (146). State that the scope is scanning the list.

## egm-style (no blockers or majors)

**SY-R2-1 🟢 Line 7:** states slowness as fact, then retracts the speed benefit. Narrow the claim where it is made, and name #90.
**SY-R2-2 🟢 Line 3:** "one after another in that order" says the same thing twice.
**SY-R2-3 🟢 Lines 7, 24, 36, 52:** "conversation" still used for chats despite the Terms section. Line 24's "outside a conversation" can be read as the component; use "outside a chat".
**SY-R2-4 🟢 Line 24:** "starts a new chat for what it asks": say what the chat holds.
**SY-R2-5 🟢 Line 54:** "can then not lose" → "then cannot lose"; "which is accepted" gives no reason.
**SY-R2-6 🟢 Line 83:** "already" is filler.
**SY-R2-7 🟢 Lines 84, 87, 105:** Done when 3 promises "the next turn names the chat", while the design only says it tries again. "Say nothing yet" is not testable.
**SY-R2-8 🟢 Lines 58, 90:** state `runningTask`'s rule in half a clause; "22-callable cap" is unclear.
**SY-R2-9 🟢 Line 95:** "so nothing is lost" overclaims (it is the stored message that survives); "anyway" is filler; split the long sentence.
