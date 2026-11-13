# Stage 9: Implementation Readiness — #82 Hold several conversations

Target: DetailedRange lines 21–72 (`## Design` through `## Not doing`). The document has no "Implementation Plan" heading, so the Design section stands in for one. Round 1 only (review-only run).
Standard for implementation-readiness and codebase-details: `implementation-readiness-standard.md`. Context: AGENTS.md, ARCHITECTURE.md, DESIGN.md, plus the code.

| Reviewer                     | Status    | Blockers | Majors | Nits |
| ---------------------------- | --------- | -------- | ------ | ---- |
| egm-implementation-readiness | completed | 4        | 12     | 4    |
| egm-codebase-details         | completed | 3        | 14     | 4    |
| egm-style                    | completed | 2        | 13     | 5    |

All three verdicts: **not ready**.

The orchestrator checked these claims against the code: `e2e/seed.sql:55-56` uses `on conflict (kind) where kind = 'general'`, which has no matching index once `threads_one_general` is dropped; no "Ask in chat" text exists anywhere, and `askInChat` is reached only from the "Not a fit" button (`job-actions.tsx:69`); the collapsed tool row's label comes from its input (`conversation.tsx:135`, `workingOn(part.args)`). **Refuted:** SY-9-M8 says no fast-tier fallback exists. `lib/ai/gateway.ts` sets `fast: of("fast") ?? mid`, and a local model serves all tiers (`connect.ts`), so the fallback does exist, as four other reviewers said.

## egm-implementation-readiness

**IR-9-B1 🔴 Report date cannot be stored as "subject" (line 25).** `subject_id` is `uuid`. Name the column and type, and whether uniqueness gives one report chat per day.

**IR-9-B2 🔴 Creating a chat on the first message at `/` is not designed (lines 11, 33–34, 46).** No id exists for `sendMessage` to check. Undecided: whether the server makes the row in `sendMessage` or the client makes a uuid; how the address becomes `/chat/<id>` (`redirect`, `router.replace`, `history.replaceState`). Keying `Conversation` by id remounts it on the `/` → `/chat/<id>` change while the first reply streams, dropping the task it watches (`conversation.tsx:434-486`). An unknown or deleted id has no defined page or action result.

**IR-9-B3 🔴 Onboarding contradicts "nothing is saved" (lines 11, 36).** `app/page.tsx:19-21` writes on load; `saveProvider` (`actions.ts:75`) and `connectFromMessage` (`actions.ts:123-129`) both need a target chat. Either the opening is never shown, or loading `/` saves a chat (breaking line 60).

**IR-9-B4 🔴 Running-task index vs restart recovery and the worker (line 29, `tasks.ts:72-85`).** The app's `runningTask(reportChat)` would fail a live morning run once line 35 links it. Unstated: mapping 23505 to `busy`; closing stale `running` rows before `create unique index`; whether the daily run should hold the report chat's slot at all.

**IR-9-M1 🟡 No file list.** At least: new migration `0010-*` plus `migrations/index.ts`; `app/chat/[id]/page.tsx` and `app/page.tsx`; `lib/threads/{index,reply,setup}.ts`, `lib/settings/index.ts`, `lib/worker/{daily,tasks}.ts`; `components/shell/{today,page}.tsx`, `components/conversation/conversation.tsx`, `components/results/job-actions.tsx`; a new `components/ui/sheet.tsx`; the tool-row fetch route; `e2e/seed.sql`; and the tests that call `generalThread()` (`test/threads`, `tasks`, `worker`, `skills`).

**IR-9-M2 🟡 No phases or commit order.** `generalThread()` has about 12 callers in `app/actions.ts` plus tests; removing it without a sequence leaves the tree broken. Line 65's "the same commits" names none.

**IR-9-M3 🟡 Actions that change, and their signatures, are not listed (line 33):** `sendMessage`, `editMessage`, `retryReply`, `uploadDocument`, `doWithJob`, `connectGithubInChat`, `importMyGithub`, `askInChat`, `doWithJobFromPage`. Bound argument or form field? Where does `saveProvider`'s welcome go?

**IR-9-M4 🟡 Empty title and existing thread (lines 14, 26).** `''` or `NULL` (`title` is `not null`)? Is the existing `'Chat'` cleared? Are old morning reports moved? How many characters of the first message does the list show? Rename limits?

**IR-9-M5 🟡 `messagesPage` contract undefined (line 34).** Cursor ties (`created_at, ctid`); `limit` counts messages, not turns; the return shape must leave out tool I/O and the fetch-later function is unnamed; `router.refresh()` on every `saved` event (`conversation.tsx:466`) re-sends the newest page, and merging with older loaded pages is unspecified; `turnsSpent` (`tasks.ts:117`) is unbounded.

**IR-9-M6 🟡 `summarize_thread` unspecified (line 42).** Unit and threshold, prompt, output length, storage, before or after the chat call, reset on rewind, behaviour on failure.

