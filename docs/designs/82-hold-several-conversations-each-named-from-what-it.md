# Hold several conversations, each named from what it is about

GitHub issue: s0vers/provenfit#82. Part of a series #82 to #88, built one after another in that order. Follow-ups split out of this plan are drafted in [followups/82.md](followups/82.md).

## Why

There is one conversation. Everything said about every job, every import and every setting piles into it, it cannot be started fresh, and it gets slower to open the longer it runs. People expect to start a new chat, find an old one by its name, and come back to it, as in Claude or ChatGPT. Splitting the one conversation into many is also what keeps each chat short and quick to open. That last point is inferred, not measured; the measurement is a follow-up.

The rules this plan follows are in [ARCHITECTURE.md](../../ARCHITECTURE.md) and [DESIGN.md](../../DESIGN.md).

## Terms

A chat is a row in `threads` of kind `general` or `report`. This doc and the screens say chat. The tables and `lib/threads` say thread. `Conversation` is the component that shows one chat. The `match`, `question` and `learning` kinds are untouched.

## What the user sees

- `/` is a new chat. It shows the agent's greeting when there is one, and the Next steps chips. Before a model is connected the greeting asks for one. Once a model is connected and nothing is known about the user yet, it asks for their background. After that a new chat opens with no greeting. Nothing is stored until the first message is sent. Then the address becomes `/chat/<id>` while the first reply is still being written.
- The Chat icon in the rail opens `/`, as it does today. The chat header also has a New chat button.
- In the Today panel, the Kept rate, Responses and Spent cards and the cost meter stay at the top and do not scroll. Under them are two areas that share the rest of the height and scroll on their own. **Jobs** holds Needs you and the best matches of each search, as today. **Chats** holds the chats, most recently active first. A row shows the chat's name, how long ago something was said in it, and a spinner while a reply runs in it.
- Below 1280px the Today panel is hidden, so a Chats button in the chat header opens the same Chats list as a side sheet.
- When the first message is sent, the chat is named in three to six words from what the user said. Until then its row shows the start of that message. The header shows the chat's name in place of "Chat". The user renames the chat there, and a name they chose is never replaced.
- Delete, in the chat header, asks first. It stops a reply running in that chat, then removes the chat and its messages and opens `/`. Facts, written documents and anything else a skill stored stay.
- Each morning report that has something to report is its own chat, titled "Morning report, 13 Nov" with the date where the user is. The title is what marks it in the list. The user talks to it about that day's jobs like any chat.
- A button outside a conversation starts a new chat for what it asks. These are the job buttons in the Today panel and on a job's page, and "Not a fit" there. Until #83 gives each job its own chat, each click makes another chat.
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

- `newThread(kind, title, message)` makes a chat and its one first message in one statement and returns its id. The greeting is never stored: it is a view of `/` worked out by `greeting()`, so nothing has to be ordered before the user's message, and an answer written straight after it (such as `connectFromMessage`'s reply) always sorts after it.
- `findThread(id)` returns a general or report chat, or null.
- `listThreads()` returns every general and report chat with its id, kind, label and `updated_at`, most recent first. The label is the title, or, while it is empty, the first 80 characters of the first user message.
- `renameThread(id, title)` and `deleteThread(id)`.
- `nameThread(id)` names a chat. See Model calls.
- `generalThread()` is removed, and all its callers move to a chat id in the same commit.

`lib/threads/setup.ts`:

- `openingOnce` and `welcomeConnected` are removed. They wrote into the one conversation when a page loaded or a model was saved, and there is no such conversation now. In their place `greeting()` works out from what is stored which greeting a new chat shows. With no provider it is the opening. With a provider and no facts it is the connected welcome. Otherwise it is null.
- `connectFromMessage` stops storing the user's message itself. The action stores it, in `newThread` for a new chat, so the key is shortened in one place.
- `stepRaised` appends through a new `lib/settings` function that adds one item to an array setting in one statement and checks the result against that key's zod schema. Two chats writing at once can then not lose a raised step. Both may still bring the same step up once each, which is accepted.

`lib/worker/tasks.ts`:

