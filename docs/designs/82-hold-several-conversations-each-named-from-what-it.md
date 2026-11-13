# Hold several conversations, each named from what it is about

GitHub issue: s0vers/provenfit#82. Part of a series #82 to #88, built one after another in that order. Follow-ups split out of this plan are drafted in [followups/82.md](followups/82.md).

## Why

There is one conversation. Everything said about every job, every import and every setting piles into it, it cannot be started fresh, and it gets slower to open the longer it runs. People expect to start a new chat, find an old one by its name, and come back to it, as in Claude or ChatGPT. Splitting the one conversation into many is also what keeps each chat short and quick to open. That last point is inferred, not measured; the measurement is a follow-up.

The rules this plan follows are in [ARCHITECTURE.md](../../ARCHITECTURE.md) and [DESIGN.md](../../DESIGN.md).

## Terms

A chat is a row in `threads` of kind `general` or `report`. This doc and the screens say chat. The tables and `lib/threads` say thread. `Conversation` is the component that shows one chat. The `match`, `question` and `learning` kinds are untouched.

## What the user sees

- `/` is a new chat, headed "New chat". It shows the agent's greeting when there is one. Before a model is connected the greeting asks for one. Once a model is connected and the user has neither given their background nor turned that step down, it asks for their background. After that a new chat opens with no greeting and with the starter chips. The chips follow today's rule: a greeting counts as something said, so under it only Connect GitHub is offered. Nothing is stored until the first message is sent. Then the address becomes `/chat/<id>` while the first reply is still being written.
- The Chat icon in the rail opens `/`, as it does today. The header of a stored chat also has a New chat button, which opens `/`.
- In the Today panel, the Kept rate, Responses and Spent cards and the cost meter stay at the top and do not scroll. Under them are two areas that share the rest of the height and scroll on their own. **Jobs** holds Needs you and the best matches of each search, as today. **Chats** holds the chats, most recently active first. A row shows the chat's name, how long ago something was said in it ("now", "5m", "3h", "2d", then the date), and a spinner while a reply runs in it. The open chat's row is marked as the current page. With no chats, the area says in one line that chats appear there once one is started.
- Below 1280px the Today panel is hidden, so a Chats button in the chat header opens the same Chats list as a side sheet.
- When the first message is sent, the chat is named in three to six words from what the user said. Until then its row and its header show the start of that message. The header shows the chat's name in place of "Chat". A name made by naming can arrive after the reply's last refresh, so it shows at the next render. The user renames the chat there, and a name they chose is never replaced.
- Delete, in the chat header, asks first. It stops a reply running in that chat, then removes the chat and its messages and opens `/`. Facts, written documents and anything else a skill stored stay.
- Each morning report that has something to report is its own chat, titled "Morning report, 13 Nov" with the date where the user is. Something to report means at least one new posting or one review. A run that found nothing new and reviewed nothing makes no chat, so one saved search does not add an empty chat every day. The title is what marks it in the list. The push notification opens that chat. The user talks to it about that day's jobs like any chat.
- A button outside a chat starts a new chat for what it asks. These are the job buttons in the Today panel and on a job's page, and "Not a fit" there. Until #83 gives each job its own chat, each click makes another chat.
- Replies run in several chats at once. Stop, Edit and Try again act on the chat they are pressed in. One chat still runs one reply at a time.

## Design

### Data

No new tables or columns.

- A chat has `kind = 'general'` or `kind = 'report'`, and `subject_id` null. The rule `unique (kind, subject_id)` does not stop two chats, because nulls never count as equal. Nothing has to find "today's report chat", since the worker makes it once and `isDue` already allows one run per local day. Putting the date in `subject_id` was rejected because it is a `uuid`.
- `threads.title = ''` means not named yet. `title` stays `not null`, so empty is the one way to say it.
- A rename does not change `updated_at`, so renaming does not reorder the list. A new message does, as `addMessage` does today.
- Migration `0011-several-chats` drops `threads_one_general`, sets `title = ''` on general threads titled `'Chat'`, and changes `tasks.thread_id` from `on delete cascade` to `on delete set null`, so a deleted chat never takes a task's record, or the cost `converse` writes against it at the end of a stopped turn, with it. The existing conversation becomes an ordinary chat, keeps every message (old morning reports included), and is named on its next turn.
- No index for the list. It reads a few hundred chats a year in one query, which needs none (inferred).

