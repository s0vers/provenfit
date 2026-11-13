# Stage 6: Comprehension Test

**Target:** `docs/designs/83-a-jobs-page-and-one-conversation-per-job.md` (FeatureRange 1-48, DetailedRange 49-93). The reviewer read the document alone, with no other files.

**Reviewer status:** `egm-comprehension` completed.

## What this proposes

The design adds a `/jobs` page that lists every stored job once. The list can be filtered and sorted, rows expand in place to show the job's detail, and duplicate postings are folded together, whether they come from several searches or from several sources. Each job gets one dedicated chat, opened with a "Discuss" button. The chat's header is built from the job, and the model gets the job's context without having to ask for it. Users can add jobs by pasting links or posting text on the page or in any chat. Jobs age through a set of states (New, Open, Kept, Being worked on, Older, Not a fit, Closed, Trimmed), with a user-set age limit (21 days by default). After 90 more days without being touched, an old job is trimmed. On the data side: reviews move from per-search to per-job, the "Added by you" search goes away, closure is recorded for the first time, and near-duplicates are linked with `same_as`.

## How the existing system works, per this document

Users define "searches". Sources (company boards and public feeds) return postings, which are stored as `jobs` and never deleted. Each job is ranked per search in a `matches` table, and reviews are stored there too. Jobs can be seen one search at a time, or as the top five per search in a "Today" panel. A morning report has its own job rows. A job's page lives at `/jobs/<search>/<jobId>`. Jobs added by hand go into a special "Added by you" search. Chats are `threads` with a `kind` and a `subject_id`, and one chat per subject is already enforced by a uniqueness constraint. `jobs.closed_at` exists but nothing ever writes to it.

## Findings

### C1. Whether a review belongs to the job or to the job in one search - Severity: Major

- **Affected Scope:** Lines 60, 71, 78
- **Discrepancy:** Line 60 moves reviews to the job; line 71 returns "the review from the best-ranked search with that search named", which only makes sense if reviews are still per search. Line 60's first clause reads as either today's or the new behaviour.
- **Recommendation:** State old and new storage explicitly; rewrite line 71 to agree (e.g. "the job's review; rank and note from the best-ranked search").

### C2. "Company board" vs "feed" vs "source" are undefined, yet closure depends on them - Severity: Major

- **Affected Scope:** Lines 43, 55-56, 72
- **Discrepancy:** A board closes a job on refresh; a feed after 14 days unseen. Neither term is defined, nor how a source is classified.
- **Recommendation:** One sentence defining each and why each closes jobs differently.

### C3. "Proven or open", "proof strip", "proven count" and "facts" are undefined - Severity: Major

- **Affected Scope:** Lines 14, 20, 60, 76
- **Discrepancy:** A new reader cannot tell what the "proven or open" filter does or what the header shows.
- **Recommendation:** Short definitions or a link to ARCHITECTURE.md's Domain table.

### C4. "The mockup" is referenced without a path - Severity: Major

- **Affected Scope:** Lines 20, 23
- **Discrepancy:** The header and the Today outline are specified only by reference to an unnamed mockup.
- **Recommendation:** Link `design/mockup-chat-first.html` (and the section), or describe the layout inline.

### C5. The ageing states are not well formed - Severity: Major

- **Affected Scope:** Lines 35-44, 64
- **Discrepancy:** The table reads as exclusive states but they overlap (New and Being worked on); "Open" is just "Default"; "untouched" is undefined; the start of the 90 days is unstated (lines 44 and 64 differ); whether Not a fit or Closed jobs are ever trimmed is unstated.
- **Recommendation:** Separate marks (New) from states; define "untouched"; state where the 90 days start and which states can be trimmed.

### C6. The prerequisite #82 is never summarised - Severity: Major

- **Affected Scope:** Lines 3, 5
- **Discrepancy:** "Depends on: #82" with no account of what #82 provides.
- **Recommendation:** One line on what this design relies on from #82 (several chats, chat list in Today, `kind`/`subject_id` threads, per-chat replies).

### C7. Deleting a search deletes job chats; side effects unspecified - Severity: Major

- **Affected Scope:** Lines 61, 66
- **Discrepancy:** Added jobs are ranked against every search, so their chat lifetime depends on searches the user never linked to them. What happens to the jobs, their Kept or worked-on status, and whether the user is warned are unstated.
- **Recommendation:** State what happens to jobs, added jobs and chats, and whether the user is asked first.

### C8. Filters are described in four places, inconsistently - Severity: Nit

- **Affected Scope:** Lines 14, 15, 41-43, 47
- **Discrepancy:** Line 15 speaks of "a filter" for not-fit and closed; the table names three filters.
- **Recommendation:** List every filter once.

### C9. The New mark is cleared on opening Jobs, so taken literally it is never seen - Severity: Nit

- **Affected Scope:** Line 37
- **Recommendation:** Say the mark is computed from the previous `jobsSeenAt`, updated after render or on leaving.

### C10. Project UI and system terms are undefined - Severity: Nit

- **Affected Scope:** Lines 9, 13, 22, 23, 29, 64
- **Discrepancy:** Today panel, rail, skill button, morning report, "runs as a task", the worker's daily pass.
- **Recommendation:** A few words or a link for each.

### C11. "Stage" and "stale" are undefined - Severity: Nit

- **Affected Scope:** Lines 14, 16, 25, 71

### C12. How a rank is computed with no model is unstated - Severity: Nit

- **Affected Scope:** Line 61

### C13. Code references without paths - Severity: Nit

- **Affected Scope:** Lines 58, 71 (`matches.ts`, `loadJob`, `matchDetail`)

### C14. "Its rule goes in the prompt beside the block" is vague - Severity: Nit

- **Affected Scope:** Line 77
- **Recommendation:** Say what the untrusted-content rule is and that "instructions" means the cached system prompt.

### C15. Which message "Not a fit" used to embed the job id in, and why it matters - Severity: Nit

- **Affected Scope:** Line 78

### C16. The "Found 3 Nov by Frontend engineer" wording has no form for a user-added job - Severity: Nit

- **Affected Scope:** Line 31

### C17. Trimming removes the embedding that near-duplicate matching needs - Severity: Nit

- **Affected Scope:** Lines 58, 64, 90
- **Discrepancy:** A re-post on a different source would not match a trimmed job and could return as new; line 90 covers only the same source.
- **Recommendation:** State whether this is intended.

### C18. The response-time budget is circular as an acceptance criterion - Severity: Nit

- **Affected Scope:** Line 82
- **Discrepancy:** The budget comes from the measurement it judges.
- **Recommendation:** Say who sets the number and when (e.g. a "Measure first" step as #82 has), or give a target.
