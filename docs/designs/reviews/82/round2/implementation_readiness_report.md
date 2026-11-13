# Round 2 · Stage 9: Implementation Readiness — #82

Target: DetailedRange 115–168 (`## Implementation plan` onward), checked against the design in 27–99 and the code. One round (review only).

| Reviewer                     | Status    | 🔴  | 🟡  | 🟢  |
| ---------------------------- | --------- | --- | --- | --- |
| egm-implementation-readiness | completed | 2   | 11  | 6   |
| egm-codebase-details         | completed | 0   | 9   | 5   |
| egm-style                    | completed | 0   | 6   | 9   |

Verdicts: not ready (IR, CD); no blockers (style).

Orchestrator checks in code:

- `test/worker.test.ts:126,144,163,180` read the report through `messagesIn(await generalThread())`, so commit 1 breaks them.
- `test/migrate.test.ts:34` expects `"9"`, so commit 3 breaks it.
- `test/threads.test.ts:204-205, 311, 588-595` call `openingOnce` / `welcomeConnected`, which commit 3 removes.
- No test imports `app/actions`, so there is no action-test harness yet.

Codebase-details confirmed (and the orchestrator did not re-check) every named function, schema object, the 0010 number, `spinner`/`alert-dialog` (with `sheet` absent), `Page.title: string`, the 1280px breakpoint, the 22-callable cap, `MockLanguageModelV4`, and the ARCHITECTURE/DESIGN sections cited.

## egm-implementation-readiness (not ready)

**IR-R2-B1 🔴 The +1 ms spacing in `newThread` puts the answer before the user's message (lines 43, 70, 123–124, 136–137).** `connectFromMessage`'s `askAgain` (the first thing a new user sees typing "hi" with no model) and the refused-token reply are written in a later statement with plain `now()`, often less than 1 ms later. They sort before the user's row at T+1 ms. The commit 3 ordering test only looks inside `newThread`. _Fix:_ anchor the last message at `now()` and step earlier ones back; test [opening, user, askAgain].

**IR-R2-B2 🔴 `deleteChat` loses the cost of the call it stops (line 75, commit 6, Done when 5).** `stopTask` only aborts; the delete cascades to `tasks`; `converse` writes its one `model_calls` row in its `catch` after the abort with the deleted `task_id`, so the foreign key fails and the whole turn's cost is lost. The commit 6 test passes falsely if it pre-inserts rows. _Fix:_ wait for the task's end, or record without a task id when the row is gone. Test against a slow mock and assert a row exists after the delete.

**IR-R2-M1 🟡 Commit 1 breaks existing tests.** `worker.test.ts:126,144,163` read the report from `generalThread()`. Move them in commit 1; drop `daily.ts` from commit 3's list.

**IR-R2-M2 🟡 Commit 3 leaves `pnpm test` red, and files are missing from its list.** `test/migrate.test.ts:34` expects 9; the plan does not list `0010-several-chats.ts`, its registration in `migrations/index.ts`, or a test for the migration (index dropped, `'Chat'` → `''`, messages kept).

**IR-R2-M3 🟡 No unit-test harness for server actions.** No test imports `@/app/actions`. Name the test file, the mocks for `next/cache` (`revalidatePath`) and `next/navigation` (`redirect` throws), and a way to await naming (for example, the helper returns its promise), or a stray `nameThread` write will run after the next test's `truncate`.

**IR-R2-M4 🟡 The action helper has no name, signature, home or commit (lines 76, 126).** Every action stores something between check and start (`say()`, token check, `rewindTo`, `dropLastReply`, document read, `newThread`), so it cannot be a plain check-then-start. Commit 3 needs "That chat was deleted." in every action, but the helper only arrives in commit 4.

**IR-R2-M5 🟡 Cards cannot reach the chat id.** `job-actions.tsx:58`, `connect-github.tsx:31`, and `SendContext`'s `Chat` (`send.ts:11-19`) carry no id. Decide between `chat` on the context and `run` passing it to `start`.

**IR-R2-M6 🟡 `doWithJobFromPage` / `askInChat` are left open (line 71).** Chat made before or after `matchDetail` and the provider check (a missing job could leave an empty chat)? Greeting included? The `newThread` message type is undefined: line 62 passes a `SkillResult`, line 70 strings, and `uploadDocument` needs a file part.

**IR-R2-M7 🟡 `runningThreads` would kill the morning run (line 58, commit 5).** Scope to `thread_id is not null` and test it.

**IR-R2-M8 🟡 Commit 2's append contradicts itself (lines 54, 122).** "One statement" plus "checks the result against the schema" needs a transaction, or validating the item first. Name, signature, accepted keys and duplicate-skip are unstated.

**IR-R2-M9 🟡 The commit 6 header and e2e are under-specified.** What the header shows while unnamed and on `/`; how the name field sits in `<h1>`; focus. `screens.spec.ts:5,16` asserts an `h1` "Chat" on `/`. The light and dark Playwright projects run in parallel against one database, so renaming or deleting the seeded chat breaks the other project; each test should make its own chat.

**IR-R2-M10 🟡 Reports and the old conversation cannot be reached between commits (1, 3, 5).** Reorder, or say this is accepted.

**IR-R2-M11 🟡 The Chats row is under-specified (line 19, commit 5).** There is no relative-time helper anywhere. The row's accessible name, `aria-current` for the open chat, the empty state, and the seeded chat's and report chat's titles and content are all undecided.

