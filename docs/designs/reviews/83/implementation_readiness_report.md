# Stage 9: Implementation Readiness Test

**Target:** `docs/designs/83-a-jobs-page-and-one-conversation-per-job.md` (DetailedRange, lines 49-93: Design and Done when). The document has no "Implementation Plan" header; the split was taken at `## Design`.

## Reviewer Status

| Reviewer                       | Standard                          | Status    |
| ------------------------------ | --------------------------------- | --------- |
| `egm-implementation-readiness` | implementation-readiness-standard | completed |
| `egm-codebase-details`         | implementation-readiness-standard | completed |
| `egm-style`                    | none                              | completed |

Verdict of both technical reviewers: **not ready to implement.** The Elephant spot-checked: `dailySearchResult.reviewed` has no job id (lib/skills/results.ts:179-181); the "Added by you" search is `ownSearch` in read-posting.ts:22; `matches.stale` is written by lib/learning/questions.ts:41, 55.

## Prioritized Findings

### R1. Where a review is stored contradicts itself - Severity: Blocker

- **Reviewer Lens:** all three (also Z1, C1, K4)
- **Affected Scope:** Lines 60, 71
- **Discrepancy:** Line 60 moves reviews to the job yet says `review_job` uses the search to find where to store it; line 71 returns "the review from the best-ranked search". `matches.review`, `reviewed_at` and `stale` (lib/jobs/review.ts:25-53) have no stated new home.
- **Recommendation:** State the schema exactly (e.g. `jobs.review jsonb`, `jobs.reviewed_at`, `jobs.review_stale`), what happens to the `matches` columns, the migration SQL that keeps the newest per job, the new signatures of `saveReview`, `currentReview`, `findReview`, and what marks a job's review stale. Reword line 71 to "the job's review".

### R2. Every reader and writer of `matches.review` and `matches.stale` is affected and none is listed - Severity: Blocker

- **Reviewer Lens:** `egm-codebase-details`
- **Affected Scope:** Line 60
- **Discrepancy:** Affected: lib/learning/questions.ts:12-23 (`refreshQuestions` counts `distinct m.id`, so a job in two searches counts twice) and :39-61 (stale marking); lib/skills/reevaluate.ts:36-41, 60; lib/learning/feedback.ts:32-41 (`keptRate`); lib/jobs/matches.ts:120-121 (`topMatches`); lib/applications/index.ts:142-143; lib/skills/daily-search.ts:16-24 (`m.review is null`); lib/skills/interview-prep.ts:113; e2e/seed.sql:35-45.
- **Recommendation:** List each with its new query; move `stale` with the newest review in the migration.

### R3. Applications stay keyed on `match_id` while the job becomes the unit - Severity: Blocker

- **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details` (also Z2, K5)
- **Affected Scope:** Lines 60, 71, 78, 83, 88
- **Discrepancy:** `applications.match_id` is unique with cascade (0001-initial.ts:80); `saveDocument`, `setStage`, `savePrep`, `findDocument`, `currentDocument` all take `(searchId, jobId)` (lib/applications/index.ts:18-180). Two stages and two resume sets per job are possible; an added job with no match cannot have an application; line 78's "best-ranked search" would split one job's documents across rows as ranks change.
- **Recommendation:** Decide: key applications on `job_id` with a merge rule (which stage wins, how documents combine), updating lib/applications and app/api/documents/route.ts; or state they stay per match and which match a job-chat skill writes to.

### R4. Removing the "Added by you" search cascade-deletes added jobs' data - Severity: Blocker

- **Reviewer Lens:** `egm-codebase-details` (with readiness B2)
- **Affected Scope:** Line 61
- **Discrepancy:** `matches.search_id` and `applications.match_id` cascade (0001-initial.ts:68, 80). Deleting the search deletes every added job's match, review, application, documents and prep; the plan moves only reviews. Old chat cards hold `search: "Added by you"` (results.ts:109-111), and their PDF links resolve through `findSearch` (app/api/documents/route.ts:28-31), so they will 404.
- **Recommendation:** Give the migration order: set `added_by_user`, move reviews and applications, then delete the search. Say what happens to stored PDF links and to `read_posting`'s optional `search` input.

### R5. Whether an added job has match rows contradicts itself - Severity: Blocker

- **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details` (also Z1, K5)
- **Affected Scope:** Lines 61, 66, 70
- **Discrepancy:** "Need no search" implies no match rows; "ranked against every search" implies rows in every search, since rank exists only on `matches`. Rows in every search put the job in every search's `topMatches` (components/shell/today.tsx:40-47) and daily review queue; no rows leave `listJobs` nothing to rank by. `readPostingResult.search` (results.ts:111) and its use in `brief` (lib/skills/brief.ts:59) are unaddressed.
- **Recommendation:** Pick one model (e.g. job-level rank) and give the new input and result shapes.

