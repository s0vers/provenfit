# Consolidated review, round 2: #83 A Jobs page, and one conversation per job

**Target:** `docs/designs/83-a-jobs-page-and-one-conversation-per-job.md` (314 lines, revised after round 1)

**Run:** EGM review with the consolidated (uninterrupted) preset, one round per stage. It is review only: no findings were resolved and the design doc is unchanged.

**Split:** The doc has an "Implementation plan" header at line 253. The build-level detail starts at `## Design`, so the split was kept there: FeatureRange 1-71, DetailedRange 72-314.

**Settled decisions** were passed to every reviewer, to be raised only on a concrete break:

- The job owns rank, review, application and Not a fit.
- Five features are deferred to follow-ups #92 to #96.
- Jobs past the age limit move to an Older shelf.
- Keep is renamed Pin.
- Not a fit pressed on a page asks for no reason.
- The Add card's task reports into no chat.
- Job chats are never renamed.

Only one finding raises a settled decision: A4, on the age shelf, with the break it causes.

**Goldfish context:**

- The #82 plan, `followups/83.md`, AGENTS.md, ARCHITECTURE.md, DESIGN.md and the mockup.
- The Next redirects doc.
- The code under `lib/`, `app/`, `components/`, `test/`, `e2e/` and `evals/`.
- Stage 6 read the document alone.

## Stage status

| Stage                      | Reviewers                                         | Status    | Report                                                                   |
| -------------------------- | ------------------------------------------------- | --------- | ------------------------------------------------------------------------ |
| 5 Initial Zoom Out         | zoom-out, inventive-catalyst                      | completed | [zoom_out_report.md](zoom_out_report.md)                                 |
| 6 Comprehension            | comprehension                                     | completed | [comprehension_report.md](comprehension_report.md)                       |
| 7 Critic                   | design, structural, style                         | completed | [critic_report.md](critic_report.md)                                     |
| 8 Intermediate Zoom Out    | zoom-out                                          | completed | [intermediate_zoom_out_report.md](intermediate_zoom_out_report.md)       |
| 9 Implementation Readiness | implementation-readiness, codebase-details, style | completed | [implementation_readiness_report.md](implementation_readiness_report.md) |

Every reviewer ran. The codebase-details reviewer stopped on a usage limit and was resumed from where it stopped.

The Elephant spot-checked every load-bearing code claim, and all of them held:

- `findThread` and `listThreads` in #82
- the rerank after feedback
- board dates
- the 40-link cap on careers pages
- `topMatches`'s closed filter
- `doWithJob`'s provider and busy checks
- the job insert without `posted_at`
- dropped cards
- `writtenFile`
- the setup step

## Verdict

**Not ready to build, but much closer.** Round 1's structural problem is gone. The job now owns its data, the speculative work moved to follow-ups, and the plan has the sections it lacked. Every reviewer agreed the core decisions hold.

What remains falls into three groups:

1. **One dependency gap that blocks the main flow.** #82 locks job chats out of the chat page.
2. **Commit order that does not build.** It leaves columns and readers out of step.
3. **A handful of mechanisms named but not designed.** These are the Add card's result, board closing, the row's task state, and Not a fit taken off the chat path.

Stage 8 showed that most of the later mitigations collapse into three simple rules (A3, A4, A5 below).

## Action items

### 🔴 Blockers

**A1. Let job chats through #82's chat paths.**

- **Lines:** 5, 58, 92, 125, 204, 245, 266, 273-274
- **What breaks:** Under #82, `findThread`, `listThreads`, `app/chat/[id]/page.tsx` and the action helper's chat-exists check accept only general and report chats. As a result:
  - Discuss leads to a 404.
  - A button pressed in a job chat answers "That chat was deleted."
  - Job chats are never listed.