- `runningThreads()` applies `runningTask`'s rule to every running row at once. It returns the chats whose running task this process holds, and closes the rest as failed. The Chats list uses it, so a task cut off by a restart never shows a spinner.

`lib/worker/daily.ts`:

- After a successful run with at least one search, the worker makes the report chat with `newThread('report', title, [report])`. The title is "Morning report, " and the run's date in the user's time zone, from the same `timeZone` setting `isDue` reads. A run with no searches makes no chat, as it stores no report today.
- The daily task stays unlinked from the chat (`tasks.thread_id` null). Linking it was rejected for two reasons. `runningTask`, called from the app process, would close the worker's live run as failed. And a chat's lifetime is not the run's: deleting a report chat must never make `runDailyIfDue` think today's run has not happened.

`app/`:

- `app/page.tsx` renders a new chat. It stores nothing and reads no thread. It passes `greeting()` and no chat id to `Conversation`.
- `app/chat/[id]/page.tsx` renders one chat, as `app/page.tsx` does today. An id that is not a uuid, not found, or not a general or report chat calls `notFound()`.
- In `app/actions.ts`, these actions take the chat id as their first argument, parsed with `z.uuid()`: `sendMessage`, `uploadDocument`, `connectGithubInChat`, `doWithJob`, `importMyGithub`, `editMessage` and `retryReply`. The first three accept null, meaning a new chat, because the composer and the Connect GitHub chip are on `/`. The rest only appear inside a chat that has messages.
- With null, the action makes the chat with `newThread('general', '', the user's message)`. The greeting shown on `/` is not stored. Before a model is connected `sendMessage` does the same and then `connectFromMessage` answers.
- `askInChat` and `doWithJobFromPage` always make a new chat and redirect to `/chat/<id>`.
- A chat id that no longer exists answers `{ error: "That chat was deleted." }`.
- `Sent` gains `chat`, the id the work went into, so the client learns a new chat's id.
- `saveProvider` no longer writes a welcome. A new chat shows it from `greeting()`.
- New actions `renameChat(id, title)` (title trimmed, 1 to 80 characters) and `deleteChat(id)`. `deleteChat` stops the chat's running task with `stopTask` before deleting, so the task does not keep calling the model for a chat that is gone. The task row survives the delete with a null chat (migration 0011), so the cost `converse` records when the stopped turn ends still has its task and stays counted in today's spend. It then redirects to `/`.
- Every action that starts work in a chat does so through one helper. The helper checks that the chat exists and is free, starts the task, and, while the chat's title is empty and a model is connected, starts `nameThread` beside the task.
- `saveBudget`, `decideProposal`, `saveSearchForm` and the other page actions have no chat and do not change.

### Model calls

`name_thread`, in `nameThread`:

- Fast tier, effort low, `maxOutputTokens` 40, timeout 10s. On a gateway with no Haiku, or a local model, the fast tier is already the mid model.
- It is given the chat's first three user messages, 300 characters each, and returns a name of three to six words, or null when the words say nothing yet, as with "hi".
- It runs beside the turn's task, not inside it. The task ends when the reply does, so Stop, the spinner and the busy check never wait on naming. Running it after the answer inside the task was rejected because it kept the chat busy for up to the timeout.
- The write is `update threads set title = $2 where id = $1 and title = ''`. A rename made meanwhile, or a chat deleted meanwhile, is left as it is.
- A failure or a null leaves the title empty and never fails the reply. The next turn tries again.
- Skill-only turns (job buttons, Connect GitHub, Read my GitHub repositories, uploads) are named too, because naming starts in the action helper, not in `reply()`.
- It is recorded in `model_calls` with no task, so it counts in today's spend but not under the turn.
- It is not a tool or a skill, so the 22-callable cap in `test/prompt-size.test.ts` is untouched.

### Client