### R6. The keyset index cannot be built as written - Severity: Blocker

- **Reviewer Lens:** all three (also Z8)
- **Affected Scope:** Lines 65, 70, 82
- **Discrepancy:** "rank desc, first seen desc, id" spans `matches.rank` and `jobs.first_seen_at`/`jobs.id`; "best rank across searches" is an aggregate no index serves. Sort by date needs a second key and cursor shape.
- **Recommendation:** Put the list's rank on `jobs` (or a denormalised `jobs.best_rank` maintained by `rankMatches`); give the index DDL for both sorts and the cursor type for each.

### R7. "Not a fit in every search" has no data change - Severity: Major

- **Reviewer Lens:** both technical reviewers
- **Affected Scope:** Lines 59, 65, 78
- **Discrepancy:** Feedback is `subject_kind 'match'` (check constraint 0001-initial.ts:104); queries at matches.ts:69-73, 124-125, daily-search.ts:20-21, feedback.ts:35-37 depend on it; `learn_from_feedback` requires `search` (learn-from-feedback.ts:63-77). Line 78 drops the job id from the message, but the button also appears on Today, `/jobs` and cards in general chats (job-actions.tsx:41, 69), where no job context exists.
- **Recommendation:** Specify `subject_kind 'job'` and its migration, list the queries, and say what the button sends outside a job chat.

### R8. How the job chat passes the job to skills is unspecified - Severity: Major

- **Reviewer Lens:** both technical reviewers
- **Affected Scope:** Lines 76-78
- **Discrepancy:** Every job skill's zod input requires `search` and `jobId` (e.g. review-job.ts:134-138); `reply()` passes model input straight to `runSkill` (lib/threads/reply.ts:205-215). Optional fields filled from the thread, or fields removed from the schema the model sees, change the tool list and so the prompt cache line 77 protects. The summary builder's file and placement are unnamed.
- **Recommendation:** Name the mechanism (e.g. `SkillContext.job` set when `thread.kind = 'job'`, schemas `.optional()`, resolved in `defineSkill`) and the summary builder's signature.

### R9. Board closure has no algorithm and would fire on failed reads - Severity: Major

- **Reviewer Lens:** both technical reviewers (also Z7, K7)
- **Affected Scope:** Lines 55, 84
- **Discrepancy:** `saveBoard` replaces `board_postings` and never touches `jobs` (refresh.ts:32-68); board jobs are `source 'companies'`, `external_id system:slug:job_id` (sources/companies.ts:86-87); `failBoard` deletes all listings on error.
- **Recommendation:** Diff inside `saveBoard`'s transaction on that external_id prefix, only on a successful read; clear `closed_at` on reappearance; add "a failed board read closes nothing" to Done when.

### R10. Feed closure: trigger, source set and edge cases unstated - Severity: Major

- **Reviewer Lens:** both technical reviewers (also Z6, K7)
- **Affected Scope:** Lines 56, 84
- **Discrepancy:** `last_seen_at` moves only when a search returns the posting (save.ts:27-32); non-daily searches are skipped unattended (daily-search.ts:36-38). Where the check runs, which sources are feeds (presumably arbeitnow, himalayas, jobicy, remoteok, remotive; lib/jobs/sources/index.ts:11), the all-searches-paused case and reopening are unstated.
- **Recommendation:** Name the sources, the function and caller, exempt jobs whose searches did not run, state reopening. (Stage 8 recommends cutting this rule.)

### R11. Trimming conflicts with NOT NULL columns and ranking - Severity: Major

- **Reviewer Lens:** both technical reviewers (also Z3, K12)
- **Affected Scope:** Lines 64, 90
- **Discrepancy:** `jobs.embedding vector(768) not null`, `jobs.posting jsonb not null` (0001-initial.ts:57-58); the description is inside `posting` (save.ts:54); `rankMatches` and the rejected-likeness join read `j.embedding`. No `trimmed_at` marker or predicate; the 90-day clock and "untouched" are undefined.
- **Recommendation:** Give the migration, column, predicate and the queries that must skip trimmed rows. (Stage 8 recommends cutting trimming.)

