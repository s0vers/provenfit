# Round 2, Stage 9: Implementation Readiness report

**Target:** `docs/designs/87-prototype-a-turn-as-visible-steps-that-can-resume.md`. The review covered DetailedRange, lines 177-239 ("Implementation plan" to the end), and read lines 1-176 for context.

**Reviewers:**

| Reviewer                       | Standard                          | Status    |
| ------------------------------ | --------------------------------- | --------- |
| `egm-implementation-readiness` | implementation-readiness-standard | completed |
| `egm-codebase-details`         | implementation-readiness-standard | completed |
| `egm-style`                    | persona rules                     | completed |

Each reviewer was spawned directly and ran one round. All three were told about the decisions already settled.

**Totals:** 7 Blockers, 21 Majors and 14 Nits before deduplication. The two code reviewers found the same three Blockers independently.

**Checked in this session:**

- `find_jobs` calls `searchSources` directly (`lib/skills/find-jobs.ts` L6 and L37). It does not go through the `search_jobs` tool.
- There is a single `general` thread (`lib/threads/index.ts` L33).
- `messageLine`'s `latest` flag controls the 1,200-character cut.
- Every server action calls `revalidatePath`.
- `spentToday` (`lib/ai/budget.ts`) sums all of `model_calls` since midnight.
- `package.json` has no TypeScript runner.
- The schedule starts only when `ROLE=worker` (`instrumentation.ts`). The app process does not start it. **CD-M9 is downgraded to a Nit for this reason:** it applies only if the worker is pointed at the prototype database.

## Confirmed accurate

Codebase Details checked these claims and found them correct:

- All of "Today" (L11-19).
- The SDK claims on L13 and L42-44. These match `@ai-sdk/anthropic` 4.0.102: the `display` enum defaults to `omitted` for Opus 4.7 and later, `between_tools` exists, and so does the `thinking-display-updates-2026-08-18` beta.
- 22 callables today.
- `retryReply`, `dropLastReply` and `turnsSpent` exist.
- The `reasoning` column (migration 0008).
- The Sonnet 5.5 price.

## Implementation Readiness (IR)

Verdict: **not ready.**

- **IR-B1 🔴 Blocker (L197, 206): the job-feed recording on `search_jobs` never reaches `find_jobs`.** `find_jobs` calls `searchSources` directly, and `search_jobs` is not a chat tool, so every cell would still read live feeds.
  - Put the replay at `searchSources` in `lib/jobs/sources/index.ts`.
  - Say who writes the recording, its file and format, what it is keyed by, how "present" is detected, and what happens when a query is not in it.
- **IR-B2 🔴 Blocker (L187-188, 217): restoring the dump wipes `model_calls`.** The cap and the L217 check cannot work, and the opening check's spend is not in the prototype database.
  - Choose where spend accumulates across restores, then restate the check against that.
- **IR-B3 🔴 Blocker (L193): a skill's input is not stored, so a skill call cannot be answered from storage.**
  - Say where the name and input go.
  - Say that `answered` is filled from the kept messages, skipping `failed` ones.
  - Say what is returned: `brief(result)` for a skill, and the stored output for a tool.
  - Say whether the 2,000-character cut is accepted.
- **IR-B4 🔴 Blocker (L188-189, 217-218): how the runner drives turns is not stated.**
  - All messages go to the one `general` thread. After a restore it holds the warm-up's conversations, so each conversation sees the others in its history.
  - Server actions call `revalidatePath` and cannot run from a script. Name the entry point, for example `addMessage` + `startTask` + `watchTask`.
  - Rounds are never stored.
  - The ten-turn history conversation is defined nowhere.
- **IR-M1 🟡 Major (L188, 191, 229): a killed process records none of its chat spend.** `record()` runs only at the end or in the catch.
- **IR-M2 🟡 Major (L188, 210): the forced error and the kill have no named hook.** It is not said whether they live in `during` or `execute`, how N is passed in, which process is killed, or what triggers the kill. The files are not in the table.
- **IR-M3 🟡 Major (L186, 204): the opening check's flagship runs in commit 2.** That is before the prototype database, the feeds and the runner exist, so it writes to the user's database and reads live feeds.
  - Split the probe from the cost measurement.
  - Say whether `check.ts` goes through `converse` or raw `streamText`.
