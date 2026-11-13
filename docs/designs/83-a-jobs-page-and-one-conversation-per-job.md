# A Jobs page, and one conversation per job

GitHub issue: s0vers/provenfit#83. Part of a series #82 to #88, built one after another in that order.

Depends on: [#82](82-hold-several-conversations-each-named-from-what-it.md), for many chats, each at `/chat/<id>`, and server actions that take a chat id. Nothing else from #82 is assumed. #82's chat paths accept only general and report chats, so #83 widens each to accept `job`: `findThread`, `listThreads`, `app/chat/[id]/page.tsx`, and the action helper's check that a chat exists. Job chats are listed like any other chat.

## Why

Jobs are reachable a search at a time, and as the top five per search in the Today panel. Nothing lists every job found, and there is no place to talk about one job in depth. Every posting a source returns is stored and never pruned, and none of it can be browsed.

The user wants to see every job found, add a job by pasting a link or its text on the Jobs page or in a chat, discuss and prepare each job in a chat of its own, and have old jobs leave the list by themselves.

## Words

- A **posting** is one listing from one source. A **job** is one stored posting, one row in `jobs` with its own id. The same role on two sources is two jobs (see [Not doing](#not-doing)).
- A **search** is a reason a job was found, nothing more. A job found by two searches is still one job.
- A **company board** is a Greenhouse, Lever or Ashby board, or a company's own careers page. A **feed** is one of the five public boards (Remotive, Himalayas, Jobicy, Remote OK, Arbeitnow).
- **Proven**, **open** and **missing** describe a requirement, as in [ARCHITECTURE.md](../../ARCHITECTURE.md#domain). They are never used for a list state.
- A review is **stale** when the facts it cites, or the facts that could prove what it left open, changed after it was written.
- The **proof strip** and the **job row** are as in [DESIGN.md](../../DESIGN.md#signature-components). The job chat's header is the one in [`design/mockup-chat-first.html`](../../design/mockup-chat-first.html).

## What the user sees

### The Jobs page

- A **Jobs** entry in the rail, under Chat, opens `/jobs`. It lists jobs, not search results. Each job has one row, whichever searches found it, and a job outlives every search that found it.
- Filters, all in one bar:
  - **Show**: Listed (the default), Older, Closed, or Not a fit.
  - **Search**: any one search.
  - **Stage**: any stage, or none.
  - **Proof**: all proven, not all proven (any open or missing), or not reviewed.
  - **Source**: a feed, a company board such as "Stripe (Greenhouse)", or Added by you.
  - **Remote**, **Salary stated**, and **Posted within** a week, two weeks or a month.
- Sort by rank (the default) or by date.
- A row shows the title, company, place, proof strip, stage, and the searches that found it. It opens in place with the same detail as the job's page. That is the review, what was written for it, the stage, and a button for every next step.

### Which jobs are listed

Each job sits on exactly one shelf. The first rule that applies decides it.

| Shelf     | When                                                                             |
| --------- | -------------------------------------------------------------------------------- |
| Not a fit | The user said it is not a fit                                                    |
| Listed    | The user pinned it, or it has an application (something written, or a stage set) |
| Closed    | Its company board stopped listing it, or its page says it is closed              |
| Older     | Its date is further back than the age limit                                      |
| Listed    | Otherwise                                                                        |

- A job's date is the date the posting states, or the day it was first seen when it states none. A date in the future counts as the day it was first seen.
- The age limit is 21 days unless the user changes it in Settings, or by asking in a chat. A change applies on the next load.
- **Pin** keeps a job listed whatever its age. A job the user added is pinned when it is added.
- A pinned or applied job that closes stays listed, marked Closed.
- Today's job cards and the daily run's reviews draw only from listed jobs, so the daily run does not spend on old postings.

### One chat per job

- **Discuss** sits with a job's buttons wherever a job appears: Today, cards in a chat, `/jobs`, and the job's page. It opens the job's chat, making it the first time. It is the only button that leaves the page. It is hidden inside that chat.
- The job chat is named "Title at Company", or the title alone when the company is empty. No model renames it, and the user cannot either, since its header shows the job and not a chat name. The header keeps #82's Chats button, New chat and Delete; deleting a job chat means the next Discuss makes a new one. The header follows the mockup. It holds the title, company and place, the proof strip, the proven count, and the stage.
- In the job chat, "write my resume", "prep me" and "why is this ranked low" are answered without asking which job.
- A button on a page (`/jobs`, the job's page, Today) runs in the job's chat and the user stays where they are. The row shows the work running and then its result. Pressed inside a chat, a button runs in that chat, as today.
- **Not a fit** on a page records the verdict at once, with no reason and no model, in the job's chat, and the row moves to the Not a fit shelf. A reason can be given in the job's chat. Inside a chat, Not a fit is said to the agent, as today, so it can ask why.
- The job whose chat is open is outlined in Today, as in the mockup. The morning report's job rows open in place like every other job row.
- A job's page is `/jobs/<jobId>`. An old `/jobs/<search>/<jobId>` address redirects to it. Its back link goes to Jobs.
- Applications stays the pipeline grouped by stage, built from the same row.

### Adding a job

- An **Add a job** card tops `/jobs`. It takes one link or one posting's text. It runs as a task, shows its step and cost while it reads and reviews, and then shows the job's row, reviewed, with its cost. The user stays on the page. The new job is pinned and marked Added by you.
- A link or a posting pasted in a chat is added the same way. The reply's card is the same job row, with Discuss and every button, and the job is on `/jobs` too. The chat carries on where it is.
- A link Provenfit already has adds nothing and spends nothing. The card shows the stored job's row, with when and by what it was found ("Found 3 Nov by Frontend engineer"). Pasted text is matched when it is the same text.

## Design

### A job is addressed by its id

Pages, server actions, skill and tool input, and PDF addresses all name a job by its id alone. A search is only a reason the job was found. Rank, its note, the review, the application and "Not a fit" are the job's, because none of them depends on the search. `rankMatches` reads no search criteria, and `reviewPosting` takes only the posting and the facts.

### Data

`jobs` gains:

| Column                                                                                   | Holds                                                                               |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `rank real not null default 0`, `note text`                                              | The rank and why it moved, moved from `matches`                                     |
| `review jsonb`, `reviewed_at timestamptz`, `review_stale boolean not null default false` | The one review, moved from `matches`                                                |
| `posted_at timestamptz not null`                                                         | The job's date, as defined above, for the age rule, the date sort and Posted within |
| `pinned_at timestamptz`                                                                  | Pin                                                                                 |

- `matches` keeps only `search_id`, `job_id` and `created_at`. A row says this search found this job.
- `applications.match_id` becomes `applications.job_id`, unique, cascading from `jobs`.
- `feedback.subject_kind` `'match'` becomes `'job'`, with `subject_id` the job id.
- `threads.kind` `'match'`, which nothing creates, becomes `'job'`, with `subject_id` the job id. `unique (kind, subject_id)` gives one chat per job, whatever type #82 leaves the column.
- `jobs.closed_at` is written for the first time (see [Closing](#closing)).
- An Added by you job is one with `source = 'pasted'`, which `read_posting` already writes, so it needs no column.
- Each column and index below is added in the commit that first reads it (see [Commits](#commits-in-order)). Four indexes. `jobs (rank desc, id desc)` and `jobs (posted_at desc, id desc)` serve the two sorts, `matches (job_id)` the search filter, and `feedback (subject_kind, subject_id)` the Not a fit checks.
- A setting `jobAgeLimitDays`, a whole number from 1 to 365, read as 21 when unset.

### The migrations

It runs as six migrations, each in the commit that needs it, numbered after #82's. In order:

1. **Rank and review.** Add the `jobs` columns. Each job takes the review, `reviewed_at` and stale mark of its most recently reviewed match, and the rank and note of its best-ranked one. `posted_at` is the posting's `postedAt` when it starts with a date and is not after `first_seen_at`, otherwise `first_seen_at`. Drop `rank`, `note`, `review`, `reviewed_at` and `stale` from `matches`.
2. **Applications.** Add `applications.job_id`. Where a job has several applications, one row is kept. It takes the stage and `updated_at` of the most recently updated, each document kind with its `claim_check` and `ats_result` entries from the newest row that has that kind, the newest interview prep, and stale when any merged row was stale. Delete the rest, make `job_id` not null and unique, drop `match_id`.
3. **Feedback.** Rekey `'match'` feedback to its job. Where a job has two "unfit" verdicts, keep the newest, point any learning at it, and delete the other. Replace the check with `('job', 'fact', 'line')`.
4. **The old search.** Add `jobs.pinned_at` and pin every `pasted` job, so no added job ages out once it has no search. Then delete the "Added by you" search when its criteria list no sources. Its jobs' reviews and applications already sit on the jobs, so the cascade through `matches` removes only membership.
5. **Thread kind.** Replace the `threads.kind` check with the kinds #82 leaves, `match` renamed to `job`. It is dropped and added again, as 0009 does for boards.
6. **Task result.** Add `tasks.result jsonb`, for the Add card's task (see [Adding](#adding)).

### Readers and writers

| Where                                               | Change                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| lib/jobs/matches.ts                                 | `rankMatches(searchId)` and `rankAllSearches()` become `rankJobs(jobIds?)`, which ranks the given jobs, or every job once. The rejected-likeness join reads `'job'` feedback. `topMatches(searchId)` reads rank from `jobs`, membership from `matches`, and only listed jobs                      |
| lib/jobs/review.ts                                  | `saveReview(jobId, review)`, `findReview(jobId)`, `currentReview(jobId)`. `matchDetail` is replaced by `jobById`                                                                                                                                                                                  |
| lib/jobs/job.ts (new)                               | `jobById`, `jobNote`, `findJobByLink`, `pinJob`                                                                                                                                                                                                                                                   |
| lib/jobs/list.ts (new)                              | `listJobs` and the shelf rule as one SQL condition, shared with `topMatches` and the daily run                                                                                                                                                                                                    |
| lib/jobs/save.ts                                    | `savePostings` writes `posted_at` and clears `closed_at` on a sighting. `markClosed(jobId)` for `read_posting`                                                                                                                                                                                    |
| lib/jobs/searches.ts                                | `deleteSearch` removes only membership. `searchTotals` counts reviews on `jobs`                                                                                                                                                                                                                   |
| lib/jobs/boards/refresh.ts                          | `saveBoard` closes and reopens jobs (see [Closing](#closing))                                                                                                                                                                                                                                     |
| lib/applications/index.ts                           | Every function takes `jobId` alone. `listApplications` drops `search`                                                                                                                                                                                                                             |
| lib/learning/feedback.ts                            | `rejectJob(jobId, reason)`. `keptRate` counts jobs                                                                                                                                                                                                                                                |
| lib/learning/questions.ts                           | `refreshQuestions` counts distinct jobs. Stale marking writes `jobs.review_stale`                                                                                                                                                                                                                 |
| lib/skills/*                                        | Every job skill takes `jobId` without `search`. These are review_job, build_resume, build_cv, write_cover_letter, ats_check, interview_prep, track_application, learn_from_feedback. `read_posting` loses its `search` input and files into no search. `reevaluate` and the daily run read `jobs` |
| lib/skills/results.ts, brief.ts                     | `search` leaves the review, document and read-posting results. `dailySearchResult.reviewed` gains `jobId`                                                                                                                                                                                         |
| lib/tools/make-pdf.ts, lib/applications/document.ts | `make_pdf` and `pdfPath(jobId, kind)` drop the search                                                                                                                                                                                                                                             |
| lib/threads                                         | `jobThread(jobId)` finds or makes the job's chat. `reply` adds `jobNote` for a job chat                                                                                                                                                                                                           |
| lib/worker/tasks.ts                                 | `startTask` accepts no chat, for the Add card's task                                                                                                                                                                                                                                              |
| app/actions.ts                                      | See [Server actions](#server-actions)                                                                                                                                                                                                                                                             |
| app/api/documents/route.ts                          | Reads `jobId` and `kind`. A `search` parameter in an old link is ignored, so the link still opens                                                                                                                                                                                                 |
| e2e/seed.sql, test/*                                | Seed rank, review and application on the job                                                                                                                                                                                                                                                      |

Stored chat cards keep a `search` field the new result shapes do not have. `z.object` drops unknown keys when a card is read, so they still render, and their PDF links are built from `jobId`.

### Closing

- A successful board read compares the board's listings before and after, inside `saveBoard`'s transaction. A job whose `companies` external id (`system:slug:job_id`) is no longer listed gets `closed_at`. One listed again has it cleared.
- A failed read closes nothing. `failBoard` still empties the board's listings, but it never touches `jobs`. A successful read with no listings also closes nothing, since it cannot be told from a broken board.
- `read_posting` already reads whether a page says the posting is closed. It now saves that as `closed_at`.
- Any later sighting through `savePostings` clears `closed_at`.

### Listing

```ts
type Shelf = "listed" | "older" | "closed" | "unfit"

type JobFilters = {
  shelf: Shelf
  searchId?: string
  stage?: Stage | "none"
  proof?: "all_proven" | "some_open" | "not_reviewed"
  /** A feed's id, "pasted", or a company board as "board:<system>:<slug>". */
  source?: string
  remote?: boolean
  salaryStated?: boolean
  postedWithinDays?: 7 | 14 | 30
  sort: "rank" | "date"
}

type JobCursor = { sort: "rank"; rank: number; id: string } | { sort: "date"; postedAt: string; id: string }

type JobListRow = {
  jobId: string
  title: string
  company: string
  location: string
  url: string
  /** "Remotive", "Stripe (Greenhouse)" or "Added by you". */
  sourceLabel: string
  rank: number
  note: string | null
  proof: Status[] | null
  stage: Stage | null
  searches: string[]
  postedAt: string
  firstSeenAt: string
  closed: boolean
  pinned: boolean
}

listJobs(filters: JobFilters, after: JobCursor | null, limit: number): Promise<{ rows: JobListRow[]; next: JobCursor | null }>
```

- Remote and salary read `posting->>'remote'` and `posting->>'salary'`, which every source writes.
- A company board's label joins `boards` on the prefix of the external id.
- `jobById(jobId)` returns the job and posting, its searches, rank and note, review and `review_stale`, stage, documents written, prep, application stale, pinned, the shelf, and the id of its chat if it has one. The job page, the row opened in place and the job chat header all render from it.

### Adding

- `findJobByLink(link)` runs before any page is read. A hosted board link is mapped through `boardFromLink`, with the job id at the end of its path, to the `companies` external id. Any other link is compared, as given and as `samePage` leaves it, with stored `jobs.url`. `read_posting` stores links in the `samePage` form from now on.
- Pasted text is already stored under a hash of the trimmed text, so the same text pasted twice is found.
- `read_posting` pins the job it stores. An added job is ranked at once with `rankJobs([jobId])` and has no match rows. It appears in no search's Today cards.
- On `/jobs`, `addJob` starts a task of kind `add_job` that reports into no chat. It runs `read_posting` and then `review_job`. A task with no chat writes no message, so it needs its own result channel:
  - Migration 6 adds `tasks.result jsonb`. The task writes `{ jobId }` there when it ends, and `TaskEvent` gains `{ type: "result"; jobId }`, sent as soon as `read_posting` has stored the job.
  - `runningTaskOfKind('add_job')` finds a running Add task with the same rule as `runningTask`: a row this process does not hold was cut off by a restart and is closed as failed.
  - The card follows the task through `/api/tasks/<id>`. After a reload it reads the last `add_job` task: its `result`, its `error`, and its cost as the sum of `model_calls` with that task id.
  - A failed Add shows its error on the card with Try again. One Add runs at a time; pressing Add while one runs answers busy.
- In a chat, the model calls `read_posting` as today. Its card becomes the job row.

### The job chat

- `reply` reads the chat's kind. For a job chat it adds `jobNote(jobId)` to what goes beside the facts, as `setupNote` does, so the instructions and tool list stay the same and stay cached.
- `jobNote` holds the job's id, title, company, place, rank and its note, the review summary, its proven and open requirements, the documents written, and the stage. It adds the first 2,000 characters of the posting, wrapped by `untrusted`, with the rule for untrusted text beside the block. The comment in lib/ai/untrusted.ts that says the rule goes in the instructions is changed to say it goes beside the block.
- The note says "This chat is about the job above. Use its id when the user means this job." The model passes the id like any other input. A job skill's input schema is the same in every chat, so no per-chat schema reaches the tool list. A wrong or made-up id fails `z.uuid()` or `findJob` and says so.

### Server actions

- `loadJob(jobId)` returns `jobById`.
- `doWithJob(action, jobId, chatId?)` runs in the chat it was pressed in, or in the job's chat when pressed on a page, and returns the task id. It never redirects. `doWithJobFromPage` is deleted. The actions gain `unfit`, which runs `learn_from_feedback` with no reason.
- `discuss(jobId)` finds or makes the job's chat and redirects to `/chat/<id>`.
- `pinJob(jobId, pinned)`, `addJob(form)` and `moveApplication(jobId, form)`.
- A job's chat already running a task refuses a second button press with the usual "busy" message, on the row that asked.

### Routing

`app/jobs/[search]/[jobId]` is deleted and `app/jobs/[jobId]/page.tsx` added, so no two slug names share a level. The old addresses redirect from `next.config.ts`, which Next checks before the filesystem ([redirects](../../node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/redirects.md)):

```ts
redirects: async () => [
  { source: "/jobs/:search/:jobId([0-9a-f-]{36})", destination: "/jobs/:jobId", permanent: true },
]
```

### Settings

`jobAgeLimitDays` is edited on the Settings page and through `save_settings`, which gains the field. Its description stays within `test/prompt-size.test.ts`. No skill or tool is added, so the 22-callable cap holds.

## Measure first

Following the benchmark checklist, before changing anything:

- Seed 5,000 jobs across three searches, with a few hundred in two searches, about a third reviewed, 50 applications, 200 "Not a fit", and jobs from 30 company boards.
- On trunk, measure the Chat page's server response with the Today panel, and the time `rankAllSearches` takes, on that seed.
- The change passes when `/jobs` (first page, a filtered page, and the tenth page) answers no slower than trunk's Chat page, the Chat page is no slower than on trunk, and `rankJobs` over every job is no slower than `rankAllSearches`. Each is measured the same way, interleaved with trunk.

## Done when

Each line names the check that proves it.

1. Paging over the 5,000-job seed shows no job twice and skips none, every filter returns only matching rows, and both sorts hold across a page boundary. (test/jobs-list.test.ts)
2. `/jobs` and `rankJobs` meet the budgets in [Measure first](#measure-first). (Measured and written in the PR.)
3. The migrations keep each job's newest review and stage, take every document kind, rekey "Not a fit", and leave the Added by you jobs with their reviews and applications. (test/migrate.test.ts, migrating a database seeded in the old shape)
4. A job found by two searches has one row, one review paid once, one application and one chat. (test/jobs-list.test.ts, test/review.test.ts, test/applications.test.ts, test/threads.test.ts)
5. "Not a fit" said once removes the job from every search's Today cards and from the daily run's reviews. (test/learning.test.ts)
6. Deleting a search keeps its jobs, their reviews, applications and chats, and the jobs stay on `/jobs`. (test/jobs-list.test.ts)
7. A job added with no search is listed, ranked, reviewed and written for. (test/read-posting.test.ts, test/write.test.ts)
8. A successful board read that drops a job closes it, a later read that lists it reopens it, and a failed read or an empty read closes nothing. (test/boards.test.ts)
9. `read_posting` on a page that says the posting is closed saves `closed_at`. (test/read-posting.test.ts)
10. A job dated past the age limit is under Older, a pinned job or one with an application is listed, and changing the limit moves jobs on the next load. (test/jobs-list.test.ts)
11. Adding a link on `/jobs` gives one reviewed job at the top of the card. Pasting a link already stored, on `/jobs` or in a chat, shows the stored job and records no model call. (test/read-posting.test.ts, e2e)
12. Discuss twice on one job opens the same chat, and `/chat/<job chat id>` renders it. The job chat's header shows the job, and `jobNote` names the job's id. In an eval, "write my resume" in a job chat calls `build_resume` with that job and asks nothing back. (test/threads.test.ts, evals/)
13. No job skill, tool or server action takes a search to find a job. (A test over the skill and tool registries that no input with `jobId` has `search`.)
14. A button on `/jobs` runs in the job's chat and the page stays. Only Discuss navigates. (e2e)
15. `/jobs/<search>/<jobId>` answers 308 to `/jobs/<jobId>`. (e2e)
16. Morning report rows stored after this change open in place. Reports stored before it render as plain rows. (test/skills.test.ts, e2e)
17. ARCHITECTURE.md (Domain for Match, Application, Feedback and Thread; Data; Behaviour, including that a task may report into no chat, as the Add card's does; Success for the Kept rate) and DESIGN.md (rail, job row, job chat header, Today) are updated in the same commits.
18. e2e covers the list, its filters and shelves, Add a job, Discuss, the job chat header and a button pressed on a page. Shots are checked in light and dark.

## Implementation plan

### Commits, in order

Each commit passes its tests and builds the image before the next starts.

1. **Rank and review each job once.** Migration 1, which backfills `posted_at`; `savePostings` writes it from this commit on, so no insert fails. Every reader of the dropped `matches` columns changes here too, `listApplications`, `topMatches`, `matchDetail` and `addMatches` included. `rankJobs`, the review functions, stale marking, questions, `reevaluate`, the daily run, `pick_jobs`, `find_jobs`, `read_posting`'s ranking, `keptRate` reading reviews from `jobs`, `searchTotals`, e2e/seed.sql. ARCHITECTURE.md Domain (Match) and Data (`jobs`, `matches`). Done-when 4 (review part).
2. **Keep one application per job.** Migration 2. lib/applications, the writers, `ats_check`, `interview_prep`, `track_application`, `make_pdf`, `pdfPath`, the documents route, `listApplications`. Data (`applications`). Done-when 3 (applications), 4 (application part).
3. **Say Not a fit about a job, not a search.** Migration 3. `rejectJob`, `keptRate`, `topMatches`, the daily run, the rejected-likeness join. Domain (Feedback), Success (Kept rate). Done-when 5.
4. **Address a job by its id alone.** Job skill and tool inputs drop `search`. Result shapes drop it. `read_posting` files into no search. Migration 4. Server actions, `jobPath(jobId)`, `jobById`, `app/jobs/[jobId]/page.tsx`, the redirect, the Applications page. Page buttons keep #82's behaviour until commit 8. Done-when 3, 6, 7, 13, 15.
5. **Close a company board's jobs when it stops listing them.** `saveBoard`, `savePostings`, `markClosed`. Behaviour (Sources). Done-when 8, 9.
6. **List every job on a Jobs page.** lib/jobs/list.ts, the Listed shelf wired into `topMatches` and the daily run (with a test that an Older job leaves Today), the two sort indexes (added here, where they are first read), the rail entry and icon, `/jobs` with filters and shelves, `jobAgeLimitDays` in lib/settings, the Settings page and `save_settings`, Pin. DESIGN.md (rail, job row). Done-when 1, 2, 10.
7. **Add a job from the Jobs page.** `findJobByLink`, `addJob`, the `add_job` task with migration 6's `tasks.result`, the `result` event, `runningTaskOfKind`, the card, `read_posting`'s card as the job row. Behaviour (Job intake, Replies). Done-when 11.
8. **Give each job its own chat.** Migration 5, #82's four chat paths widened to accept `job`, `jobThread`, `discuss`, Discuss on every row, the job chat header, `jobNote`, buttons running in the job's chat without leaving, Not a fit on a page, the Today outline. Domain (Thread), Behaviour (In the conversation first). DESIGN.md (job chat header, Today). Done-when 12, 14.
9. **Open morning report rows in place.** `jobId` in `dailySearchResult.reviewed` and its producer, components/results/daily.tsx. Done-when 16.

Done-when 17 and 18 are checked on every commit that touches the screens or the design.

### Files

- New: lib/jobs/job.ts, lib/jobs/list.ts, app/jobs/page.tsx, app/jobs/[jobId]/page.tsx, components/jobs/add-job.tsx, components/jobs/filters.tsx, components/conversation/job-header.tsx, test/jobs-list.test.ts, and six files in lib/db/migrations with their entries in lib/db/migrations/index.ts.
- Changed: the files in [Readers and writers](#readers-and-writers), next.config.ts, components/shell/rail.tsx (`Destination` and the list), components/icons, components/shell/today.tsx, components/results/job-row.tsx (`MatchRow` becomes `JobRow`, taking a job id), components/results/job-actions.tsx, components/results/job-path.ts, components/results/daily.tsx, components/results/index.tsx, app/applications/page.tsx, app/settings/page.tsx, lib/settings/index.ts, lib/tools/save-settings.ts, lib/ai/untrusted.ts (its comment), lib/db/migrate.ts (stop after a given migration, for the migration test), test/migrate.test.ts (the migration count), test/read-posting.test.ts (no "Added by you" search), test/learning.test.ts, test/applications.test.ts, e2e/screens.spec.ts.
- Deleted: app/jobs/[search]/[jobId]/page.tsx.

### Edge cases

- A rerank between two page loads can move a job across the cursor, so it shows twice or not at all on that scroll. The list reloads from the top when the user changes a filter, and a rank changes only after facts, feedback or learnings change.
- A pasted link to a closed posting is stored, pinned and closed, so it is listed with the Closed mark.
- A job that is pinned and later marked Not a fit is on the Not a fit shelf. Unpinning is not needed to undo it.
- A user search named "Added by you" with sources is not deleted by migration 4.
- A job chat whose job has no company is named by its title alone.
- Pressing a button on a job whose chat is busy says so on the row and starts nothing.
- A job with no searches shows no search on its row and matches no search filter.

## Not doing

Each is drafted as a follow-up in [followups/83.md](followups/83.md).

- **Trimming old jobs** (s0vers/provenfit#94). It breaks `embedding not null`, the HNSW index, ranking and links in old chats, and nobody has measured the storage it would save.
- **One row for the same role on two sources** (`same_as`, s0vers/provenfit#93). The 0.95 likeness was measured across companies, and one company's postings share boilerplate, so Senior and Staff, or one title in two cities, would merge. It needs its own rules for which job owns the chat, review and stage.
- **Closing feed jobs unseen for 14 days** (s0vers/provenfit#92). Remote OK and Jobicy are queried by tag and Himalayas by title, so a paused or deleted search, or a machine off for two weeks, would close live jobs.
- **A New mark for jobs found since the last visit** (s0vers/provenfit#95). The date sort and Posted within show recent jobs without a per-visit setting.
- **Adding several links at once** (s0vers/provenfit#96). It spends with no cap and no estimate first, and needs a rule for partial failure.
- **Rank per search.** Nothing in ranking reads the search, so a per-search rank would only repeat the same number. It has no follow-up.

## Risks

- A board API that answers successfully with part of its list closes live jobs. The next full read reopens them, and an empty read closes nothing.
- The age rule hides a posting that arrives with an old date. It is one filter away under Older, and an added job is pinned.
- The Kept rate's value changes once, since a job in two searches now counts once.
- Dropping `search` from the job skills' inputs changes the tool list once, so the provider's prompt cache is rebuilt once.
- `jobNote` adds to every round in a job chat. The 2,000 characters of posting are about 500 tokens (an estimate, not measured).

## Before building

This plan went through two Elephant-Goldfish review rounds, the last one by agreement. Round 2's blockers are fixed in this text. Its majors (A4 to A16 in `docs/designs/reviews/83/round2/consolidated_review_report.md`) were settled before the first commit, as below. Where a rule here differs from the text above, this section wins.

### Round 2, settled

**A4. Buttons that call no model are direct.** Not a fit, Move back, Pin and a stage move (I applied included) write to the job at once through their own server actions, and make no chat and no message. Not a fit calls `rejectJob(jobId, null)` and then `rankJobs()`. Only buttons that call a model run in the job's chat, and make it the first time. `jobNote` says when the job is marked Not a fit, so a reason can still be given in its chat. A model button pressed on a page follows `/api/tasks/<id>` on the row and reloads `loadJob` when it ends.

| Button                                                    | On a page             | In a chat              |
| --------------------------------------------------------- | --------------------- | ---------------------- |
| Review, Review again, Resume, Cover letter, CV, ATS, Prep | model, in job's chat  | model, in that chat    |
| I applied                                                 | direct (`setStage`)   | skill, in that chat    |
| Not a fit                                                 | direct, no reason     | said to the agent      |
| Move back (Not a fit shelf only)                          | direct                | direct                 |
| Pin                                                       | direct                | direct                 |
| Discuss                                                   | navigates to job chat | hidden in its own chat |

**A5. Board closing reconciles against `jobs`, for hosted boards only.** On each successful, non-empty read of a Greenhouse, Lever or Ashby board, inside `saveBoard`'s transaction, `jobs` from that board (`source = 'companies'` and `external_id` starting `system:slug:`, matched with `like` and `%` and `_` escaped) that are not listed get `closed_at`, and those listed have it cleared. This needs no "before" set, so a drop while the board was failing still closes on the next good read. A careers-page job (system `site`) is never closed by absence, only when `read_posting` says its page is closed. `board_postings` holds what each board lists now: one row per listing, replaced on every read.

**A6. Older reads `first_seen_at`.** A job is Older when it was first seen further back than the age limit. `posted_at` still drives the date sort and Posted within. A company board's long-open roles therefore stay Listed when the board is first connected.

**A7. Listed and Today.** An application keeps a job Listed in any stage except `rejected`. Today's cards and the daily run's reviews take jobs that are Listed and not closed.

**A8. A duplicate paste spends nothing.** Pasted text is looked up as `('pasted', hash)` before `readHeader` runs. A link is looked up under both keys: as `('pasted', samePage(link))` and stored `url`, and, for a hosted board's posting link, as `('companies', 'system:slug:id')`. The job id is the path segment after the slug (Lever and Ashby, with a trailing `/apply` or `/application` dropped), the segment after `/jobs/` (Greenhouse), or the `token` or `gh_jid` parameter of a Greenhouse embed link. A hit is pinned and returned, and `addJob` skips `review_job` for it. The card shows the stored job's row whatever its shelf, so a Not a fit job shows with its mark and Move back. Done-when 11 reads "records no `read_posting` or `review_job` model call".

**A9. Files touched by dropping `search`.** Beyond the table above: components/conversation/conversation.tsx (`writtenFile`, `plain`), components/results/review.tsx, document.tsx, jobs.tsx, components/searches/delete-search.tsx, app/searches/page.tsx, lib/threads/reply.ts (the instructions), lib/threads/index.ts (the label regex), lib/threads/working-on.ts, every job skill's description, evals/chat.eval.ts, and the tests that name a search for a job (actions, applications, documents, find-pick, learning, read-posting, review, skills, threads, worker, write). The chat instructions lose "and the search name" in the three places they say it; review_job, the writers and the rest say "Takes the jobId from pick_jobs or read_posting." The age limit adds `jobAgeLimitDays` to `app/forms.ts`, `components/settings/forms.tsx` and an action in `app/actions.ts`.

**A10. Old cards keep rendering.** `jobId` on `dailySearchResult.reviewed` is optional, and `daily.tsx` draws a row without one as the plain row it is today. Old `search` fields are dropped by `z.object` on read.

**A11. Safe, testable migrations.** Migration 3 deletes `'match'` feedback whose match is gone before rekeying, and when it merges two verdicts on one job it keeps the newest with `coalesce(newest.reason, older.reason)`. `migrate` takes an optional pool and the id of the last migration to apply; test/migrate.test.ts creates `provenfit_test_migrate` beside `provenfit_test`, migrates it to 0011, seeds the old shape, migrates the rest and checks the result. The migration count becomes 17. The setup step for a first search opens again for a user whose only search was "Added by you": that search looked nowhere, and the step is raised at most once (`setupRaised`), so it is left to do so. README.md gains a line to back up the database with `pg_dump` before upgrading across these migrations. Risk "jobNote adds to every round" already wraps the posting with `untrusted`.

**A12. The page.** `/jobs` reads its filters from the address (`?show=older&search=<id>&stage=applied&proof=all_proven&source=remotive&remote=1&salary=1&within=7&sort=date`), so a filter is a link and a reload keeps it. The page server-renders the first 50 rows. "More" calls the server action `loadJobs(filters, after)`, which parses both with zod, and the client skips a job id it already shows. The Search options are `listSearches()`, and the Source options are the feeds, "Added by you", and the boards that have jobs (`select distinct` over the external id prefix joined to `boards`). `JobRow` takes one prop, `job: JobRowData` (`jobId`, `title`, `company`, `location`, `proof`, `note`, and optional `stage`, `searches`, `sourceLabel`, `closed`, `pinned`, `unfit`), which every caller builds from what it has. Today learns the open chat's job from `ChatScreen`, which passes the job chat's `subject_id`; `SendContext` carries the same id, so `JobActions` hides Discuss in that job's own chat. The row shows Closed and Not a fit as badges, Added by you as its source label, the date as "Posted 3 Nov", and Pin as a toggle button.

**A13. Move back.** A row on the Not a fit shelf has Move back. It deletes the job's `unfit` feedback (a learning made from it keeps its text and loses only the link, `on delete set null`) and runs `rankJobs()`.

**A14. Cost per press, and the measure.** Measure first adds one Not a fit press on the 5,000-job seed, budgeted at 1.5 s. Measured, `rankJobs()` over every job took 9.9 s (trunk's `rankAllSearches`, 9.6 s): 5.8 s comparing each job with each turned-down one and 2.9 s rewriting every row with its vector index. Reading the turned-down postings once, working out each distance once and leaving unchanged rows alone brought it to 3.6 s, which still misses the press budget. Ranking only Listed jobs would still miss on a larger list and leave the other shelves stale, so a press ranks again only the jobs it can move (`rankAround`): those more than 0.80 alike to the job, the floor below which a rejection moves nothing. That is exact, as a test shows against a full rerank. Each number is the median of 15 runs, interleaved with trunk, and passes within 10%. The seed and the measuring script live in the shared notes folder for this series, not in the repo, since nothing in the app calls them. A job moved across the cursor by a rerank mid-scroll may be skipped once; that is accepted.

**A15, A16, nits.** The shelf table's last row reads "Otherwise". The Proof filter's middle value is "not all proven" (any open or missing). Each Not doing bullet carries its issue number, and Rank per search has none. `findJob` moves to `lib/jobs/job.ts`; the Pin server action is `setPinned`. A job found by two searches is outlined once in Today, under its first search. A careers-page board's label is "Company (careers page)". Posted within applies on every shelf.

## Follow-ups

Split out during the Elephant-Goldfish review, each its own issue:

- s0vers/provenfit#92: Close feed jobs that are no longer listed
- s0vers/provenfit#93: One row for the same role on two sources
- s0vers/provenfit#94: Trim jobs nobody will look at again
- s0vers/provenfit#95: Mark jobs found since the last visit
- s0vers/provenfit#96: Add several links at once