### Server

`lib/threads` (`index.ts`):

- `newThread(kind, title)` makes an empty chat and returns its id. Its first message is stored straight after it by the code that made it, with `addMessage`, as every later message is. The greeting is never stored: it is a view of `/` worked out by `greeting()`. So nothing has to be ordered before the user's message, and an answer written after it (such as `connectFromMessage`'s reply) sorts after it as answers do today.
- `findThread(id)` returns a general or report chat, or null.
- `listThreads()` returns every general and report chat that holds at least one message, with its id, kind, label and `updated_at`, most recent first. The label is the title, or, while it is empty, the first 80 characters of the first user message. A chat with no message, left by a request that failed between making the chat and storing its message, is never listed.
- `renameThread(id, title)` and `deleteThread(id)`.
- `nameThread(id)` names a chat. See Model calls.
- `generalThread()` is removed, and all its callers move to a chat id in the same commit.

`lib/threads/setup.ts`:

- `openingOnce` and `welcomeConnected` are removed. They wrote into the one conversation when a page loaded or a model was saved, and there is no such conversation now. In their place `greeting()` works out from what is stored which greeting a new chat shows. With no provider it is the opening. With a provider, it is the connected welcome while `openSetup()` still holds `background`, so a user who turned that step down is not asked again in every new chat. Otherwise it is null.
- `connectFromMessage` keeps storing the user's message itself, through `hideKeys`, in the chat it is given. A new chat is made empty by the action first. A second message before a model is connected, in a chat that already has one, takes the same path. The key is shortened in that one place, as today.
- `stepRaised` is unchanged. Two chats replying at once can both read `setupRaised` before either writes, so one write can be lost. The cost is one step raised once more, which this plan accepts. See Edge cases.

`lib/worker/tasks.ts`:

- `runningThreads()` returns the chats with a running task that this process holds. It reads only: running rows with a chat, kept to the ids in the process's live map. It never closes a row. Closing a row cut off by a restart stays with `runningTask`, which runs when that chat is opened. A row with no chat, such as the worker's live daily run, is never touched, so a render in the app cannot mark the worker's run failed. The Chats list uses it, so a task cut off by a restart never shows a spinner.

`lib/worker/daily.ts`:

- After a successful run that has something to report, the worker makes the report chat with `newThread('report', title)` and stores the report in it. Something to report means at least one new posting or one review across the searches. The title is "Morning report, " and the run's date in the user's time zone, formatted from the run's `now` with `en-GB` and `{ day: "numeric", month: "short", timeZone }`, from the same `timeZone` setting `isDue` reads. A run with nothing new makes no chat. Its report stays in the task's `progress`, as today.
- The notification is sent as today, when there are new postings, and opens the report chat. `notify` gains an optional `path`, appended to the address it opens.
- The daily task stays unlinked from the chat (`tasks.thread_id` null). Linking it was rejected for two reasons. `runningTask`, called from the app process, would close the worker's live run as failed. And a chat's lifetime is not the run's: deleting a report chat must never make `runDailyIfDue` think today's run has not happened.

`app/`:

- `app/page.tsx` renders a new chat. It stores nothing and reads no thread. It passes `greeting()` and no chat id to `Conversation`.
- `app/chat/[id]/page.tsx` renders one chat, as `app/page.tsx` does today. An id that is not a uuid, not found, or not a general or report chat calls `notFound()`.
- In `app/actions.ts`, these actions take the chat id as their first argument, parsed with `z.uuid().nullable()`: `sendMessage`, `uploadDocument`, `connectGithubInChat`, `doWithJob` and `importMyGithub`. Null means a new chat. One rule for all five is simpler than knowing which button can appear on `/`. `editMessage` and `retryReply` act on a message already in a chat, so they take `z.uuid()`.
- With null, the action makes the chat with `newThread('general', '')` and stores the user's message in it. The greeting shown on `/` is not stored. Before a model is connected `sendMessage` does the same through `connectFromMessage`.
- `askInChat` and `doWithJobFromPage` call `sendMessage` and `doWithJob` with null, then redirect to `/chat/<id>`. The job is looked up before the chat is made, so a missing job makes no chat. Neither stores a greeting.
- A chat id that no longer exists answers `{ error: "That chat was deleted." }`.
- `Sent` gains `chat`, the id the work went into, so the client learns a new chat's id.
- `revalidatePath("/")` in `editMessage` and `uploadDocument` becomes `revalidatePath("/", "layout")`, so the chat pages are revalidated too.
- `saveProvider` no longer writes a welcome. A new chat shows it from `greeting()`.
- New actions `renameChat(id, title)` (title trimmed, 1 to 80 characters) and `deleteChat(id)`. `deleteChat` stops the chat's running task with `stopTask` before deleting, so the task does not keep calling the model for a chat that is gone. The task row survives the delete with a null chat (migration 0011), so the cost `converse` records when the stopped turn ends still has its task and stays counted in today's spend. It then redirects to `/`.
- Every action that starts work in a chat does so through one helper, `startInChat`, private to `app/actions.ts`:

  ```ts
  async function startInChat(
    chat: string | null,
    kind: string,
    first: (thread: string) => Promise<boolean>,
    work: (thread: string, task: TaskHandle) => Promise<void>,
    reason: (error: unknown) => string,
  ): Promise<Sent>
  ```

  With an id, it answers the deleted error when `findThread` finds nothing. With null, it makes the chat with `newThread`. It then calls `startTask(kind, thread, …, { first })`, so the task is claimed before `first` stores anything, as #89 made it. Each action keeps what it stores in its own `first`: `say()` with its token check, `userSaid()`, `rewindTo`, `dropLastReply`. When `first` throws in a chat the helper made, it deletes that chat, so nothing is left behind. When a task started, the title is empty and a model is connected, it starts `nameThread` beside the task. It answers `{ chat, taskId }`, `{ chat }` when `first` declined (a refused GitHub token: the message and the refusal are stored, no task runs), or the busy error.

- Tests of the actions live in `test/actions.test.ts`. They mock `next/cache` (`revalidatePath` does nothing) and `next/navigation` (`redirect` throws a marker the test catches). Naming runs beside the task, so a test waits with `vi.waitFor` on the chat's title or on the naming model's calls, and every test waits for its tasks to end before the next `truncate`.
- `saveBudget`, `decideProposal`, `saveSearchForm` and the other page actions have no chat and do not change.

### Model calls

`name_thread`, in `nameThread`:

- Fast tier, effort low, `maxOutputTokens` 40, timeout 10s. On a gateway with no Haiku, or a local model, the fast tier is already the mid model.
- It is given the chat's last three user messages, 300 characters each, and returns a name of three to six words, or null when the words say nothing yet, as with "hi". The last three, not the first, so a chat that opens with "hi / ok / thanks" or a pasted key is named once it says something, instead of asking the same question every turn.
- It runs beside the turn's task, not inside it. The task ends when the reply does, so Stop, the spinner and the busy check never wait on naming. Running it after the answer inside the task was rejected because it kept the chat busy for up to the timeout.
- The write is `update threads set title = $2 where id = $1 and title = ''`. A rename made meanwhile, or a chat deleted meanwhile, is left as it is.
- A failure or a null leaves the title empty and never fails the reply. The next turn tries again.
- Skill-only turns (job buttons, Connect GitHub, Read my GitHub repositories, uploads) are named too, because naming starts in the action helper, not in `reply()`.
- It is recorded in `model_calls` with no task, so it counts in today's spend but not under the turn.
- It is not a tool or a skill, so the 22-callable cap in `test/prompt-size.test.ts` is untouched.