- **Fix:**
  - Line 5 names these four paths and says #83 widens each to accept `job`.
  - Add them to the readers-and-writers table, the Files list and commit 8.
  - The job header keeps #82's Chats button, New chat and Delete, and drops only the rename. Deleting a job chat means the next Discuss makes a new one.
  - List job chats like any other chat. A4 keeps triage from flooding the list.
  - Extend Done-when 12 so `/chat/<job chat id>` must render.
- **Raw findings:** Z1, K1, K7, K12, R1, N-A.

**A2. Make every commit build.**

- **Lines:** 86, 102, 112-116, 203, 259-266
- **What breaks:**
  - `posted_at not null`, with no default, lands in commit 1. Nothing writes it until commit 5, so every job insert fails in commits 1 to 4.
  - Commit 1 drops `matches` columns that these still read: `listApplications` (commit 2), `topMatches` (commit 3, though `pick_jobs` uses it in commit 1), `matchDetail` (commit 6) and `addMatches`.
  - Commit 4 claims Done-when 6 and 7 and renders the job page from `jobById`, but `jobById` arrives in commit 6.
  - Commit 4 routes page buttons to a job chat that exists only from commit 8.
  - No commit wires the Listed shelf into `topMatches` and the daily run.
  - `pinned_at` and the indexes arrive before anything reads them, which breaks "Earn every addition".
- **Fix:**
  - Write `posted_at` in commit 1, or give it a default.
  - List every reader of the dropped columns in commit 1.
  - Move `jobById` to commit 4, or move Done-when 6 and 7 to commit 6.
  - Keep page buttons as #82 leaves them until commit 8.
  - Wire the shelf into `topMatches` and the daily run in commit 6, with a test for spec line 53.
  - Add each column and each index in the commit that first reads it.
- **Raw findings:** R2, R4, K17, C7, C9, N-H.

**A3. Give the Add card's task a result channel.**

- **Lines:** 68, 126, 191, 265
- **What breaks:** A task with no chat writes no message. `TaskEvent` has no result, `tasks` has no result column, cost and failure are keyed by chat, and `runningTask` searches only by chat. The card cannot learn which job it added or what it cost, during the run or after a reload.
- **Fix:** Name each of these:
  - the channel, either a `result` event carrying `jobId` or a column in a new migration;
  - the task kind, such as `add_job`;
  - the lookup function, including `runningTask`'s check that this process still holds the task;
  - the per-task cost query;
  - the failure display;
  - one Add at a time;
  - cleanup after a restart.
- **Raw findings:** R3, Z6, K20, Stage 8 Nit.

### 🟡 Major

**A4. Buttons that call no model are plain server actions, not chat tasks.**

- **Lines:** 57, 60-61, 203, 206, 284
- **What breaks:** `unfit` runs through `doWithJob`. That path refuses before a model is connected and refuses while the job's chat is busy. It also writes a user message and creates a chat, so triaging 50 jobs makes 50 chats. With no reason, `learn_from_feedback` makes no model call at all.
- **Fix:**
  - Not a fit, Pin and the stage move write to the job directly. Not a fit calls `rejectJob(jobId, null)`, then reranks.
  - Only buttons that call a model run in the job's chat, and create it.
  - `jobNote` mentions the verdict, so a reason can still be given in the chat.
  - List the row's buttons once, each marked "model, in chat" or "direct".
  - For model buttons pressed on a page, the row follows `/api/tasks/<id>` and reloads `loadJob` on `end`.
- **Raw findings:** C3, C6, K18, R10, N-B, Z7 (cut).

**A5. Board closing: reconcile against `jobs`, and only for the hosted APIs.**

- **Lines:** 17, 45, 133-138, 241, 263, 300
- **What breaks:**
  - `failBoard` wipes the "before" set, so jobs dropped while a board was failing never close.
  - A careers-page read "succeeds" after reading at most 40 links and skipping failed pages, so its jobs close and reopen day to day.