Nits (🟢): title formatter (`en-GB`, `{day:"numeric", month:"short", timeZone}`); whether `/chat/<seeded id>` joins the screens list, plus the stale `serial` comment and `toHaveURL(/\/$/)` at `screens.spec.ts:97`; rewriting the `openingOnce`/`welcomeConnected`/`connectFromMessage` tests; `renameThread`/`deleteThread` belong in commit 6; the greeting hides starter chips today (`conversation.tsx:543`), so "greeting and the Next steps chips" is ambiguous; no `app/not-found.tsx`, `nameThread`'s `unattended` flag, the DESIGN.md:26 misquote.

## egm-codebase-details (not ready)

**CD-R2-1 🟡 Worker tests break at commit 1** (`worker.test.ts:126,144,163,180`). Same as IR-R2-M1.

**CD-R2-2 🟡 Commit 1's time-zone test cannot pass as specified (line 121).** The fixture `morning` is 08:30 UTC (`worker.test.ts:82`); at that instant no zone is a day ahead (UTC+14 gives 22:30 the same day). Runs record at real time (`:80-81`), so say the title is formatted from the `now` argument, and name the `now` and the zone.

**CD-R2-3 🟡 threads.test.ts tests that commit 3 breaks are not listed.** `:201-241` (`openingOnce`), `:309-344` (`openingOnce`, plus line 343 asserting `connectFromMessage` stored the message, which line 53 removes), `:586-597` (`welcomeConnected`). Say for each whether it is deleted or rewritten.

**CD-R2-4 🟡 `test/migrate.test.ts:34` and `migrations/index.ts:13-23` are missing; the migration's path and export are not given.**

**CD-R2-5 🟡 No decided way for a card to get the chat id** (`job-actions.tsx:58`, `connect-github.tsx:31`, `send.ts:11-19`). Same as IR-R2-M5.

**CD-R2-6 🟡 Pre-connection, the first message must be cleaned with `hideKeys` (lines 53, 70).** Today `connectFromMessage` stores `hideKeys(text)` (`setup.ts:49`). If `sendMessage` passes the raw text to `newThread`, the API key is stored in `messages` and later sent to models, against ARCHITECTURE Onboarding. What stores a second pre-connection message in an existing chat, now that `connectFromMessage` no longer does?

**CD-R2-7 🟡 `runningThreads()` would fail the live daily run, and leave `error` set after success.** `runningTask` filters `thread_id = $1` (`tasks.ts:74`); "every running row" does not. The worker's later `state = 'done'` (`daily.ts:54-57`) never clears `error`, so a successful run keeps "Provenfit restarted before this finished."

**CD-R2-8 🟡 E2E specs that depend on `/` are not listed.** `screens.spec.ts:5` (`/` titled "Chat", accessibility check, `light-chat`/`dark-chat` shots); `:82-100` (`toHaveURL(/\/$/)` after Resume); `:183-198` (needs the seeded `propose_search` card at `/`). `seed.sql` reads by kind at lines 58, 92 and 99, not only at 56.

**CD-R2-9 🟡 No Create/Modify/Delete marking; files missing:** `migrations/index.ts`, `test/migrate.test.ts`, `components/conversation/send.ts`, `components/results/job-actions.tsx`, `components/results/connect-github.tsx`.

Nits (🟢):

- Exact caller list instead of "about 12": `actions.ts:75,120,190,234,261,306,340,352,371` plus imports, `page.tsx:15,19,21`, `daily.ts:60`.
- `connectGithubInChat` has no provider check, so the "no task starts" edge case is wrong for it.
- `revalidatePath("/")` at `actions.ts:132,343,386` revalidates the wrong page.
- The DESIGN.md:26 misquote.
- `stepRaised`'s duplicate check, and whether validation precedes the write.

## egm-style (no blockers)

**SY-R2-9-M1 🟡 Line 121:** "a time zone a day ahead of UTC" is not buildable as worded; name the zone and the instant.
**SY-R2-9-M2 🟡 Lines 124–125 vs Done when 6:** tests cover only `stopTask` across chats, not Edit/Try again isolation or "leaving and coming back shows its steps"; the tags overclaim.
**SY-R2-9-M3 🟡 Line 128 vs Done when 4–5:** a reload is not a restart; written documents are not checked.
**SY-R2-9-M4 🟡 Line 159:** the e2e runs against a dead provider, so the task may fail before `/chat/<id>` mounts, and it may never exercise the mid-turn remount it claims to cover.
**SY-R2-9-M5 🟡 Lines 121–129:** `renameThread`/`deleteThread` belong to no commit; commit 1's delete test needs one; `askInChat`/`doWithJobFromPage`, the deleted-chat error and `saveProvider` are not named in commit 3.
**SY-R2-9-M6 🟡 Line 137 vs 53:** "token taken out" vs "key shortened". Use one noun and one verb.

Nits (🟢): "about 12" (9 in `actions.ts`); delete the whole singleton test or only its two lines; the "no longer need to run in series" instruction; what "does not run" checks; run the appends with `Promise.all`; the `newThread` ordering test is in commit 3 but `newThread` lands in commit 1; lines 119 and 131 repeat each other; "either way" (142); follow-ups cited by title rather than number (147–149).