### R12. Near-duplicate grouping: threshold inverted from its source, and no computation, backfill or listing rule - Severity: Major

- **Reviewer Lens:** both technical reviewers (also Z4, K8)
- **Affected Scope:** Lines 31, 58, 85
- **Discrepancy:** `rejectedFull = 0.95` (matches.ts:25-28) is the full-strength point of a penalty measured across different companies; matches.ts:68 excludes same-company comparisons because of shared boilerplate. Embedded text includes title, company and description start (save.ts:8-14), so "same company and ≥ 0.95" risks merging different roles. No near-duplicate check exists today, contrary to line 31. When `same_as` is set, backfill, "same company" matching, which member's data the row shows, how both links are returned, and what happens when the head closes are all unstated.
- **Recommendation:** Require normalised title equality too; test that two roles at one company stay separate; name when grouping runs and the backfill; define the `listJobs` row with `links` and `searches`. (Stage 8 recommends deferring grouping.)

### R13. Pasted links will not match jobs already stored from a board - Severity: Major

- **Reviewer Lens:** `egm-codebase-details` (also Z4, K8)
- **Affected Scope:** Lines 31, 87
- **Discrepancy:** `read_posting` stores `source 'pasted'` with `external_id` = final URL minus fragment (read-posting.ts:77, 136); a board copy has another source, id and often URL form. `samePage` (lib/jobs/boards/site.ts:20-27) and `boardFromLink` (lib/jobs/boards/find.ts:21) already normalise and parse hosted-board links.
- **Recommendation:** Look up `jobs.url` normalised via `samePage` across all sources, and map hosted-board links through `boardFromLink`.

### R14. The redirect route collides with the new route in Next.js - Severity: Major

- **Reviewer Lens:** `egm-codebase-details` (also K19)
- **Affected Scope:** Line 24 (and 86)
- **Discrepancy:** `app/jobs/[search]/[jobId]` and `app/jobs/[jobId]` use different slug names at the same level, which Next.js rejects. AGENTS.md warns this Next version differs from the usual.
- **Recommendation:** Name the approach (one slug name, e.g. `app/jobs/[jobId]/[legacy]`, or a redirect in config) after checking `node_modules/next/dist/docs/`.

### R15. The morning report has no job ids, so its rows cannot open - Severity: Major

- **Reviewer Lens:** `egm-codebase-details` (verified)
- **Affected Scope:** Line 23 (spec), Design omits it
- **Discrepancy:** `dailySearchResult.reviewed` holds title, company and proof only (results.ts:179-181); components/results/daily.tsx renders plain rows.
- **Recommendation:** Add `jobId` to the schema and producer (daily-search.ts:50-54); say how stored reports without it render.

### R16. `listJobs` and `jobById` types are undefined - Severity: Major

- **Reviewer Lens:** `egm-implementation-readiness`
- **Affected Scope:** Lines 70-72
- **Discrepancy:** No filter, cursor or row type; how "proven or open", "salary stated", "remote" and the posting date (`posting->>'postedAt'`) are read; how "Stripe (Greenhouse)" is derived (parse `external_id` or join `boards`); a source entry for pasted jobs; the action replacing `loadJob` (actions.ts:147); `job-row.tsx` moving from `(search, jobId)` to `jobId`.
- **Recommendation:** Write the TypeScript types and name the action and component changes.

### R17. Deleting a search vs "being worked on" - Severity: Major

- **Reviewer Lens:** `egm-implementation-readiness` (also Z5, C7)
- **Affected Scope:** Line 66
- **Discrepancy:** `deleteSearch` cascades matches and applications (verified); line 66 also deletes job chats, though a chat makes a job "being worked on". Whether a search-less job stays listed, and whether the confirmation names what is lost, are unstated.
- **Recommendation:** State both and name the functions in lib/jobs/searches.ts and lib/threads that change.

### R18. No file list, phasing or concrete test cases - Severity: Major