### Client

- `Conversation` takes `chat` (an id, or null on `/`) and `greeting`, and is keyed by chat id, so its task, progress and failure state never carry from one chat to another. While the chat is new, the greeting shows as the agent's first message without being stored. Once the first message is sent, the chat shows only what is stored, so the greeting is not part of it.
- When an action answers a new chat with `{ chat, taskId }`, the client calls `router.replace('/chat/<id>')`. The chat page mounts a fresh `Conversation`, which finds the running task through `runningTask` and follows it, as any page opened in the middle of a turn does. The user's message is stored before the action answers, so nothing is lost. `window.history.replaceState` was rejected because the next `router.refresh()` renders the chat route anyway and would remount it later, mid-reply.
- `SendContext`'s `run` hands the chat id to the work it starts: `run(shown, start: (chat: string | null) => Promise<Sent>)`. A card calls `chat.run(words, (id) => doWithJob(id, action, search, jobId))`, so no card needs to know which chat it is in.
- The Chats list is one component, `components/shell/chats.tsx`, used in the Today panel and in the side sheet. A row is a link. The spinner is `components/ui/spinner`, not evergreen or amber, which mean proven and open. The spinners are read when the list renders, which is on navigation and on each `router.refresh()` after a save or at a task's end. They are not pushed live, so a reply that ends in another chat clears its spinner at the next refresh.
- The side sheet is shadcn's `sheet`, added to `components/ui/`. Delete asks with the existing `alert-dialog`.
- `Page`'s `title` widens from `string` to `ReactNode`, so the chat header can hold the name as a field. The `<h1>` holds a button whose text is the chat's label, named "Rename chat" by a tooltip. Clicking it swaps the button for an input in the same place. Enter or leaving the field saves and Escape cancels. On `/` the title is plain "New chat".
- The Today panel becomes a fixed top over two scroll areas of equal height, Jobs above Chats.

## Done when

1. A message sent at `/` makes one chat holding the message; the greeting shown on `/` is not stored. The address becomes `/chat/<id>`, and the first reply carries on there.
2. Opening `/` and leaving without sending leaves nothing in the list or the database.
3. A chat is named from its first message. A name the user chose is never replaced. A naming failure leaves the reply as it is, and the next turn tries again.
4. A chat is renamed in its header, the header shows the name, and both are stored, so they survive a reload and a restart.
5. Delete asks first, stops a running reply, and removes the chat. Facts and written documents stay, and today's spend still counts its calls.
6. Replies run in two chats at once. Stop, Edit and Try again act only on their own chat. Leaving a running chat and coming back shows its steps.
7. A morning report with something new lands in a new report chat titled with the local date, and its notification opens that chat. A day with nothing new makes no chat. Deleting a report chat does not start another run that day.
8. The Today panel shows Jobs and Chats, each scrolling on its own. Below 1280px the Chats button opens the list in a side sheet.
9. An unknown or deleted chat's address shows the not-found page, and an action on a deleted chat says it was deleted.
10. The New chat button in a chat's header opens `/`, and a button outside a chat makes a new chat and opens it.
11. ARCHITECTURE.md and DESIGN.md are changed in the commits that change what they describe.
12. `pnpm e2e` passes, and the shots in `e2e/shots/` are checked in light and dark.

## Implementation plan

### Commits, in order

Each commit leaves `pnpm typecheck`, `pnpm lint` and `pnpm test` passing. `pnpm e2e` and the Docker build run at the end of the wave, on the last commit. The commit that recorded a raised step in one statement was dropped (round 2, B9).