- **IR-M4 🟡 Major (L191, 193, 196, 231): the notes plumbing is not designed.**
  - `onReasoning` receives merged, cumulative text.
  - Several tool calls in one round need a rule for which gets the note.
  - Skill rounds need `reasoning` on their result message.
  - `said()` would duplicate every note.
  - `TaskEvent` (tasks.ts L8) carries one merged reasoning string, so showing notes live means changing `tasks.ts`.
- **IR-M5 🟡 Major (L192-193, 196, 208): the `plan` tool contract is not given.**
  - The zod input and output, and the instruction text, are missing.
  - It is not said how calls map to items, including the same tool twice, a failed item, and a re-plan.
  - It is not said whether the checklist is built from stored messages or from live events.
  - There is no `stepLabels` entry.
  - `chatTools` is static. Adding `plan` per call means the size test never counts it. Adding it statically gives it to cells A and C.
- **IR-M6 🟡 Major (L198, 221): the prompt-size test also limits `instructions + list` to under 6,500 characters.** Raise that limit or state the remaining margin.
- **IR-M7 🟡 Major (L193): the resumed transcript.** `latest` is true only for the last message, so a pasted posting (conversation 3) is cut to 1,200 characters on resume. The kept messages count toward the limit of 20 and can push the user's message out of the window.
- **IR-M8 🟡 Major (L194-196, 225-231): the keep option and Continue are under-specified.**
  - It is not said whether Stop's partial text is kept.
  - The SQL for which rows survive is not given.
  - `lastFailure` returns only failed tasks, so the UI has no state that shows Continue.
  - `retryFromHere` guards are not stated.
- **IR-M9 🟡 Major (L187): snapshot mechanics are missing.**
  - How the prototype database is created: `pg_dump` or `TEMPLATE`.
  - Tool paths on Windows.
  - The database name and environment variable.
  - How to drop the database while the app's pool holds connections.
- **IR-M10 🟡 Major (L185-199): the file list contains directories, not files.**
  - Missing: `lib/settings/index.ts` with the key and schema, `lib/jobs/sources/index.ts`, `lib/worker/tasks.ts`, `components/conversation/steps.ts`, the hook locations, and any migration.
- **IR-N1 🟢 Nit:** no unit tests for keep, the seeding of `answered`, or item matching. That is acceptable on a throwaway branch, but say so.
- **IR-N2 🟢 Nit:** the shape of `results.json` is not given.
- **IR-N3 🟢 Nit:** it is not said where the chosen thinking setting lives, how `converse` learns notes are on, or how notes are written in the full-text history.

## Codebase Details (CD)

Verdict: **does not pass yet.** Code to reuse:

- `addMessage(..., result, { reasoning })`
- the `answered` map (seed it rather than adding a second cache)
- `turnsSpent` and `costUsd`
- `lastFailure` and `stopTask`
- `.measure.mjs` for reading settings in a one-off call

Findings:

- **CD-B1 🔴 Blocker (L197, 112, commit 4):** same as IR-B1. In addition:
  - Nothing in the file list writes the recording.
  - The warm-up runs only conversations 1 and 3, so conversation 4's Berlin query is never recorded.
  - Conversation 5's `connect_board` reads a live board (`lib/jobs/boards/connect`).
- **CD-B2 🔴 Blocker (L119, 188, 217):** same as IR-B2. In addition:
  - The warm-up's own spend is inside the dump and must be counted once.
  - The opening check writes to the user's database by default (`lib/db/client.ts` L4). Because `spentToday` sums `model_calls`, that spend counts against the user's daily budget for the unattended search. This contradicts L170.