**IR-9-M7 🟡 `name_thread` unspecified (line 41).** Prompt; enforcing 3–6 words; whether a timeout or failure fails the user's reply (it runs inside that task).

**IR-9-M8 🟡 Report chat lifecycle (line 35).** Creating it before the run conflicts with the early return when there are no saved searches (`daily.ts:59`), leaving an empty chat. Time zone and format for "13 Nov"; how it is marked.

**IR-9-M9 🟡 Delete during a running reply (lines 15, 34).** Cascade, foreign-key errors, `finish` on a gone row. `stopTask` first, or refuse?

**IR-9-M10 🟡 No visual spec for the client (lines 12–13, 48).** The mockup has no chat list, row, side sheet, rename or delete control. DESIGN.md:26 says narrower layouts are not built. `sheet` and a menu are not in `components/ui`. Live dot and "how long ago" updates: polling, task events or refresh-only?

**IR-9-M11 🟡 Measurement method unspecified (lines 50–56).** Checklist, seed script location (an untracked `.measure.mjs` exists but is not referenced), the metric for "visible", run count, cold or warm, the budget rule.

**IR-9-M12 🟡 No unit or integration test plan.** Missing: index race, one report chat per date, naming skipped when a title is set, summary reset on rewind, paging across tied timestamps, delete during a task, garbage id rejected, migration on a database with a general thread and stale running tasks, rewrites of the `generalThread()` tests.

**IR-9-N1 🟢** An atomic `stepRaised` needs a new lib/settings function (`setSetting` writes the whole value).
**IR-9-N2 🟢** Tier fallback already exists.
**IR-9-N3 🟢** `listThreads`: kind filter, limit, and whether a rename bumps `updated_at` and reorders the list.
**IR-9-N4 🟢** `e2e/seed.sql` needs several chats, a report chat and a 2,000-message chat; not stated.

## egm-codebase-details

**CD-9-B1 🔴 A report chat cannot store a date as its subject (line 25; `0001-initial.ts:124,128`).**

**CD-9-B2 🔴 "Every server action takes the chat id" vs "nothing saved until the first message" (lines 11, 33).** `sendMessage` (`actions.ts:116-138`), `uploadDocument` (366-408) and `connectGithubInChat` (260-276) are reached from `/` with no id (`conversation.tsx:499-507, 569`). Which action creates the chat, and how does the client learn the id? "Every" is too broad: `saveBudget`, `decideProposal` and `saveSearchForm` have no chat.

**CD-9-B3 🔴 Opening and welcome have no defined target (line 36).** `page.tsx:19-21` writes on load; `saveProvider` (`actions.ts:75`); `setup.ts:27-41` counts the thread's own messages; `connectFromMessage` (`setup.ts:48`) writes before any model exists.

**CD-9-M1 🟡 No file list** (as IR-9-M1, plus `components/conversation/send.ts`, `components/results/connect-github.tsx`, `e2e/screens.spec.ts`). `test/threads.test.ts:70-71` asserts the singleton itself.

**CD-9-M2 🟡 Call sites outside `generalThread()`.** `e2e/seed.sql:55-56`'s `on conflict (kind) where kind = 'general'` fails once the index is dropped; lines 58, 92 and 99 select "the" general thread by kind. The e2e in line 66 cannot run unless the seed is rewritten.

**CD-9-M3 🟡 Cards in the conversation cannot carry a chat id.** `SendContext`'s `Chat` has only `say` and `run` (`send.ts:11-19`); `job-actions.tsx:58` calls `doWithJob(action, search, job.id)`; `connect-github.tsx:31` calls `importMyGithub()`.

**CD-9-M4 🟡 Job buttons in the Today panel leave the open chat.** The Today aside is outside `SendContext` (`page.tsx:34`), so its job buttons take the page path (`doWithJobFromPage`, `askInChat`), which redirects. Under line 33 every Review or Resume click there would leave `/chat/<id>` for a new chat. Not decided.

**CD-9-M5 🟡 There is no "Ask in chat" button (line 17).** `askInChat` is reached only from "Not a fit".

**CD-9-M6 🟡 Unique index: no conflict handling, and the message is stored first (lines 29, 62).** `sendMessage` stores the user message via `say()` before `startTask` (`actions.ts:120-135`), so the loser leaves a duplicate user turn plus an unhandled 23505. The same pattern is in `doWithJob`, `connectGithubInChat`, `importMyGithub` and `uploadDocument`. The daily insert (`daily.ts:47-49`) joins the index.

**CD-9-M7 🟡 Delete during a task (line 15).** Cascade (`0007:8`), the `live` map (`tasks.ts:53-55`), `addMessage` foreign key (`index.ts:52`). Today's spend survives only because `model_calls.task_id` is `on delete set null` (`0002:12`); the design should rely on that explicitly.

**CD-9-M8 🟡 Empty title and existing data (line 26).** `title text not null`; `'Chat'` written in `index.ts:36` and `seed.sql:55`. The migrated thread would never be named.