1. **Write each morning report into a chat of its own.** Add `newThread`. `lib/worker/daily.ts` makes the report chat when there is something new, and the notification opens it (`lib/tools/notify.ts` gains `path`). ARCHITECTURE.md Behaviour ("writes a morning report thread") gains the date title and the rule. `generalThread` stays until commit 2, so nothing else moves.
   - Modify `test/worker.test.ts:126,144,163,180`: each reads the report from the one `report` chat instead of `generalThread()`. The no-budget run with nothing new makes no chat, and its report is read from the task's `progress`.
   - New tests: a report lands in a new `report` chat titled "Morning report, 14 Nov" for `timeZone` `Pacific/Kiritimati` (UTC+14) and `now` 2026-11-13T18:00Z, when UTC still says 13 Nov; nothing new makes no chat; deleting the report chat and calling `runDailyIfDue` again the same day does not run; the notification opens `/chat/<the report chat>`. (Done when 7.)
2. **Give each chat its own address.** Create `lib/db/migrations/0011-several-chats.ts` and register it in `lib/db/migrations/index.ts`. Add `findThread` and `greeting()`. Create `app/chat/[id]/page.tsx`; rewrite `app/page.tsx`. In `app/actions.ts`, add `startInChat`, the chat id in every action listed above, and `Sent.chat`. In `components/conversation/`, `conversation.tsx` gains `chat`, `greeting` and the address change, and `send.ts`'s `run` passes the chat id. Modify `components/results/job-actions.tsx` and `components/results/connect-github.tsx` for the new `run`. Delete `generalThread`, `openingOnce` and `welcomeConnected` and move every caller: 9 in `app/actions.ts`, and `app/page.tsx`. `Page`'s title stays a string here: `/` says "New chat" and a stored chat says "Chat" until commit 5.
   - Modify `test/migrate.test.ts:34` (the last migration is now 11); `test/threads.test.ts`, where each `generalThread()` becomes `newThread("general", "")`, the singleton test (`:69-81`) becomes a test that two new chats are two chats, `:201-241` reads the greeting from `greeting()` instead of a stored opening, `:309-344` keeps its assertion that `connectFromMessage` stores the shortened message, and `:586-597` becomes the `greeting()` tests; `test/tasks.test.ts` and `test/skills.test.ts`, each `generalThread()` becoming `newThread`.
   - Modify `e2e/seed.sql`: the seeded chat is inserted with a fixed id and the title "Finding frontend jobs", and every later insert selects it by that id (lines 58, 92 and 99 today). Modify `e2e/screens.spec.ts`: the screens list opens the seeded chat at `/chat/<that id>`; `/` is checked as "New chat"; the two conversation tests send from `/` and each makes its own chat, so they no longer run in series; `:82-100` expects `/chat/<uuid>` instead of `/`; `:183-198` opens the seeded chat for its card.
   - ARCHITECTURE.md Domain (Thread includes general chats), Data (`threads`), Behaviour (Replies: one task per chat, several chats at once) and Onboarding (the greeting is shown on a new chat and never stored) change here.
   - Unit tests in `test/threads.test.ts` and the new `test/actions.test.ts`: with no provider, a first message "hi" at `/` stores the user's message and then `connectFromMessage`'s answer, in that order, and stores the shortened key once; `greeting()` for no provider, provider without facts, provider with facts, and provider with `background` turned down; an action on a deleted chat answers the deleted error; `doWithJob` with null and a missing job makes no chat; tasks in two chats run together and `stopTask` on one leaves the other running; `retryReply` and `editMessage` in one chat leave another chat's messages as they were. (Done when 1, 2, 6, 9.)
   - e2e: a message sent at `/` moves to `/chat/<id>` and the failure from the seeded dead provider shows there; reloading `/` shows an empty chat; `/chat/<random uuid>` shows not found; a Resume button on a job's page lands in a new chat. (Done when 1, 2, 9, 10.)
