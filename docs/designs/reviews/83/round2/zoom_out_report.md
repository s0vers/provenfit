# Round 2, Stage 5: Initial Zoom Out

**Target:** `docs/designs/83-a-jobs-page-and-one-conversation-per-job.md` (lines 1-314, full file, revised after round 1)

## Reviewer Status

| Reviewer                 | Status    |
| ------------------------ | --------- |
| `egm-zoom-out`           | completed |
| `egm-inventive-catalyst` | completed |

Settled decisions were passed to both reviewers, to be raised only if they break something concrete. Neither reviewer challenged them. The Elephant checked two claims and both hold:

- #82 says `findThread(id)` "returns a general or report chat, or null" and `listThreads()` returns "every general and report chat" (#82 lines 44-45).
- `learn_from_feedback` reranks after every verdict (lib/skills/learn-from-feedback.ts:82).

## Prioritized Findings

### Z1. Job chats cannot be opened, and it is not said whether they are listed - Severity: Blocker

- **Reviewer Lens:** `egm-zoom-out` (Blocker), `egm-inventive-catalyst` (Major, merged)
- **Affected Scope:** Lines 5, 92, 125, 204, 245, 266, 273-274
- **Discrepancy:** #82 limits what can be opened and listed:
  - `findThread` accepts only general and report chats.
  - `app/chat/[id]/page.tsx` calls `notFound()` for any other kind.
  - `listThreads` returns only general and report chats.
  - #82's chat-exists check in server actions rests on `findThread`.

  #83 creates `kind = 'job'` chats, and `discuss` redirects to `/chat/<id>`. Built as written:
  - Discuss lands on not-found.
  - Buttons inside a job chat are refused.
  - Done-when 12 fails.

  Line 5 says "the list of chats a job chat appears in is #82's", but #82's list excludes the kind. The lib/threads row adds only `jobThread` and `jobNote`. The Files list leaves out `app/chat/[id]/page.tsx`, which must show the job header in place of #82's rename field.

  There is also an unstated trade-off. Every button pressed on a page creates the job's chat (lines 57, 60-61, 203), including Not a fit, which makes no model call.
  - If job chats are listed, triaging 50 jobs puts 50 chats in the chat list.
  - If they are not listed, Discuss is the only way back into one.

- **Recommendation:**
  - Add Readers-and-writers rows saying that `findThread`, `listThreads` and the chat-exists check accept `'job'`.
  - Say that `app/chat/[id]/page.tsx` renders `job-header.tsx` with no rename field.
  - Add both files to Files.
  - Decide the listing rule. One option: list a job chat only once it holds a user message. Another: write page-pressed no-model actions such as Not a fit to the job with no chat, using the no-chat task path the plan already adds.
  - Extend Done-when 12: `/chat/<job chat id>` renders, and the chat's listing follows the stated rule.

### Z2. Board closing diffs against a "before" set that `failBoard` wipes - Severity: Major

- **Reviewer Lens:** `egm-inventive-catalyst`
- **Affected Scope:** Lines 133-138, 241, 263, 300
- **Discrepancy:** The rule compares the board's listings before and after, inside `saveBoard`. The plan keeps `failBoard` emptying `board_postings` (lib/jobs/boards/refresh.ts:71-81). After a failed read, the next good read starts from an empty "before". A job dropped between the last good read and that one is never closed, and stays Listed for good. A partial successful read closes live jobs until the next read, and `boards.job_count` already holds the last good count to guard against that.
- **Recommendation:** Reconcile by level, not by edge:
  - On a successful read, close every `jobs` row with that board's external-id prefix that is not in the listing, and clear `closed_at` on every row that is.
  - Skip closing when the count drops below a fraction of the stored `job_count`.
  - The prefix lookup needs a `text_pattern_ops` index or a stored board key.

### Z3. A rerank under the cursor is not rare: the page's own Not a fit triggers one over every job - Severity: Major

