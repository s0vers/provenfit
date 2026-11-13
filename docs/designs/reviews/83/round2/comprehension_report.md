# Round 2, Stage 6: Comprehension Test

**Target:** `docs/designs/83-a-jobs-page-and-one-conversation-per-job.md` (FeatureRange 1-71, DetailedRange 72-314). The reviewer read the document alone, with no other files.

**Reviewer status:** `egm-comprehension` completed. Verdict: readable and coherent, with no Blockers and six Majors.

## What this proposes

The design makes the job the main unit of the app. Today a job is reached through a search, and the document now treats a search as just the reason a job was found. Rank, review, application and "Not a fit" move from the per-search `matches` rows onto `jobs`, so a job found by two searches is reviewed once, has one application and has one chat.

A new `/jobs` page lists every stored job with filters, two sorts and cursor paging. Each job sits on exactly one shelf (Listed, Older, Closed or Not a fit), decided by pins, applications, closure and a 21-day age limit the user can change. Company-board jobs are marked closed when the board stops listing them.

Each job gets one chat, opened by "Discuss". That chat carries a `jobNote` so skills know which job is meant without asking. Buttons pressed on a page run in the job's chat without leaving the page. Users can add a job by link or by pasted text, and duplicates are caught before any model call.

The work ships as five migrations and nine commits, with performance budgets measured against trunk.

## How the existing system works, per this document

Every job a source returns is stored in `jobs` and never deleted. A `matches` row links a search to a job, and today that row also holds the rank, the note, the review and the stale flag. Applications hang off `match_id`, and "Not a fit" feedback is keyed to the match. So one role found by two searches can be reviewed twice and applied to twice.

Jobs are only visible one search at a time, or as the top five per search in the Today panel. Job pages live at `/jobs/<search>/<jobId>`. Jobs pasted in through `read_posting` get `source = 'pasted'` and are filed into a special "Added by you" search. A `threads.kind` of `'match'` exists, but nothing creates it. Company boards are read into board "listings" in `saveBoard` and `failBoard`, but `jobs.closed_at` is never written.

The reviewer could paraphrase every section, but had to piece the existing model together from the Design section (finding C1).

## Findings

### C1. The existing data model is never stated - Severity: Major

- **Affected Scope:** Lines 7-11, 13-20, 78-106
- **Discrepancy:** Words defines posting, job and search, but not match. What `matches` holds today, that applications and feedback are keyed to it, and that the "Added by you" search exists all have to be inferred from the migration drop list (102) and lines 105, 122 and 274. Without this, the Why reads as a UI gap rather than the data problem it actually is.
- **Recommendation:** Add a short "Today" paragraph or a Words entry for match.

### C2. Daily run, morning report, Today panel and task are undefined - Severity: Major

- **Affected Scope:** Lines 9, 53, 62, 68, 115, 191, 249, 267
- **Recommendation:** Define each in Words, or link each to ARCHITECTURE.md or DESIGN.md.

### C3. Page-side Not a fit contradicts itself on model use and chat creation - Severity: Major

- **Affected Scope:** Lines 57, 60-61, 203, 245
- **Discrepancy:** Line 61 says "no reason and no model", but line 203 runs `learn_from_feedback`, a skill, without saying whether it calls a model. Line 57 implies only Discuss creates a job chat, yet page buttons run "in the job's chat" (60, 203), so either they create it too or it is unclear where they run.
- **Recommendation:** State whether `unfit` calls a model, and whether `doWithJob` with no `chatId` creates the job's chat. (Stage 5 Z1 raises the same chat-creation question.)

### C4. The Proof filter does not cover "missing" - Severity: Major

- **Affected Scope:** Lines 18, 31, 149
- **Discrepancy:** A reviewed job whose gaps are all missing and none open fits none of "all proven", "some open" and "not reviewed". A job with both open and missing requirements is ambiguous.
- **Recommendation:** Define each filter value as a rule over requirement statuses.

### C5. What `companies` and board "listings" are is unclear - Severity: Major

- **Affected Scope:** Lines 135-136, 150, 183, 188
- **Discrepancy:** It is unclear whether `companies` is a table, a source value or a column. "The board's listings" assumes a per-board store that is never described, and the closing rule depends on it.
- **Recommendation:** One sentence on how board jobs are stored (the source value, the external id format, `board_postings`) and how `saveBoard` compares them.

### C6. "A button for every next step" is never listed - Severity: Major

- **Affected Scope:** Lines 35, 57, 69, 203
- **Recommendation:** List the buttons on a job row and the action or skill each runs.

### C7. Commit order leaves `topMatches` and the daily run without the shelf rule until commit 6 - Severity: Nit

- **Affected Scope:** Lines 112, 115, 259, 261, 264
- **Discrepancy:** lib/jobs/list.ts arrives in commit 6, but `topMatches` and the daily run change in commits 1 and 3. It is unclear what they filter on in between.

### C8. Done-when 1 vs the rerank edge case - Severity: Nit

- **Affected Scope:** Lines 234, 279
- **Recommendation:** Say the edge-case behaviour is accepted, and that Done-when 1 assumes ranks do not change while paging. (Stage 5 Z3 argues it is not rare.)

### C9. Done-when 3's feedback part is not credited to commit 3 - Severity: Nit

- **Affected Scope:** Lines 236, 260-262

### C10. The pre-change report caveat is missing from the user-facing text - Severity: Nit

- **Affected Scope:** Line 62 (vs 249)

### C11. Undefined internal names - Severity: Nit

- **Affected Scope:** Lines 19, 70, 76, 103, 104, 106, 112, 120-122, 188, 196, 198, 220, 224, 308
- **Discrepancy:** Among them: facts, learning, `claim_check`/`ats_result`, application stale, "as 0009 does", the rejected-likeness join, Kept rate, questions, `reevaluate`/`pick_jobs`/`find_jobs`, `boardFromLink`/`samePage`, `setupNote`, `findJob` vs `jobById`, the 22-callable cap, the benchmark checklist, and "Provenfit" itself.
- **Recommendation:** Gloss or link them, starting with facts, the rejected-likeness join and application stale.

### C12. Assumed knowledge of current behaviour ("as today", rail, Applications) - Severity: Nit

- **Affected Scope:** Lines 26, 60, 61, 64, 192
- **Discrepancy:** Acceptable if ARCHITECTURE.md and DESIGN.md cover these; links would help.

### C13. The duplicate card for an Added by you job is undefined - Severity: Nit

- **Affected Scope:** Line 70
- **Discrepancy:** "Found 3 Nov by Frontend engineer" has no wording for a job that no search found.