3. **List chats in the Today panel.** Add `listThreads` and `runningThreads`. Create `components/shell/chats.tsx`; give `components/shell/today.tsx` the fixed top, the two scroll areas, and a `chat` prop for the current row. Add the Chats area to `design/mockup-chat-first.html` and change the Today panel row in DESIGN.md's Shell table. `e2e/seed.sql` gains a report chat titled "Morning report, 13 Nov" holding a `daily_search` card. Tests: `listThreads` orders by last message, labels an unnamed chat by its first message, and leaves out a chat with no message; `runningThreads` lists a held running task, leaves out one this process does not hold, and leaves a running row with no chat as it is. e2e: the seeded chat and the seeded report chat are listed; a chat sent from `/` appears with the start of its message, since the dead provider cannot name it. (Done when 8.)
4. **Name a chat from its first words.** `nameThread`, and `startInChat` starting it. Unit tests in `test/actions.test.ts` with `MockLanguageModelV4`: the first send names the chat; a renamed chat keeps its name when naming answers later; a naming call that throws leaves the reply done and the title empty, and the next send names it; a null name leaves the title empty; a `doWithJob` turn is named; naming is sent the last three user messages. (Done when 3.)
5. **Rename and delete a chat from its header.** `Page`'s `title` as `ReactNode`, the name field, `renameThread`, `deleteThread`, `renameChat`, `deleteChat`, the New chat button. DESIGN.md gains a Chat header section. Unit tests: `deleteChat` while a mocked `converse` is still pending stops it, and the `model_calls` row it writes after the delete exists with its task, whose chat is now null; the facts and the application row stay; a rename is read back from the database. e2e, on a chat the test makes itself so the light and dark runs do not collide: rename, reload, the name is in the header and the list; delete asks, then the chat is gone from the list and the address is `/`. (Done when 4, 5, 10.)
6. **Open the Chats list as a side sheet below 1280px.** Add `sheet` to `components/ui/`. DESIGN.md's "Narrower layouts and a phone layout are not built yet" becomes what is built, and the phone layout stays not built. e2e at 1024px wide: the Chats button opens the sheet, and a row opens its chat. (Done when 8.)

Done when 11 is checked at each commit, and 12 at the end of the wave.

### Edge cases

- The first message at `/` is a document that cannot be read. It is read before anything is stored, as today, so no chat is made.
- The first message is sent before a model is connected. No task starts and no naming runs. The action answers `{ chat }`, and the address changes as for any first send. The chat is named on its first turn after a model is connected.
- The first message carries a GitHub token GitHub refuses. The chat is made with the message, the token taken out, and then the refusal is added, as today.
- The task ends before the chat page loads. `runningTask` finds nothing, and the page shows the stored reply, or the failure through `lastFailure`.
- Two turns in a row both see an empty title, so naming runs twice. The first write wins and the second matches no row.
- A chat is deleted while its page is open in another tab. That tab's next action says the chat was deleted, and its next refresh shows not found.
- A report chat is made while the user is on another chat. It shows in the list at the next render.
- `dropLastReply` keeps skipping `daily_search` cards, which the old chat still holds. In a report chat the report comes before any user message, so it is never removed either way.
- Two chats reply at once and both bring up the same getting-started step, because both read `setupRaised` before either wrote it. The step is raised twice, once in each chat. That is not worth a statement of its own (round 2, B9).
- `connectGithubInChat` needs no model, so in a new chat with no model connected it starts its task anyway. Naming does not run, since no model is connected.

## Not doing