- `Conversation` takes `chat` (an id, or null on `/`) and `greeting`, and is keyed by chat id, so its task, progress and failure state never carry from one chat to another. While the chat is new, the greeting shows as the agent's first message without being stored. Once the first message is sent, the chat shows only what is stored, so the greeting is not part of it.
- When an action answers a new chat with `{ chat, taskId }`, the client calls `router.replace('/chat/<id>')`. The chat page mounts a fresh `Conversation`, which finds the running task through `runningTask` and follows it, as any page opened in the middle of a turn does. The user's message is stored before the action answers, so nothing is lost. `window.history.replaceState` was rejected because the next `router.refresh()` renders the chat route anyway and would remount it later, mid-reply.
- The Chats list is one component, `components/shell/chats.tsx`, used in the Today panel and in the side sheet. A row is a link. The spinner is `components/ui/spinner`, not evergreen or amber, which mean proven and open. The spinners are read when the list renders, which is on navigation and on each `router.refresh()` after a save or at a task's end. They are not pushed live, so a reply that ends in another chat clears its spinner at the next refresh.
- The side sheet is shadcn's `sheet`, added to `components/ui/`. Delete asks with the existing `alert-dialog`.
- `Page`'s `title` widens from `string` to `ReactNode`, so the chat header can hold the name as a field. Clicking the name edits it. Enter saves and Escape cancels.
- The Today panel becomes a fixed top over two scroll areas of equal height, Jobs above Chats.

## Done when

1. A message sent at `/` makes one chat holding the message; the greeting shown on `/` is not stored. The address becomes `/chat/<id>`, and the first reply carries on there.
2. Opening `/` and leaving without sending leaves nothing in the list or the database.
3. A chat is named from its first message. A name the user chose is never replaced. A naming failure leaves the reply as it is, and the next turn names the chat.
4. A chat is renamed in its header, the header shows the name, and both survive a restart.
5. Delete asks first, stops a running reply, and removes the chat. Facts and written documents stay, and today's spend still counts its calls.
6. Replies run in two chats at once. Stop, Edit and Try again act only on their own chat. Leaving a running chat and coming back shows its steps.
7. A morning report with searches lands in a new report chat titled with the local date. A day with no searches makes no chat. Deleting a report chat does not start another run that day.
8. The Today panel shows Jobs and Chats, each scrolling on its own. Below 1280px the Chats button opens the list in a side sheet.
9. An unknown or deleted chat's address shows the not-found page, and an action on a deleted chat says it was deleted.
10. ARCHITECTURE.md and DESIGN.md are changed in the commits that change what they describe.
11. `pnpm e2e` passes, and the shots in `e2e/shots/` are checked in light and dark.

## Implementation plan

### Commits, in order

Each commit leaves `pnpm test`, `pnpm e2e` and the Docker build passing.

1. **Write each morning report into a chat of its own.** Add `newThread`. `lib/worker/daily.ts` makes the report chat. ARCHITECTURE.md Behaviour ("writes a morning report thread") gains the date title. Tests in `test/worker.test.ts`: a report lands in a new `report` chat with the local date in its title, in a time zone that is a day ahead of UTC; no searches makes no chat; deleting the report chat and calling `runDailyIfDue` again the same day does not run. (Done when 7.)
2. **Record a raised setup step in one statement.** The `lib/settings` append and `stepRaised` on it. Test in `test/settings.test.ts`: two appends started together both stay, and a value that fails the key's schema is refused.
3. **Give each chat its own address.** Migration `0011-several-chats`. `findThread`, `greeting()`, `app/chat/[id]/page.tsx`, the new `app/page.tsx`, the chat id in every action listed above, `Sent.chat`, the address change in `Conversation`. Remove `generalThread`, `openingOnce` and `welcomeConnected`, and move every caller: about 12 in `app/actions.ts`, `app/page.tsx`, `lib/worker/daily.ts`, and the tests in `test/threads.test.ts`, `test/tasks.test.ts`, `test/skills.test.ts` and `test/worker.test.ts`. The singleton test (`test/threads.test.ts:70-71`) is deleted. `e2e/seed.sql` inserts the seeded chat with a fixed id and selects it by that id, since `on conflict (kind) where kind = 'general'` no longer has an index to match. `e2e/screens.spec.ts` opens the seeded chat at `/chat/<that id>`, and its "the conversation" tests no longer need to run in series. ARCHITECTURE.md Domain (Thread includes general chats), Data (`threads`) and Onboarding (the greeting is shown on a new chat and never stored) change here.
   - Unit tests: with no provider, a first message "hi" stores the user's message and then `connectFromMessage`'s answer, in that order; `greeting()` for no provider, provider without facts, and provider with facts; an action on a deleted chat answers the deleted error; `connectFromMessage` in a new chat stores the shortened key once; in `test/tasks.test.ts`, tasks in two chats run together and `stopTask` on one leaves the other running. (Done when 1, 2, 6, 9.)
   - e2e: a message sent at `/` moves to `/chat/<id>` and the failure from the seeded dead provider shows there; reloading `/` shows an empty chat; `/chat/<random uuid>` shows not found; a Resume button on a job's page lands in a new chat. (Done when 1, 2, 6, 9.)