- **Fix:**
  - On each successful read of a Greenhouse, Lever or Ashby board:
    - set `closed_at` where the board's `system:slug:` prefix is no longer listed;
    - clear it where it is listed;
    - skip this when the read is empty;
    - use `LIKE` with `%` and `_` escaped.
  - A careers-page job closes only when `read_posting` says the page is closed.
  - Cut the job-count threshold, the new index, N-consecutive-misses and the closure-reason column.
  - Add one sentence on what `board_postings` is.
  - Add a failed read followed by a drop to Done-when 8.
- **Raw findings:** Z2, Z5, K3, C5, R7, N-C.

**A6. Age by `first_seen_at`.**

- **Lines:** 46, 49, 86, 301
- **The settled decision this breaks:** the age shelf, as written. Greenhouse, Lever and Ashby report the original publish date, so connecting a company sends most of its live, long-open roles straight to Older. They then never appear in Today or the daily review.
- **Fix:**
  - The Older rule reads `first_seen_at`, which by the plan's own definition is never earlier than `posted_at`.
  - `posted_at` still drives the date sort and the Posted within filter.
  - This removes Risk 301 for every source and needs no special case.
- **Raw findings:** K2, N-D.

**A7. Tighten what keeps a job Listed, and what Today and the daily run take.**

- **Lines:** 44, 52, 53
- **Fix:**
  - An application keeps a job Listed in any stage except `rejected`. Today a rejected job can only be cleared by Not a fit, which also lowers the rank of similar postings.
  - Today and the daily run take jobs that are Listed and not closed. Today's `topMatches` already filters closed jobs, so leaving this out is a regression.
  - Add both to Done-when 5 and 10.
- **Raw findings:** K4, K5, N-E, N-F.

**A8. Duplicate paste: find before spending, and pin what is found.**

- **Lines:** 68, 70, 188-191, Done-when 11
- **What breaks:**
  - The same text pasted twice still pays for `readHeader` before the hash check runs.
  - A hosted-board link pasted twice is stored under `pasted`, which `findJobByLink` does not search.
  - Greenhouse embed links carry the job id in `?gh_jid=`/`token`, and Lever links can end in `/apply`. Neither has the id at the end of the path.
  - `samePage` takes a `URL`, not a string.
  - `addJob` always runs `review_job`.
  - Done-when 11's "no model call" cannot hold in a chat.
- **Fix:**
  - Look up `('pasted', hash)` before `readHeader`.
  - Check both keys for links, and define how each system's job id is extracted.
  - On a hit, pin the stored job and skip `review_job`.
  - Say what the card shows for a job on the Not a fit shelf.
  - Reword Done-when 11 to "no `read_posting` or `review_job` model call".
- **Raw findings:** K8, K19, R14, N-J.

**A9. Name every file that dropping `search` touches.**

- **Lines:** 122-129, 273-275
- **What is missing from the list:**
  - `conversation.tsx`. Its `writtenFile` returns null without `search`, so every written document loses its PDF attachment.
  - `review.tsx`. Its buttons need `search`.
  - `document.tsx` and `jobs.tsx`.
  - `delete-search.tsx`. Its confirmation would become false.
  - `app/searches/page.tsx`.
  - The chat instructions in `reply.ts:28-36`, which tell the model to pass a search.
  - The skill descriptions.
  - `evals/chat.eval.ts`.
  - `working-on.ts`.
  - The test files that the `test/*` glob hides.
  - The settings form, schema and action for the age limit.
- **Fix:**
  - Name each file.
  - Give the new chat-instruction wording, kept inside `prompt-size.test.ts`.
- **Raw findings:** R5, R15.

**A10. Keep old cards rendering.**

- **Lines:** 123, 131, 249
- **What breaks:** `messagesIn` drops any card that fails to parse. A required `jobId` on `dailySearchResult.reviewed`, or any new required result field, would therefore erase stored cards instead of rendering them plainly.
- **Fix:** Make new result fields optional, and have `daily.tsx` render a row without a `jobId` as a plain row.
- **Raw findings:** R6.