- Folders, search across chats, sharing, and deleting or renaming from a list row.
- A summary of older turns, paging long chats, and the measurement that would justify them. They move to the follow-up "Long chats: measure after the split, page only if a budget fails".
- A database rule for one running reply per chat. It moves to its own bug-fix follow-up, because the race exists today and this plan does not widen it.
- The cost meter's clipped edge. Its cause is unknown, so it is a follow-up checked after the new Today panel layout.
- Pushing spinners live, and paging the chat list.
- Reusing work or earlier answers across chats. That is [#85](85-prototype-a-profile-map-that-decides-what-retrieva.md), where it is measured with the rest of the map.
- One chat per job. That is [#83](83-a-jobs-page-and-one-conversation-per-job.md).

## Risks

- **Context.** A chat still sends the model its last 20 messages, so a long chat forgets how it began. Splitting makes chats shorter, which should make this rarer (inferred). [#87](87-prototype-a-turn-as-visible-steps-that-can-resume.md) measures what history a turn sends.
- **Speed.** That chats stay fast rests on the split, not on a measurement. The long-chats follow-up measures it and pages only if a budget fails.
- **Chats pile up.** Until #83, every job button outside a chat makes a new chat. Report chats add at most one a day, and only on a day with something new.
- **The address change remounts the conversation.** It relies on the page-opened-mid-turn path working for the first reply. Against the seeded dead provider the task may fail before the chat page loads, so the e2e test can take the ended-task path instead. The mid-turn path is the one any page opened during a turn uses, covered by `test/tasks.test.ts`'s late watcher.
- **GitHub renewal in two chats at once.** `githubAccess()` renews with a one-time refresh token and calls `forgetGithub()` when renewal fails (`lib/github/app.ts:143-161`). Two GitHub imports in two chats inside the renewal window can make one renewal fail and drop the connection. The app and the worker can race this way today; concurrent chats make it likelier. Recovery is Connect GitHub again. It is a follow-up in [followups/82.md](followups/82.md).
- **The existing conversation stops being the landing page.** After the update `/` is a new chat, and the old conversation is in the Chats list, named on its next turn.

## Round 2 majors, settled

Round 2's blockers were fixed in this text before building. Its majors (`docs/designs/reviews/82/round2/consolidated_review_report.md`) were settled here before the first commit:

| Major                                        | Settled                                                                                                                                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1 `runningThreads` fails the worker's run   | It only reads, and leaves rows with no chat alone. Restart cleanup stays in `runningTask`.                                                                                                                    |
| B2 Commits break tests                       | Each commit names the tests and specs it rewrites. The old commit 2 is gone. Reports come first, so `daily.ts` is off the address commit's caller list, and the list follows the address commit at once.      |
| B3 Helper and action tests undesigned        | `startInChat` has a signature and a home, and lands in the address commit with the deleted-chat test. `test/actions.test.ts` mocks `next/cache` and `next/navigation` and waits for naming with `vi.waitFor`. |
| B4 Chat id on cards, page buttons            | `run` hands the chat id to the work. Page buttons call the in-chat actions with null, after the job lookup.                                                                                                   |
| B5 Key hidden before a model                 | `connectFromMessage` keeps storing the message through `hideKeys`, for a new chat and for a second message. "Shortened" throughout.                                                                           |
| B6 Naming retries on the same input          | The last three user messages.                                                                                                                                                                                 |
| B7 Report chat clutter and notification link | A report chat only with something new, and the notification opens it.                                                                                                                                         |
| B8 Welcome ignores a turned-down step        | The welcome shows only while `openSetup()` holds `background`.                                                                                                                                                |
| B9 Atomic `stepRaised`                       | Dropped, with one Edge-cases line.                                                                                                                                                                            |
| B10 GitHub renewal race                      | One Risks line and a follow-up.                                                                                                                                                                               |
| B11 Weak tests                               | A named zone and time; Edit and Try again isolation tested; restart is a database read-back; documents checked after delete; the remount claim corrected.                                                     |
| B12 Interface details                        | Header, row, empty state, seeds, chips, own-chat e2e tests, the DESIGN.md quote and a Done-when item for New chat are written above.                                                                          |

## Follow-ups

Split out during the Elephant-Goldfish review, each its own issue:

- s0vers/provenfit#89: One running reply per chat, enforced by the database
- s0vers/provenfit#90: Long chats: measure after the split, page only if a budget fails
- s0vers/provenfit#91: The cost meter's clipped right edge
