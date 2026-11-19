# Try again from here, Continue, and Go before paid steps

GitHub issue: s0vers/provenfit#88, with #104 and #106 folded in. The last of the series #82 to #88. Its scope
comes from [#87's report](87-report.md).

## Why

A turn that fails partway should come back from where it stopped, with what it already found, and not pay again
for what it did. #87 measured how: "from here" was the cheapest way back after every failure, never read a page
twice, and after a killed process rebuilt the same cards from storage. What saved the money was showing the
model the failed turn's tool and skill messages with their input and output. The `answered` seeding never fired,
so it is not built.

A turn that writes a resume, CV or cover letter, runs the ATS check or prepares for an interview should also say
what it will cost and wait for the user's Go, as ARCHITECTURE.md's "On the user's say" asks. Nothing does today.

## Today

- Try again (`retryReply`) runs `dropLastReply`, which deletes every agent message after the user's last one,
  except a document's card and a morning report. Every chat round is paid again. Reviews and written documents
  come back from storage; searches and pages are run again.
- Between turns the model sees a tool as `[used fetch_page]` and a skill as `[ran build_resume: {brief}]`, over
  the last 20 messages, each cut at 1,200 characters (`messageLine` in `lib/threads/reply.ts`).
- A skill's message stores its result and not its input (`reply.ts` L221). A skill that throws stores nothing.
- Stop ends the task as `cancelled`. The page shows nothing under the reply, so there is no way to carry on but
  to type.
- A restart leaves the task `running`; `runningTask` closes it as failed with "Provenfit restarted before this
  finished.", and `lastFailure` shows that with Try again.
- No step waits for the user. A reply that calls `build_resume` writes it at once.
- `tasks.trace` exists and nothing reads or writes it.

## What the user sees

### A turn that failed

Under the reply, the failure as today, in the open wash, with two buttons: **Try again from here** and **Try
again**. Try again from here keeps every step the turn finished and answers again with no new message. The steps
already done stay on screen; the new task's steps follow them. Try again does what it does today.

A turn cut off by a restart says "Provenfit restarted before this finished." with the same two buttons.

### A turn the user stopped

Under the reply, "Stopped." in the same alert, with **Continue** and **Try again**. Continue is Try again from
here under another name. A page opened later shows the same, until something more is said.

### A turn that reaches a paid step

The free steps run as usual: the search, the ranking, a review, a page read. When the model calls a paid step
that would spend, the turn stops there. In the reply, where that step's card will go, a card says what is
waiting and what it will cost:

```
Needs you
Write a resume        Senior Engineer at Acme    about $0.041
                                         [Go]  [Cancel]
```

If the model asked for two paid steps in the same round, such as a resume and a cover letter, the card has a row
for each and a total under them, and Go runs both. Go is the card's main action; Cancel is secondary.

- **Go.** The card turns into the step's own result card as it runs, as any step does, and the agent then
  finishes the turn: a sentence, or the next step the user asked for. A further paid step waits for Go again.
- **Cancel.** The card folds into one quiet row, "Not run: Write a resume". Nothing is spent and no model is asked.
- **Saying something else.** The card stays waiting while it is the last thing in the chat. Once the user sends a
  message, it folds into "Not run", like Cancel. If the user's words ask for the same step again ("yes, go
  ahead"), the agent runs it without a second card: the user has seen the cost and answered it.

The cost line under the reply shows what the turn spent before it stopped. Leaving the page, or a restart, changes
nothing: the card is a stored message, so it is there when the chat opens again.

A paid step that would spend nothing does not wait: a resume already written for the job is shown again for free,
as today. A daily run never waits; it is held to the budget as today.

## Data

No new table and no new task state.

| Change                                  | Holds                                                                                                      |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `messages.tool` on a skill's card       | The skill's name and its input, cut like a tool's output, beside `result`. No output                       |
| `messages.tool` for a skill that failed | Name, input, the reason as output, and `failed`, with no `result`, as a failed tool is stored today        |
| `messages.tool.held`                    | A paid step waiting: `{ usd, about, state }`, `state` one of `waiting`, `approved`, `declined`             |
| `model_calls.skill` (migration 0019)    | The skill a call ran in, or null for the chat itself, so a paid step's cost can be estimated from its runs |
| `tasks.trace` (migration 0020)          | Dropped                                                                                                    |

A paused turn's task ends `done`. It has done its work: it ran the free steps and stored the hold. It holds no
task slot, so the user can type, and nothing about it is in memory, so a restart cannot lose it.

`usd` and `about` are stored when the step is held, so the card shows the same figure after a reload. `about` is
what `workingOn` would show, or for a job "Title at Company".

## Design

### 1. Try again from here

`dropLastReply(thread, { keep: true })` deletes only what the agent said after the user's last message: agent
messages with neither `tool` nor `result`. Every tool and skill message stays, failed ones too, and so does a hold.
The prototype's version (`377064f`) is taken as it is.

`retryFromHere(chat)` in `app/actions.ts` sits beside `retryReply`. It checks the provider and `documentUnread` as
`retryReply` does, then starts a `reply` task through `startInChat` whose `first` runs `dropLastReply` with
`keep`, and whose work is `carryOn` (see 4).

In `reply`, the messages after the user's last message are the work of this turn so far. `messageLine` shows them
whole:

- a tool: `Provenfit: [used fetch_page with {"url":"…"}: <stored output>]`, or `, which failed: <reason>`;
- a skill: `Provenfit: [ran build_resume with {"jobId":"…"}: {brief}]`, or `, which failed: <reason>`;
- a hold: `Provenfit: [build_resume with {…} is waiting for the user's Go]`, `was approved by the user`, or `was
  not run: the user said no`.

Messages before the user's last one keep today's shortened lines. The window of 20 is counted back from the
user's last message, so a long failed turn never pushes that message out; the work after it is never more than one
turn's six rounds.

The system prompt's paragraph on record lines gains one sentence: a line with an output is work this turn already
did, so its result is used, not asked for again. The model then does not repeat a call that finished, which is
what #87 measured. A call that failed is shown as failed, so the model calls it again. The `answered` map stays as
it is, within one turn only, and is not seeded.

### 2. Continue

`lastFailure` becomes `lastEnd(thread)`: the last task's ending, when nothing has been said since. It answers
`{ state: "failed", error }` as today, `{ state: "cancelled" }` for a stopped turn, or null. The task's `end` event
already carries `cancelled`. The conversation shows "Stopped." with Continue and Try again for a cancelled turn,
and the failure with Try again from here and Try again otherwise. Continue calls `retryFromHere`.

What Stop leaves: tool and skill messages already stored, and the text written so far, which `reply` already
saves on abort. Continue drops that text with the rest of what the agent said. A skill stopped midway throws an
abort, which is stored as a failed step reading "Stopped", so Continue runs it again; its own stored work, such as
a review already written, comes back from storage.

A restart needs nothing new: `runningTask` closes the task as failed, and the failure shows Try again from here.

### 3. A skill's input on its result message

The skill callable in `reply` stores `tool: { name, input: shortened(input) }` beside `result`. The input is cut
like a tool's output, because `import_document`'s input is a whole document. A skill that throws is stored as
`tool: { name, input, output: reason, failed: true }`, so the failed turn says which skill failed and why, and a
turn from there runs it again.

`toolUse`'s zod shape makes `output` optional. Without that `messagesIn` drops the input of every card, which is
the bug #87 found (`cdab372`); its test comes with the fix. `messageLine` and `toThread` look at `result` first, so
a card is still drawn as its card and read back as `[ran …]`, never as a tool.

`doWithJob` and `uploadDocument` store their cards the same way, with the input they ran with.

### 4. Go before paid steps

**Which steps.** A skill may declare a `cost` in `defineSkill`:

```ts
cost?: {
  /** What one run usually uses on each tier, for a skill that has never run here. */
  typical: Partial<Record<Tier, { input: number; output: number }>>
  /** Whether this input would be answered from storage and spend nothing. */
  free?: (input) => Promise<boolean>
}
```

`build_resume`, `build_cv` and `write_cover_letter` declare it, with `free` true when the document is stored and
`again` is not set. `ats_check` and `interview_prep` declare it with no `free`. No other skill does, so the search,
the ranking, a review and a read never wait. That is ARCHITECTURE.md's "On the user's say" list, unchanged.

**The estimate.** `estimate(name, input)` in `lib/skills/index.ts` answers `{ usd: number | null }`, or `free`.
It asks `lib/ai/budget.ts` for the skill's last five runs: `model_calls` grouped by task and skill, tokens summed
per tier. The median run's tokens are priced with `costUsd` at the model each tier uses now, so a change of
provider or gateway is priced right at once. A skill with no runs is priced from `typical` the same way. A model
with no known price, such as one on the user's machine, gives `usd: null` and the card says "Cost not known".

For this, `generate` records `model_calls.skill`. `runSkill` puts the skill's name in the context it passes on,
and every model call a skill makes already spreads that context, so no call site changes. `typical` is set from
the prompts' sizes and checked against #87's results, where a cover letter with its claim check cost $0.026 to
$0.031 through the gateway.

**How a turn pauses.** The skill callable in `reply`, for a skill with a `cost` that is not `free`:

1. estimates the step and stores the hold: an agent message with `tool: { name, input, held: { usd, about, state:
   "waiting" } }`;
2. answers the model "Waiting for the user's Go." and does not run the skill.

`converse` gains an optional `stop: () => boolean`, added to `stopWhen` beside the round cap. `reply` passes
"something was held". The round in which the model asked for a paid step finishes its other calls, then the loop
ends before another round, so no model writes after the hold and nothing is paid for it. What the model wrote
before the call is stored as today. The task ends `done`.

Every paid call in the same round is held, since the SDK runs one round's calls together. They form one card.

**Go.** `goAhead(chat)` checks that the chat's last turn ends in holds that are `waiting`, with nothing said
after them, else answers "That step is no longer waiting." Its `first` sets each to `approved`, and its work is
`carryOn`:

```
carryOn(thread, task):
  for each approved hold after the user's last message, oldest first:
    run the skill with its stored input (the step shows as usual)
    store its card in the hold's message: set result, drop held
  reply(thread, task)
```

Running the approved step straight away, not asking the model to call it again, means no round is paid to repeat a
decision already made, and the card appears where the user saw the hold. The reply that follows sees the card
as this turn's work, with its input and brief, and finishes the turn. A further paid step there is held again.

`retryFromHere` also works through `carryOn`, so a Go cut off by a restart or a failure, with its hold `approved`
and no card, is run on Try again from here or Continue and not asked for twice.

**Cancel.** `declineHeld(chat)` sets each waiting hold of the last turn to `declined`. No task, no model. The row
reads "Not run: Write a resume", and later turns read `was not run: the user said no`.

**Answering in words.** The card waits only while nothing has been said after it. Once the user sends a message,
a hold still `waiting` is drawn as "Not run". In that next turn, the callable lets a paid call through without a
new hold when the previous turn's holds name the same skill and input: the user saw that cost and answered it.
The hold is set to `approved` as the step runs, so the history stays true. Any other paid call is held as usual.

**A restart.** A turn waiting for Go has no task, so a restart does nothing to it. A Go cut off by a restart leaves
its holds `approved`, and the failure under it offers Try again from here, as above.

**Unattended.** The daily run calls skills directly, not through `reply`, so it never waits. It is held to the
budget as today.

**Buttons on a job.** A job's Write a resume, Write a cover letter, Write a CV, ATS check and Prepare buttons run
their skill at once, as today. The press names the skill, so it is the user's say, and holding it would make
every press two. ARCHITECTURE.md's line becomes: "In a reply, each waits for Go with its estimated cost first; a
button that names one is the go itself." (This is a decision for the user below.)

### 5. Drop `tasks.trace`

Migration 0020 drops the column. ARCHITECTURE.md's `tasks` row says "kind, state, progress, the thread it reports
into, or for one with none, what it made". Messages are the one record of a turn.

## ARCHITECTURE.md and DESIGN.md

- Behaviour, **Taking a turn again**: from here and Continue, in the commit that ships each.
- Behaviour, **On the user's say**: the Go card, held steps, answering in words, and the job buttons.
- Data: `model_calls` gains "the skill it ran in"; `tasks` loses `trace`.
- DESIGN.md, Signature components: **Waiting for Go**, a Needs-you card in the reply, and the two alert shapes
  under a failed or stopped turn.

## Done when

- Try again from here under a failed turn keeps its tool and skill messages and answers again with no new message.
- The turn from there is shown that work with its input and output, and does not repeat a call that finished.
- A turn cut off by a restart shows Try again from here under its failure.
- Continue under a stopped turn runs the same path.
- A skill's card keeps the input it ran with, and a skill that fails is kept as a failed step.
- A reply that reaches a paid step that would spend stops there and shows the step with its estimate.
- The estimate comes from the skill's last runs, priced at today's models, or from its typical size.
- Go runs the held steps, shows their cards in place, and finishes the turn; Cancel runs nothing.
- A waiting card survives a restart, and a Go cut off by one is finished by Try again from here.
- A paid step answered in words runs without a second card.
- Unattended work never waits.
- `tasks.trace` is gone.
- typecheck, lint, test, e2e (light and dark) and the Docker image pass.

## Implementation plan

### Files

| File                                                             | Change                                                                                     |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `lib/threads/index.ts`                                           | `toolUse` with optional output and `held`; `dropLastReply` with `keep`; hold updates       |
| `lib/threads/reply.ts`                                           | Skill input and failure stored; this turn's work shown whole; holds; the window; `carryOn` |
| `lib/worker/tasks.ts`                                            | `lastEnd` in place of `lastFailure`                                                        |
| `lib/ai/generate.ts`                                             | `skill` recorded; `stop` on `converse`                                                     |
| `lib/ai/budget.ts`                                               | The last runs of a skill, priced now                                                       |
| `lib/skills/define.ts`, `index.ts`                               | `cost` on a skill; `runSkill` passes the skill's name; `estimate`                          |
| `lib/skills/write.ts`, `ats-check.ts`, `interview-prep.ts`       | Their `cost`                                                                               |
| `lib/db/migrations/0019-model-call-skill.ts`, `0020-no-trace.ts` | The column added, the column dropped                                                       |
| `app/actions.ts`                                                 | `retryFromHere`, `goAhead`, `declineHeld`; cards stored with their input                   |
| `components/conversation/conversation.tsx`, `chat-screen.tsx`    | The two alerts; the hold card and its rows                                                 |
| `components/conversation/held.tsx`                               | The Waiting for Go card                                                                    |
| `e2e/seed.sql`, `e2e/screens.spec.ts`                            | A chat waiting for Go, a stopped chat; their shots                                         |
| `ARCHITECTURE.md`, `DESIGN.md`                                   | As above                                                                                   |

### Commit order

Each passes `pnpm typecheck`, `pnpm lint` and `pnpm test`. A bug fix starts with its failing test.

1. Read back a skill card's stored input, which has no output. The test first (from `cdab372`), then the zod fix.
2. Keep a skill's input on its card, and a skill that fails as a failed step. `reply`, `doWithJob`,
   `uploadDocument`; `messageLine` and `toThread` read `result` first.
3. Show the model this turn's work with its input and output, with the window counted back from the user's last
   message.
4. Try again from here under a failed turn. `dropLastReply` with `keep`, `retryFromHere`, the button, `carryOn`
   with no holds yet, ARCHITECTURE.md's "Taking a turn again".
5. Continue under a stopped turn. `lastEnd`, the stopped alert, DESIGN.md's alerts.
6. Record the skill each model call ran in. Migration 0019, `runSkill`'s context, ARCHITECTURE.md's Data row.
7. Estimate a paid step from the skill's last runs. `cost` on the five skills, `estimate`, the pricing.
8. Hold a paid step in a reply until the user's Go. `stop` on `converse`, the hold message, its history lines,
   the card drawn read-only.
9. Go and Cancel on a held step. `goAhead`, `declineHeld`, `carryOn` running approved holds, the card's buttons,
   ARCHITECTURE.md's "On the user's say", DESIGN.md's card, the e2e chat and shots.
10. Run a held step the user answered in words.
11. Drop `tasks.trace`. Migration 0020 and ARCHITECTURE.md's `tasks` row.

### Tests, one for each Done-when line

All run on `provenfit_test` with `MockLanguageModelV4`; none calls a provider.

| Done when                              | Test                                                                                                                                                                                                                           |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| From here keeps the work               | `threads.test.ts`: after a user message, a tool, a card, a failed tool and two agent texts, `dropLastReply(keep)` leaves the user message, the tool, the card and the failed tool                                              |
| Shown with input and output, no repeat | `actions.test.ts`: a turn calls `fetch_page`, then the model fails; `retryFromHere`'s first prompt holds `[used fetch_page with {"url":…}: <output>]`, and `fetch_page` is not run again                                       |
| Restart shows from here                | `tasks.test.ts`: a running task this process does not hold is closed as failed, and `lastEnd` answers the restart reason; e2e: the seeded restarted chat shows Try again from here                                             |
| Continue after Stop                    | `tasks.test.ts`: a stopped task's `lastEnd` is `cancelled` until something is said; `actions.test.ts`: Continue keeps the tool message stored before Stop and drops the text                                                   |
| A card keeps its input; a failed skill | `threads.test.ts`: a card with `{ name, input }` reads back with both (fails before commit 1); `actions.test.ts`: a skill that throws leaves a failed step with its reason                                                     |
| A paid step stops the turn             | `actions.test.ts`: the model calls `find_jobs` then `build_resume` in the next round; the turn ends after that round with `find_jobs`'s card and one waiting hold, `build_resume` never ran, and the mock saw no further round |
| A stored document does not wait        | `actions.test.ts`: with a resume stored for the job, `build_resume` runs and no hold is stored                                                                                                                                 |
| The estimate                           | `skills.test.ts`: with five recorded runs, `estimate` is the median run priced at the tier's current model; with none, `typical` priced the same way; on an unpriced model, `usd` is null                                      |
| The skill is recorded                  | `ai.test.ts`: a call made inside `runSkill` records its skill; a chat call records null                                                                                                                                        |
| Go                                     | `actions.test.ts`: `goAhead` runs the held `build_resume` with its stored input, the hold's message becomes its card, and the reply after it is asked once                                                                     |
| Cancel                                 | `actions.test.ts`: `declineHeld` sets the hold to declined, starts no task and records no model call                                                                                                                           |
| Survives a restart; Go cut off         | `actions.test.ts`: a hold set `approved` with no card is run by `retryFromHere` before the reply; e2e: the seeded waiting chat shows the card with Go after a fresh page load                                                  |
| Answered in words                      | `actions.test.ts`: after a waiting hold, the user writes "yes"; the model calls the same skill and input, and it runs with no new hold; a different job is held                                                                |
| Unattended never waits                 | `worker.test.ts`: the daily run with a budget reviews as today and stores no hold                                                                                                                                              |
| `tasks.trace` gone                     | `migrate.test.ts`: after the migrations, `tasks` has no `trace` column                                                                                                                                                         |
| The screens                            | e2e: the waiting chat, the stopped chat and the failed chat, in light and dark, with no axe violation; their shots in `e2e/shots/`                                                                                             |

### Edge cases

- A turn that fails before any call: from here is the same as Try again.
- A document whose reading failed: both buttons answer "That document was not read", as Try again does today.
- Go pressed twice, or in two tabs: the second finds the chat busy, or the holds no longer waiting.
- Go on a hold whose job was deleted since: the skill fails as it does today, and the failure offers from here.
- Edit removes holds with everything else after the edited message, as today.
- Try again (whole) after a hold: `dropLastReply` removes the hold with the rest, and the turn may hold again.
- A turn whose model calls the same paid skill with the same input twice in one round: one hold.
- A writer called with `again: true` always waits, since it always spends.
- One task runs per thread: Go, from here and Continue each start only once nothing is running.

## Not doing

- A plan tool or checklist, notes between tool calls, or full history on a gateway (#87 measured them too costly).
- Seeding `answered` from the failed turn.
- A new task state for a paused turn.
- Holding a review. It is not on ARCHITECTURE.md's list of steps on the user's say.
- A cost on the job buttons, or a Go after pressing one.
- Changing how steps are shown.

## Risks

- **The model asks again for a finished call.** In every from-here run of #87 the model used the output shown and
  did not repeat the call. The `answered` map still catches a repeat within one turn; across turns a repeat of a skill is free
  for the writers, which return what is stored.
- **Holding stops a turn the user plainly asked for.** "Write a resume for it" now costs one more click. That is
  what the issue asks; answering in words keeps it to one.
- **The estimate is rough at first.** `typical` is a guess until a skill has run here; the card says "about". A
  task that ran the same skill twice counts as one larger run, which errs high.
- **Stored inputs grow the history.** Only the current turn's work is shown whole, each piece cut at 2,000
  characters, and older turns keep today's short lines.
- **`model_calls.skill` and a nested skill.** No skill calls another through `runSkill` today; if one does, its
  calls are recorded under the inner skill, which is the one that spent them.
- **The text the model wrote before a held call** is stored after the hold, so it shows under the card. The
  same order holds for every reply today.

## Decisions for the user

1. **Job buttons.** Recommended: a job's paid buttons run at once, as today, and ARCHITECTURE.md says the press
   is the go. The other way is to hold them too, one more click per press.
2. **Answering in words.** Recommended: a paid step asked for again with the same input after the user replied
   runs without a second card. The other way is a new card every time.
3. **The ATS check.** It costs a fraction of a cent on the fast tier. Recommended: hold it, as the issue says.
   The other way is to hold only steps estimated above some amount.
4. **A model with no price.** Recommended: hold, saying "Cost not known". The other way is not to hold on a
   model on the user's own machine, where nothing is billed.
5. **`model_calls.skill`.** Recommended: a column, so a skill's runs can be found. The other way is for each paid
   skill to list the call names it makes, with no migration, which breaks quietly when a call is renamed and
   cannot tell three writers' claim checks apart.

## Follow-ups

- `tasks.progress` is written by the daily run (`lib/worker/daily.ts`) and read by nothing. By rule 1 it goes too,
  with that write. Not in #88's scope.