**A11. Make the migrations safe and testable.**

- **Lines:** 103-106, 236, 274, 298-304
- **What breaks:**
  - Migration 3 aborts on orphan `'match'` feedback, which `deleteSearch` leaves behind because `subject_id` has no foreign key.
  - Keeping only the newest verdict can lose a reason that the Memory page shows.
  - The migration test cannot see the old schema, because every test file migrates to the latest in `beforeAll` through a module-level pool.
  - Migration 4 reopens the "first search" setup step for a user whose only search was "Added by you".
- **Fix:**
  - Delete orphans.
  - Carry the reason forward with coalesce.
  - Specify a second database or schema, a client parameter on `migrate`, and the new migration count.
  - Decide what to do about the setup step.
  - Add a Risks line pointing to `pg_dump` in README.md before migrations 2 to 4.
  - Cross-reference the existing `untrusted` mitigation from Risk 304.
- **Raw findings:** R8, R9, R16, K15.

**A12. Specify the `/jobs` page, the row and the Today outline.**

- **Lines:** 35, 57, 62, 140-185, 192, 200-206
- **What is unspecified:**
  - The page size, `loadJobs(filters, after)`, how filters are encoded in the URL, and the queries behind the Source and Search options.
  - The `JobRow` prop type across its five data shapes.
  - How the open chat's job id reaches Today and `JobActions`, for example `SendContext` plus `usePathname()`.
  - The row's Closed, Added by you and pinned marks, the Pin control, and the date.
- **Fix:** specify each of these in the plan.
- **Raw findings:** R11, R12, R13, K9.

**A13. Add a Not a fit undo.**

- **Lines:** 61, 281
- **What breaks:** One click changes ranking and hides the job, and line 281 assumes an undo that does not exist.
- **Fix:**
  - Add a **Move back** button on Not a fit rows. It deletes the verdict and runs `rankJobs([jobId])`. A page verdict has no reason, so there is no learning to remove.
  - If even that is too much, delete line 281's implication.
- **Raw findings:** K6, N-I.

**A14. Bound the rerank cost per press, and make Measure first testable.**

- **Lines:** 112, 224-228, 235, 279
- **What breaks:**
  - Each Not a fit press reranks every job, with nearest-neighbour subqueries, and shuffles the rank sort mid-scroll.
  - "No slower than" has no tolerance.
  - The seed is vague, and the checklist is not linked.
- **Fix:**
  - Add "one Not a fit press" to Measure first. If it misses the budget, `rankJobs()` with no ids ranks only Listed jobs.
  - The client skips any `jobId` it has already shown, and the edge-case line says the remaining skip is accepted.
  - State the statistic and tolerance, the exact seed counts and the location of the seed script.
  - Cut the HNSW-neighbour rerank and the snapshot paging.
- **Raw findings:** Z3, Z4, R17, C8, N-G.

**A15. Fix the spec's language where it blocks understanding.**

- **Lines:** 5, 9, 15-19, 28-33, 39-47, 52, 149
- **Fix:**
  - **Line 5:** list each dependency on #82, see A1, and drop "Nothing else is assumed".
  - **The Why:** "none of it can be browsed as one list", plus one sentence on why closing board jobs belongs in this plan.
  - **A short "Today" paragraph:** what a match holds now, that applications and feedback hang off it, and the "Added by you" search.
  - **Links instead of glosses:** link daily run, morning report, Today and task to ARCHITECTURE.md and DESIGN.md. Gloss only "facts".
  - **Shelves:** add a Words entry for "shelf". Write "a board stopped showing it", "job with an application" and "Closed mark".
  - **Proof filter:** "all proven", "not all proven" (any open or missing), "not reviewed".
- **Raw findings:** K10, K11, K12, K13, C1, C2, C4, C11, C12, R19, Z11.

**A16. Make Not doing and Follow-ups agree.**