**CD-9-M9 🟡 Summary columns and rewinding (lines 27, 42).** `remembered = 20` rows (`reply.ts:13`), where every tool call and card is its own row; `rewindTo` and `dropLastReply` (`index.ts:99-132`) delete rows. The type of `summarized_through`, foreign key, delete behaviour, and the definition of a turn are all missing.

**CD-9-M10 🟡 Paging by time vs `created_at, ctid` ordering (lines 34, 47).** "30 or so" is not a number; `limit` counts rows. `messagesIn` (`index.ts:68-93`) already returns the last N and is called by `reply.ts:137` and `setup.ts:28,36`: does `messagesPage` replace it or wrap it?

**CD-9-M11 🟡 Lazy tool I/O removes what the collapsed row shows (lines 19, 47).** The row's label is `workingOn(part.args)` (`conversation.tsx:135`), taken from the input. Without input up front the row loses the page or account it names. The route or action that returns one message's tool I/O, and its zod schema, are unnamed.

**CD-9-M12 🟡 `name_thread` placement misses skill-only first turns (line 41).** `doWithJob`, `connectGithubInChat` and `importMyGithub` run a skill without `reply()`; `uploadDocument` replies only sometimes. A chat opened from a job button starts with a skill card and no reply, so a hook in `reply()` never names it.

**CD-9-M13 🟡 List state and long-chat cost (lines 12, 64).** The list's running dot needs the same live-map rule as `runningTask`, or rows show dots for dead tasks; how the server-rendered list refreshes is unstated. `turnsSpent` (`tasks.ts:117-141`, called at `page.tsx:25`) loads every finished task of the chat.

**CD-9-M14 🟡 Where the atomic `stepRaised` append lives (line 37).** `setup.ts:146-149` reads then writes; `lib/settings` has no atomic append. Per AGENTS.md it belongs in `lib/settings`, keeping the zod check.

**CD-9-N1 🟢** `messagesPage(threadId, before?, limit)` is not valid TypeScript (TS1016).
**CD-9-N2 🟢** Existing behaviour stated as work: the Chat icon already goes to `/` (`rail.tsx:21`); the tier fallback.
**CD-9-N3 🟢** Rename has no slot: `Page` takes `title: string` (`page.tsx:23,38`).
**CD-9-N4 🟢** The cost-meter fix is unspecified; the aside is `overflow-y-auto p-5` (`today.tsx:52`).

## egm-style

**SY-9-B1 🔴 Line 25:** "subject" is not a column (`subject_id uuid`). Also, "a chat has `kind = 'general'` or `'report'`" could be read as removing the match, question and learning kinds.

**SY-9-B2 🔴 Line 42:** `summarize_thread` has no timeout or output limit (AGENTS.md: every model call is named with a tier and a timeout). The window is never sized, and the threshold is "about". Folding the previous summary into the new one, and behaviour on failure, are unstated.

**SY-9-M1 🟡 Line 26:** "empty" means `''` or null? A name the user chose survives only if the write is conditional (`update … where title = ''`); a rename during the 20s call is overwritten otherwise.
**SY-9-M2 🟡 Line 27:** summary length, window, and `summarized_through` type; confusable with line 47's page.
**SY-9-M3 🟡 Lines 29, 62:** what the losing send sees cannot be tested.
**SY-9-M4 🟡 Line 33:** "every server action" unscoped; result for a missing chat (`notFound()`, redirect, error).
**SY-9-M5 🟡 Lines 34, 47:** cursor type; ties; units.
**SY-9-M6 🟡 Line 35:** time zone; same-day rerun; "shows where it would have reported" names no screen or text.
**SY-9-M7 🟡 Line 36:** "first chat" and "opening and welcome messages" undefined.
**SY-9-M8 🟡 Line 41 — REFUTED by the orchestrator** (see top). The remaining point stands: "about 50 output tokens" should be an exact `maxOutputTokens`, and naming retry is unstated.
**SY-9-M9 🟡 Line 42:** "is remembered" overclaims.
**SY-9-M10 🟡 Line 48:** cost-meter defect not described; "fixed" used in two senses; Needs you position contradicts line 12.
**SY-9-M11 🟡 Line 52:** unlinked checklist.
**SY-9-M12 🟡 Lines 54–56:** seed mix, "visible" event, budget rule, run count and statistic are unstated; budgets are chosen after the build; line 19 compares to a short chat, but the procedure compares to trunk.
**SY-9-M13 🟡 Lines 60–66:** Done when leaves out testable promises: Delete keeps facts and documents (15), a chosen name is never replaced (26), report chats are marked (16), Stop/Edit/Try again stay in their own chat (18), tool I/O fetched on open (47), the header shows the name (14). "Picking up where it is" (61) is vague.

Nits (🟢): mixed chat/thread/conversation and mid/middle terms; informal "drop" and "goes"; `stepRaised` target unstated; "after a restart" of what; "the map" undefined.