- **Reviewer Lens:** both technical reviewers
- **Affected Scope:** Lines 49-93
- **Discrepancy:** About 8 tables and 15 modules change under a one-change-per-commit rule, with no file list or commit order. Implied but unnamed: a migration after #82's (with the `threads.kind` check dropped and re-added, as 0009-site-boards.ts:8-10 does), its entry in lib/db/migrations/index.ts, app/jobs/page.tsx, app/jobs/[jobId]/page.tsx, components/shell/rail.tsx (`Destination` union :16, list :20-26), components/results/job-path.ts, lib/settings/index.ts (`definitions` :19-68), lib/worker/daily.ts, lib/jobs/boards/refresh.ts, lib/skills/results.ts, e2e/seed.sql. test/read-posting.test.ts:62, 78 assert `search: "Added by you"` and must change.
- **Recommendation:** A short ordered list of files and commits (schema, reviews, applications, `listJobs`, UI), and one test name per Done-when line.

### R19. Done-when line 82: "correctly" is untestable and the budget has no measurement step - Severity: Major

- **Reviewer Lens:** `egm-style` (Major), both technical reviewers (Nit) (also C18, K22)
- **Affected Scope:** Line 82
- **Recommendation:** Replace "correctly" with checks (no job twice or skipped across pages; each filter returns only matching rows; both sorts hold across a page boundary) and add a "Measure first" section like #82's naming what is measured (server response for `/jobs`, first page and a filtered page).

### R20. Done-when misses tests for the paths the plan creates - Severity: Nit

- **Reviewer Lens:** `egm-codebase-details` (also Z13)
- **Affected Scope:** Lines 82-92
- **Discrepancy:** No test for "Not a fit" across searches, the migration keeping the newest review, search deletion removing orphaned chats, the New mark clearing, or `read_posting` writing `closed_at`.

### R21. The New mark predicate and write timing - Severity: Nit

- **Reviewer Lens:** `egm-implementation-readiness` (also C9)
- **Affected Scope:** Line 62
- **Recommendation:** `first_seen_at > jobsSeenAt`, written by a server action after load, not during render.

### R22. `threads.kind` check needs a drop-and-re-add; rename the unused `match` - Severity: Nit

- **Reviewer Lens:** both technical reviewers (also Z9)
- **Affected Scope:** Line 53
- **Discrepancy:** The check is a literal list (0001-initial.ts:123). `unique (kind, subject_id)` holds only while `subject_id` stays a uuid; #82 line 25 stores a report date as a subject, so confirm #82 does not change the column's type.

### R23. `untrusted` rule placement contradicts its doc comment; posting length unstated - Severity: Nit

- **Reviewer Lens:** `egm-codebase-details`
- **Affected Scope:** Line 77
- **Discrepancy:** lib/ai/untrusted.ts:16 says the rule goes "in the instructions". The plan's placement (beside the facts, as `setupNote` at reply.ts:158-161) is right for caching but needs that comment updated. review-job.ts sends 12,000 characters; the plan does not say how much the chat sends.

### R24. `loadJob` already calls `matchDetail` - Severity: Nit

- **Reviewer Lens:** `egm-codebase-details`
- **Affected Scope:** Line 71
- **Discrepancy:** `loadJob` (actions.ts:147-150) and `doWithJob` (:192) both call `matchDetail(searchName, jobId)` (lib/jobs/review.ts:59-90); that is what `jobById` replaces.

### R25. `read_posting` closure already exists - Severity: Nit

- **Reviewer Lens:** `egm-implementation-readiness`
- **Affected Scope:** Line 57
- **Discrepancy:** The `closed` flag (read-posting.ts:66-104) needs only persisting to `jobs.closed_at`; say whether pasted text can set it.

### R26. Wording in lines 59-87 - Severity: Nit

- **Reviewer Lens:** `egm-style`
- **Discrepancy and recommendation:**
  - 63 repeats 46: shorten to "An `ageLimitDays` setting."
  - 64 "hidden by age", 44 "Older", 89 "past the age limit": use "Older".
  - 59 "the one it was said in" → "not only the search where it was marked".
  - 66: reword and say whether added jobs keep their chats.
  - 71 "stale" undefined: name the condition.
  - 77 "Its rule" → "The rule for untrusted text".
  - 78 "the message" → name it.
  - 86 → "`/jobs/<search>/<jobId>` redirects to `/jobs/<jobId>`".
  - 87 "the same works from a chat" → spell out the check.