4. **Name a chat from its first words.** `nameThread` and the action helper. Unit tests with `MockLanguageModelV4`: the first send names the chat; a renamed chat keeps its name when naming answers later; a naming call that throws leaves the reply done and the title empty, and the next send names it; a null name leaves the title empty; a `doWithJob` turn is named. (Done when 3.)
5. **List chats in the Today panel.** `listThreads`, `runningThreads`, `components/shell/chats.tsx`, the fixed top and two scroll areas in `components/shell/today.tsx`. Add the Chats area to `design/mockup-chat-first.html` and the Today panel row in DESIGN.md's Shell table. `e2e/seed.sql` gains a report chat. Tests: `listThreads` orders by last message and labels an unnamed chat by its first message; `runningThreads` closes a running row this process does not hold. e2e: the seeded chat and a seeded report chat are listed; a chat sent from `/` appears with the start of its message, since the dead provider cannot name it. (Done when 8.)
6. **Rename and delete a chat from its header.** `Page`'s `title` as `ReactNode`, the name field, `renameChat`, `deleteChat`, the New chat button. DESIGN.md gains a Chat header section. Unit test: `deleteChat` while a mocked `converse` is still pending stops it, and the `model_calls` row it writes after the delete exists with its task, whose chat is now null. e2e: rename, reload, the name is in the header and the list; delete asks, then the chat is gone from the list and the address is `/`; facts on the Profile page are unchanged. (Done when 4, 5.)
7. **Open the Chats list as a side sheet below 1280px.** Add `sheet` to `components/ui/`. DESIGN.md's "Narrower layouts are not built yet" becomes what is built. e2e at 1024px wide: the Chats button opens the sheet, and a row opens its chat. (Done when 8.)

Done when 10 and 11 are checked at each commit.

### Edge cases

- The first message at `/` is a document that cannot be read. It is read before anything is stored, as today, so no chat is made.
- The first message is sent before a model is connected. No task starts and no naming runs. The action answers `{ chat }`, and the address changes as for any first send. The chat is named on its first turn after a model is connected.
- The first message carries a GitHub token GitHub refuses. The chat is made with the message, the token taken out, and then the refusal is added, as today.
- The task ends before the chat page loads. `runningTask` finds nothing, and the page shows the stored reply, or the failure through `lastFailure`.
- Two turns in a row both see an empty title, so naming runs twice. The first write wins and the second matches no row.
- A chat is deleted while its page is open in another tab. That tab's next action says the chat was deleted, and its next refresh shows not found.
- A report chat is made while the user is on another chat. It shows in the list at the next render.
- `dropLastReply` keeps skipping `daily_search` cards, which the old chat still holds. In a report chat the report comes before any user message, so it is never removed either way.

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
- **Chats pile up.** Until #83, every job button outside a conversation makes a new chat.
- **The address change remounts the conversation.** It relies on the page-opened-mid-turn path working for the first reply. Done when 1's e2e test covers it.
- **The existing conversation stops being the landing page.** After the update `/` is a new chat, and the old conversation is in the Chats list, named on its next turn.

## Before building

This plan went through two Elephant-Goldfish review rounds, the last one by agreement. Round 2's blockers are fixed in this text. Its majors are not: before the first commit, work through the majors in `docs/designs/reviews/82/round2/consolidated_review_report.md` and settle each in this doc or in the code.

## Follow-ups

Split out during the Elephant-Goldfish review, each its own issue:

- s0vers/provenfit#89: One running reply per chat, enforced by the database
- s0vers/provenfit#90: Long chats: measure after the split, page only if a budget fails
- s0vers/provenfit#91: The cost meter's clipped right edge
