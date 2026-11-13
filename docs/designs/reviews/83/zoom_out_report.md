# Stage 5: Initial Zoom Out

**Target:** `docs/designs/83-a-jobs-page-and-one-conversation-per-job.md` (lines 1-93, full file)

## Reviewer Status

| Reviewer                 | Status    |
| ------------------------ | --------- |
| `egm-zoom-out`           | completed |
| `egm-inventive-catalyst` | completed |

The Elephant spot-checked two load-bearing code claims: `rankMatches` (lib/jobs/matches.ts:50) reads no search criteria, so a job's rank is the same in every search; `failBoard` (lib/jobs/boards/refresh.ts:70) deletes all of a board's listings on any read error. Both hold.

## Prioritized Findings

### Z1. Rank and review do not depend on the search, yet the plan keeps per-search rank and contradicts itself on where the review lives - Severity: Blocker

- **Reviewer Lens:** `egm-zoom-out` (inventive-catalyst concurs as part of its Major 1)
- **Affected Scope:** Lines 17, 60, 61, 70, 71, 78
- **Discrepancy:** `rankMatches` ranks by likeness to the facts, minus "not a fit" pull, adjusted by global learnings; nothing reads the search. `reviewPosting` takes only the posting and facts; the search is just a storage key. Line 60 moves reviews to the job, but line 71 returns "the review from the best-ranked search with that search named", line 78 gives skills "its best-ranked search", and line 17 shows "each search's rank". "Best rank across its searches" (line 70) is a max over identical values. Line 61 ("ranked against every search") can only work by inserting a match into every search, which puts an added job into every search's Today top five and into `daily_search`'s unreviewed queue.
- **Recommendation:** Move `rank`, `note`, `review`, `reviewed_at`, `stale` to `jobs`; `matches` becomes membership only ("this search found it"). `listJobs` sorts on the job's rank; added jobs are ranked once with no match rows; lines 17, 71, 78 reduce to "which searches found it".

### Z2. Applications and "Not a fit" stay keyed on the match while the plan treats them as the job's - Severity: Major

- **Reviewer Lens:** `egm-zoom-out`, `egm-inventive-catalyst` (merged)
- **Affected Scope:** Lines 15-16, 19-20, 40, 59, 61, 66, 71, 78, 83, 88
- **Discrepancy:** `applications.match_id` is unique (0001-initial.ts:80); every lib/applications function keys on `(search_id, job_id)`. "Not a fit" is `feedback.subject_kind = 'match'`. The plan shows one stage, one set of documents and one chat per job, but re-keys none of these. Consequences: a job in two searches can get two stages and two resumes; skills in the job chat write to the "best-ranked search", which can flip after any rerank, so a resume or stage appears to vanish; an added job with zero searches (e.g. before the first search) has nowhere to store a review, stage or document; line 59's cross-search "Not a fit" needs a job-level subject (rankMatches, `topMatches`, daily-search.ts:21 all join feedback on `m.id`); line 66 plus the existing cascade means deleting a search destroys applications. The Kept-rate metric's denominator also changes unmentioned. The only real per-search input is `searches.template`.
- **Recommendation:** Decide ownership in the Data section: either move application, review, stale, feedback subject (`'job'`) and `kept_at` to the job (one migration, merge by newest stage, union documents; choose the template when writing), or state explicitly that they stay per search and how the row and chat pick one. Update ARCHITECTURE Domain/Data and the Kept-rate definition in the same commits.

### Z3. Job ageing and trimming is a second feature; trimming is an unmeasured optimisation that collides with schema and ranking - Severity: Major