- **CD-B3 🔴 Blocker (L54, 193):** same as IR-B3. In addition, `shortened()` turns output over 2,000 characters into a **string**. A `fetch_page` answered from storage then returns a cut string where the original call returned `{url, text}`, so both the content and the shape differ.
- **CD-M4 🟡 Major (L183-199):** the file list has no Create or Modify markers and contains directories. Missing: `conversation.tsx` (`toThread`, the alert at L608-620), `steps.ts`, `sources/index.ts`, `tasks.ts`, `schedule.ts`, and `package.json` if a runner is added.
- **CD-M5 🟡 Major (L101-103, 191):** nowhere is given to store rounds. Reaching `stepCountIs(maxRounds)` ends the turn silently. When the last round is a tool call, `written` is empty and `said()` is skipped, so a capped turn cannot be seen.
- **CD-M6 🟡 Major (L58, 191, 193):** most flagship steps are skills, which store result messages, not tool messages. `addMessage` already accepts `reasoning` alongside a result. `converse` never resets `reasoned` at `start-step`, and `said()` stores all of it. Parallel calls and the instruction change are not covered.
- **CD-M7 🟡 Major (L114, 198, 221):** the size test also checks `longest <= 260` and `instructions + list < 6_500`. Today the instructions are about 2.9k characters and the descriptions about 3.5k. A `plan` added only at runtime is invisible to the test. Registering it subjects it to `test/tools.test.ts`, which requires a description longer than 40 characters, and stores each call as a `tool` message through `keep`. State that this is the intended plan message, and what `run` returns.
- **CD-M8 🟡 Major (L54-56, 194-196):**
  - `retryFromHere` must copy `retryReply`'s guards (actions.ts L350-360).
  - `reply()` has no resume-mode parameter.
  - The failed turn's scope is undefined.
  - The window of 20 messages is not addressed.
  - Continue after Stop has no trigger: a cancelled task ends without an error, and `lastFailure` returns failed tasks only.
  - "A failed step says why" needs a per-step failure display, and skills that fail leave no message.
- **CD-M9 🟢 Nit (downgraded, L170, 111-112):** `schedule.ts` runs the daily search and `refreshBoards`, but only under `ROLE=worker`. The concern applies only if the worker is pointed at the prototype database. State that it is not.
- **CD-M10 🟡 Major (L68, 186-188, 205-210):**
  - The scripts import through `@/` and the repo has no TypeScript runner, so one has to be added as a dependency.
  - It is not said whether `run.ts` calls `reply()` in its own process or drives the app.
  - The forced error has no file and no switch.
  - It is not said whether `pg_dump` runs on the host or through `docker compose exec`.
  - The app's pool blocks a drop.
  - The cell setting is reset by each restore.
  - `check.ts` must go through `@ai-sdk/anthropic` so the beta header is sent.
- **CD-M11 🟡 Major (L74-75, 193):** "every message kept" also means removing the limit of 20. Tool output is already cut at 2,000 characters, so "full text" is not quite full.
- **CD-N1 🟢 Nit (L16):** `dropLastReply` keeps the `import_document` card and the `daily_search` card. A keep option must preserve those exceptions.
- **CD-N2 🟢 Nit (L17):** a restart is marked failed only when `runningTask` is next called, so the kill test must call it before running "from here".
- **CD-N3 🟢 Nit (L229):** `turnsSpent` attaches a task's cost to the last agent message in that task's window. After "from here", the failed task's cost may attach to a kept tool message in the middle of the reply.

## Style (SY9)

No Blockers.

- **SY9-M1 🟡 Major (L197):** wrong location. This is the same finding as IR-B1. `(search_jobs)` is a tool name, not a path. Drop "On the branch", since L179 already says so.
- **SY9-M2 🟡 Major (L213, 218, 221):** "Checks for each Done-when line" includes two rows, "The same result" and "The branch still works", that are not Done-when lines.
- **SY9-M3 🟡 Major (L186, 188, 204-210):** the commit order spends money before the cap exists. The check (commit 2) and the warm-up (commit 3) spend, but the cap arrives with the runner in commit 8. No file runs the warm-up conversations, so commit 3 cannot produce a warm dump.
- **SY9 Nits:**
  - L179: "throwaway" and "kept" contradict each other.
  - L186 vs L204: one says the check prints its result, the other says it writes to `results.json`.
  - L191, 193, 207: the text switches between "reasoning" and "notes".
  - L193: the shorthand departs from L54's wording.
  - L199 vs L135: `report.md` is more than numbers.
  - L217: "their total" is ambiguous.
  - L219: the `git status` clause is redundant.
  - L229: `turnsSpent` is a function, so it has no "rows".
  - L235: drop "Elephant-Goldfish review".