- **Reviewer Lens:** `egm-inventive-catalyst`
- **Affected Scope:** Lines 61, 112, 203, 228, 279
- **Discrepancy:** Line 279 accepts duplicate or skipped rows on a mid-scroll rerank as rare. But the `unfit` action runs `learn_from_feedback`, which reranks every time, and `rankJobs()` with no ids ranks every job. So each Not a fit pressed while scrolling the rank sort reshuffles about 5,000 rows under the cursor. That also costs more than Measure first budgets for, since it measures one rerank, not one per press.
- **Recommendation:** Rerank only the neighbours a new verdict can lower: jobs whose likeness to the rejected job is above `rejectedFloor`, found through the HNSW index. Or page the rank sort against a snapshot taken at the first page. Either way, add per-press cost to Measure first.

### Z4. `rankJobs()` grows with every posting ever stored - Severity: Nit

- **Reviewer Lens:** `egm-zoom-out`
- **Affected Scope:** Lines 112, 228, 291
- **Discrepancy:** With trimming deferred, the no-argument rerank covers Older, Closed and Not a fit jobs nobody sees. The 5,000-job budget bounds today's cost, not next year's.
- **Recommendation:** Add a Risks line saying #94's measurement is the trigger, and decide there whether the no-argument call ranks only listed jobs.

### Z5. `closed_at` has three writers with different authority - Severity: Nit

- **Reviewer Lens:** `egm-inventive-catalyst`
- **Affected Scope:** Lines 135-138, 280
- **Discrepancy:** Any later sighting clears a closure that `read_posting` set because the page said closed. A job the board still lists then flips between Closed and Listed.
- **Recommendation:** Record why it closed (`board` or `page`), and let a sighting clear only a closure of the same kind. Or state a precedence.

### Z6. How the Add card finds its task: two in flight, and orphans - Severity: Nit

- **Reviewer Lens:** both (merged)
- **Affected Scope:** Lines 126, 191
- **Discrepancy:** "Finds it by its kind" is ambiguous with two Add tasks running (two tabs, or a second paste). `runningTask` cleans up per chat, so a no-chat task cut off by a restart may never be closed.
- **Recommendation:** One sentence: "the newest running `add_job` task with no chat; a second Add is refused while one runs", and say what closes an orphaned no-chat task.

### Z7. "Busy" refuses a second page press instead of queueing - Severity: Nit

- **Reviewer Lens:** `egm-inventive-catalyst`
- **Affected Scope:** Lines 206, 284
- **Recommendation:** Keep the refusal unless page-driven batches turn out common. A small per-chat queue is the fallback.

### Z8. Two job-lookup modules, and `pinJob` names two things - Severity: Nit

- **Reviewer Lens:** `egm-zoom-out`
- **Affected Scope:** Lines 113-114, 205
- **Recommendation:**
  - Move `findJob` into lib/jobs/job.ts beside `jobById`.
  - Rename the server action (for example `setPinned`), or say it re-exports the lib function.

### Z9. Files list misses components/results/jobs.tsx - Severity: Nit

- **Reviewer Lens:** `egm-zoom-out`
- **Affected Scope:** Line 274
- **Discrepancy:** `ReadPostingCard`, which commit 7 turns into the job row, lives in that file.

### Z10. "The benchmark checklist" is not linked - Severity: Nit

- **Reviewer Lens:** `egm-zoom-out`
- **Affected Scope:** Line 224

### Z11. Board closing is not motivated in Why - Severity: Nit

- **Reviewer Lens:** `egm-zoom-out`
- **Affected Scope:** Lines 9-11
- **Recommendation:** One sentence: the user should not prepare for or apply to jobs that are gone.

### Z12. A few implementation notes sit in Design - Severity: Nit

- **Reviewer Lens:** `egm-zoom-out`
- **Affected Scope:** Lines 188, 197, 274
- **Discrepancy:** The comment rewording, the migrate.ts stop flag and the parsing of board link paths are implementation notes.

## What holds up

- Shelves are derived at read time from stored facts, so changing the age limit rewrites nothing.
- One SQL condition serves `/jobs`, `topMatches` and the daily run.
- Moving rank and review to the job removes the duplication at its source.
- The plan reuses `setupNote`, `untrusted`, `boardFromLink`, `samePage`, Next `redirects`, the nullable `tasks.thread_id` and the existing `closed_at`.
- Speculative work is deferred, and the one performance claim has a measured budget.