- **Reviewer Lens:** `egm-zoom-out`, `egm-inventive-catalyst` (merged)
- **Affected Scope:** Lines 9, 33-47, 62-64, 82, 89-90
- **Discrepancy:** The Why is about visibility; filters, "posted within" and closed detection meet it. The ageing table adds eight states, Keep, `kept_at`, New, `jobsSeenAt`, `ageLimitDays` with a Settings UI, a date rule and a 90-day trim pass. Trimming targets storage pressure nobody measured. It also collides with existing code: `jobs.embedding` is `not null` and HNSW-indexed; `rankMatches` reranks every match on every change using `j.embedding`; a trimmed job can no longer be matched by the near-duplicate check, so a repost under a new external id returns as new. The real growth cost is `rankMatches` over all history, which ageing does not touch.
- **Recommendation:** Ship `/jobs` with filters and closed detection; move age-hiding, Keep, New and trimming to their own plan, or at least drop trimming until a "Measure first" step (as in #82) shows a size or speed problem. Separately consider limiting `rankMatches` to listable jobs.

### Z4. `same_as` grouping is "for listing" only, but the plan relies on it for chats, reviews and paste handling - Severity: Major

- **Reviewer Lens:** `egm-zoom-out`, `egm-inventive-catalyst` (merged)
- **Affected Scope:** Lines 18-19, 23, 31, 53, 58, 60, 83, 85
- **Discrepancy:** Each duplicate keeps its own job id, so its own chat (`unique(kind, subject_id)`), review and matches. Today's `topMatches` is not grouped, so Discuss on a duplicate opens a second chat, breaking line 83. Unstated: which member owns review, chat, application and "not a fit"; what happens when the head closes or is trimmed while a member stays open; chains (A~B, B~C, A≁C). A pasted Greenhouse link is saved as `source = 'pasted'` (read-posting.ts:136) and never matches the board's `(source, external_id)` row, so "matched by address" (line 31) silently depends on this too.
- **Recommendation:** Either one canonical-job resolver in lib/jobs used by every read and write path, storing a group key (not a chain pointer) and picking the oldest open member as canonical, or defer cross-source dedupe to its own plan and keep #83 to one row per stored job. Normalise pasted board URLs to the board's `(source, external_id)`.

### Z5. Deleting a search deletes chats, contradicting jobs that outlive their searches - Severity: Major

- **Reviewer Lens:** `egm-zoom-out`
- **Affected Scope:** Lines 40, 61, 66
- **Discrepancy:** Line 66 silently destroys conversations; #82 line 15 set the opposite precedent (ask first, keep what was stored). Added jobs have no search at all, and "has a chat" counts as being worked on. The plan never says whether a job with no remaining search still appears on `/jobs`.
- **Recommendation:** State that a job and its chat outlive the searches that found it and that `/jobs` lists jobs, not matches. Remove line 66.

### Z6. "14 days unseen on a feed" treats "our query didn't return it" as "the job closed" - Severity: Major

- **Reviewer Lens:** `egm-inventive-catalyst`
- **Affected Scope:** Lines 43, 56, 84
- **Discrepancy:** Only Remotive and Arbeitnow fetch the whole feed; Remote OK and Jobicy query by tag, Himalayas by title. `last_seen_at` moves only when some search's query returns the posting, so pausing, editing or deleting a search closes its feed jobs after 14 days, including reviewed or applied ones.
- **Recommendation:** Infer closure from absence only for sources whose full listing was fetched that run; for query-based feeds, check liveness of listed or worked-on jobs via `fetch_page` in the daily pass.

### Z7. A board that fails to refresh looks the same as one that dropped the job - Severity: Major

- **Reviewer Lens:** `egm-inventive-catalyst`
- **Affected Scope:** Lines 55, 84
- **Discrepancy:** `failBoard` deletes all of a board's `board_postings` on any error (verified). If closure compares against `board_postings`, one timeout closes every job from that company, and the plan has no reopen path.
- **Recommendation:** Mark closed only on a successful `saveBoard`, from the diff it already computes; let a later sighting clear `closed_at`; add Done-when "a board read that fails closes nothing".

### Z8. "Best rank across searches" is computed at read time and the planned index cannot serve it - Severity: Major

- **Reviewer Lens:** `egm-inventive-catalyst`
- **Affected Scope:** Lines 65, 70, 82
- **Discrepancy:** Line 65's index spans rank (on `matches`) and first seen (on `jobs`); no single index covers both. `listJobs` needs max(rank) per job, collapsed by `same_as`, filtered on job-level state, then keyset-paginated: a group-by over all matches per page.
- **Recommendation:** Resolved by Z1 (rank on `jobs`). Otherwise maintain a denormalised `jobs.best_rank` from `rankMatches` with a partial index on listable jobs.

### Z9. Reuse the unused `match` thread kind instead of adding `job` beside it - Severity: Nit

- **Reviewer Lens:** both
- **Affected Scope:** Line 53
- **Discrepancy:** `threads.kind` already allows `'match'` (0001-initial.ts:123), never created anywhere. Leaving it beside `'job'` breaks ARCHITECTURE Rule 1.
- **Recommendation:** Rename it in the same migration.

### Z10. "Kept" means two things - Severity: Nit

- **Reviewer Lens:** `egm-inventive-catalyst`
- **Affected Scope:** Lines 39, 62
- **Discrepancy:** The Keep state shares its word with the Today panel's "Kept rate".
- **Recommendation:** Use another word (Saved, Pinned).

### Z11. The 90-day trimming clock is unspecified - Severity: Nit

- **Reviewer Lens:** `egm-inventive-catalyst`
- **Affected Scope:** Lines 44, 64
- **Discrepancy:** From first seen, from the posting date, or from becoming Older?
- **Recommendation:** Name it and add a Done-when case.

### Z12. ARCHITECTURE.md update list omits Domain and stale Data rows - Severity: Nit

- **Reviewer Lens:** `egm-zoom-out`
- **Affected Scope:** Line 91
- **Discrepancy:** Domain defines Match as reviewed per search (ARCHITECTURE.md:34); Data rows for `matches` and `applications` would be stale.
- **Recommendation:** Add "Domain (Match, Application, Feedback, Thread)".

### Z13. Done-when does not test the identity paths the plan creates - Severity: Nit

- **Reviewer Lens:** `egm-inventive-catalyst`
- **Affected Scope:** Lines 82-92
- **Discrepancy:** Uncovered: "Not a fit" in one search hiding the job in another; Discuss on a near-duplicate opening the canonical chat; a stage or resume surviving a change of best-ranked search; an added job with no searches.
- **Recommendation:** Add a case for each.

### Z14. A few lines are code-level detail - Severity: Nit

- **Reviewer Lens:** `egm-zoom-out`
- **Affected Scope:** Lines 65, 72, 78
- **Discrepancy:** Exact index columns, a source label format, and "no longer embeds the job id in the message" pin details the build will settle.
- **Recommendation:** State the intent only.

## What holds up

- `unique(kind, subject_id)` does give one chat per job.
- `read_posting` already detects closed postings (read-posting.ts:66-104).
- `jobs.last_seen_at` is already updated on every save (save.ts:28, 45).
- Wrapping posting text with the existing `untrusted` helper follows the existing pattern.
- One `jobById` replacing `loadJob` (app/actions.ts:147) and `matchDetail` (lib/jobs/review.ts:59) is a real simplification.
- The Done-when criteria are measurable, including the 5,000-job budget.