- **Lines:** 289-314
- **Fix:**
  - Put the issue number on each Not doing bullet.
  - Say Rank per search has no follow-up.
  - Use the same names in both lists.
  - Name `jobs.last_seen_at` in #92, so that work adds no column.
- **Raw findings:** K16, R18, Stage 8 Nit.

### 🟢 Nits

**A17.** Single owners and clear names:

- Put `findJob` in `lib/jobs/job.ts` beside `jobById`.
- Rename the `pinJob` server action, for example to `setPinned`.
- Add `components/results/jobs.tsx` to Files.

(Z8, Z9)

**A18.** Format and links:

- "Words" vs #82's "Terms".
- One style for issue references.
- Replace the `node_modules` link with a code path or the public docs.
- Give Done-when 17 and 18 a check each.
- Make the shelf table's duplicate "Listed" row read "Otherwise".
- Move lines 62-64 out of "One chat per job".

(K23, K24, K25)

**A19.** Wording passes from Stage 7 and Stage 9, the precision list in R20, and the implementation notes inside Design. (K26, R20, Z12)

**A20.** Smaller behaviour gaps:

- A job found by two searches is outlined twice in Today.
- The source label for a careers-page board.
- "Posted within a month" does nothing on the Listed shelf.
- The duplicate card for an "Added by you" job.
- The pre-change report caveat on line 62.
- The Add card before a model is connected, and when a page cannot be read.

(K21, K22, C10, C13, K20)

### Cut on review

These were cut on review:

- K14: alternatives copied into Not doing. The reasons already sit beside the choices.
- Z7: queueing page presses.
- Z1's "list once it holds a user message". Every press writes one.
- Z2's count threshold and new index.
- K3's consecutive-miss rule.
- Z5's closure-reason column.
- K6's learning removal.
- K8's review on paste.
- Bolding every shelf name.

The reasons are in [intermediate_zoom_out_report.md](intermediate_zoom_out_report.md).

## Traceability matrix

| Action | Raw findings                                       |
| ------ | -------------------------------------------------- |
| A1     | Z1, K1, K7, K12, R1, N-A                           |
| A2     | R2, R4, K17, C7, C9, N-H                           |
| A3     | R3, Z6, K20                                        |
| A4     | C3, C6, K18, R10, N-B                              |
| A5     | Z2, Z5, K3, C5, R7, N-C                            |
| A6     | K2, N-D                                            |
| A7     | K4, K5, N-E, N-F                                   |
| A8     | K8, K19, R14, N-J                                  |
| A9     | R5, R15                                            |
| A10    | R6                                                 |
| A11    | R8, R9, R16, K15                                   |
| A12    | R11, R12, R13, K9                                  |
| A13    | K6, N-I                                            |
| A14    | Z3, Z4, R17, C8, N-G                               |
| A15    | K10, K11, K12, K13, C1, C2, C4, C11, C12, R19, Z11 |
| A16    | K16, R18                                           |
| A17    | Z8, Z9                                             |
| A18    | K23, K24, K25                                      |
| A19    | K26, R20, Z12                                      |
| A20    | K21, K22, C10, C13                                 |

## Round-1 Blockers and Majors: where they stand

| Round 1                                                              | Status              | Evidence in the revised doc / what is left                                                                                                                                                                              |
| -------------------------------------------------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1 🔴 Who owns rank, review, application, Not a fit                  | **Resolved**        | Job owns all four (76-96). There is a migration for each, and a readers table. What is left is sequencing (round-2 A2), not ownership.                                                                                  |
| A2 🔴 Removing "Added by you" cascade-deletes data                   | **Resolved**        | Migration 4 runs after the data has moved (105). New side effect: it reopens the setup step (round-2 A11).                                                                                                              |
| A3 🔴 Keyset index cannot be built                                   | **Resolved**        | Rank lives on `jobs`. There are two indexes and typed cursors (95, 142-180). Page size and the load action are still missing (round-2 A12).                                                                             |
| A4 🟡 Cut ageing/trimming, cross-source grouping, feed closure       | **Resolved**        | All moved to Not doing and #92-#96. The age shelf stays, and it has its own break with board dates (round-2 A6).                                                                                                        |
| A5 🟡 Board closure fires on failed reads, no reopen                 | **Partly resolved** | A failed or empty read closes nothing, and seeing the job again reopens it (135-138). The before/after diff still loses state after `failBoard`, and careers pages still close by absence (round-2 A5).                 |
| A6 🟡 Deleting a search deletes chats                                | **Resolved**        | `deleteSearch` removes only membership (117). Done-when 6.                                                                                                                                                              |
| A7 🟡 How the job chat hands the job to skills                       | **Partly resolved** | `jobNote` carries the id and schemas stay fixed (194-198). The chat instructions and skill descriptions still tell the model to pass a search (round-2 A9).                                                             |
| A8 🟡 Page buttons should not navigate                               | **Partly resolved** | Only Discuss navigates (57, 60). Buttons that call no model still go through chat tasks (round-2 A4), and they have no target between commits 4 and 8 (round-2 A2).                                                     |
| A9 🟡 Add card: one link, dedupe by normalised address               | **Partly resolved** | One link or one text (68). `findJobByLink` uses `samePage` and `boardFromLink` (188). Still open: the result channel (round-2 A3), the model call on duplicate text, and the missed hosted-link duplicate (round-2 A8). |
| A10 🟡 Routing for `/jobs/<jobId>` and redirect                      | **Resolved**        | The old route is deleted, the redirect lives in `next.config.ts` (208-216), and `pdfPath(jobId, kind)` (124). Reviewers confirmed the redirect returns 308.                                                             |
| A11 🟡 Morning-report rows need job ids                              | **Partly resolved** | `jobId` was added (123, Done-when 16), but it must be optional or old reports lose their cards (round-2 A10).                                                                                                           |
| A12 🟡 Missing Not doing, Risks, Measure first                       | **Partly resolved** | All three sections exist. Measure first has no tolerance (round-2 A14). Risks leaves out migration backup (round-2 A11). Not doing and Follow-ups disagree (round-2 A16).                                               |
| A13 🟡 Spec text inconsistent (filters, default list, "open", terms) | **Partly resolved** | One filter bar, a shelf table with first-match order, and a Words section. Still open: the Proof filter misses "missing", "listed/listing" carries several meanings, and line 5 is wrong (round-2 A15).                 |
| A14 🟡 File list, commit order, tests per Done-when                  | **Partly resolved** | Commits, files and a test per line exist (253-275). Commits 1 to 4 do not build (round-2 A2), globs hide files (round-2 A9), and the migration test cannot run (round-2 A11).                                           |
| A15 🟡 Comprehension: what #82 provides, mockup link                 | **Partly resolved** | The mockup and DESIGN.md are linked (20). The #82 summary was added but is wrong: it misses that #82 shuts job chats out (round-2 A1).                                                                                  |

**Tally:** 3 of 3 round-1 Blockers resolved. Of the 12 round-1 Majors, 3 are resolved and 9 partly resolved. None is still fully open. Three new Blockers came up, all at the level of the build: A1, A2 and A3.

## What holds up

- Every reviewer accepted the job-owns-everything model, and the code confirms it. `rankMatches` and `reviewPosting` read no search.
- The shelves are computed when read, from stored facts, through one SQL condition shared by `/jobs`, Today and the daily run.
- The plan reuses what exists: `setupNote`, `untrusted`, `boardFromLink`, `samePage`, Next redirects, the nullable `tasks.thread_id`, `closed_at`, and the 0009 constraint pattern.
- The tool list stays the same in every chat, so the prompt cache holds. The callable cap is exactly 22.
- The deferred work is real deferral, with a reason for each item.
