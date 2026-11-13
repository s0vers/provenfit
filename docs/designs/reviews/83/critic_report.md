# Stage 7: Critic Review

**Target:** `docs/designs/83-a-jobs-page-and-one-conversation-per-job.md` (FeatureRange, lines 1-48; lines 49-93 read for context)

## Reviewer Status

| Reviewer         | Standard              | Status    |
| ---------------- | --------------------- | --------- |
| `egm-design`     | feature-spec-standard | completed |
| `egm-structural` | feature-spec-standard | completed |
| `egm-style`      | none                  | completed |

One round, no resolution (review-only run). The Elephant verified: `deleteSearch` (lib/jobs/searches.ts:68) cascades through `matches` to `applications` (0001-initial.ts:68, 80), so deleting a search deletes written documents and stages today.

## Prioritized Findings

### K1. No alternatives considered - Severity: Blocker

- **Reviewer Lens:** `egm-design`, `egm-structural` (both)
- **Affected Scope:** Lines 1-48 (whole document)
- **Discrepancy:** The feature-spec standard fails a spec that proposes one path without showing others were weighed. Unweighed choices: one chat per job vs tagging general chats or reusing the existing `match` thread kind; `same_as` grouping vs merging rows vs showing them as alike; an eight-state lifecycle vs a plain "hide after N days" filter; trimming vs deleting with a tombstone key; moving reviews onto the job.
- **Recommendation:** Add "Alternatives considered" with a concrete reason for each rejection.

### K2. No risks and mitigations - Severity: Blocker

- **Reviewer Lens:** `egm-structural` (Blocker), `egm-design` (Major, with goals/non-goals)
- **Affected Scope:** Lines 1-48
- **Discrepancy:** Irreversible trimming, automatic closing (feed outage, failed board read), false near-duplicate merges, untrusted pasted text, and listing thousands of rows are all real failure modes with no stated mitigation.
- **Recommendation:** Add "Risks and limits", each with a mitigation or an explicit acceptance.

### K3. No non-goals; scope much broader than #82 - Severity: Major

- **Reviewer Lens:** `egm-structural`, `egm-design`
- **Affected Scope:** Lines 1-48 (compare #82 lines 68-71)
- **Discrepancy:** #82 has "Not doing"; #83 drops it while covering a list page, cross-source dedupe, closing detection, an eight-state lifecycle, trimming, per-job reviews, job chats and new addresses. Boundary questions (bulk actions, restoring trimmed jobs, cross-company merges, jobs after their search is deleted) are open.
- **Recommendation:** Add "Not doing" in #82's position; consider splitting dedupe and ageing/trimming into their own plans.

### K4. Rank is the same in every search, so "each search's rank" and "best-ranked search" are empty - Severity: Major

- **Reviewer Lens:** `egm-design` (duplicates Stage 5 Z1)
- **Affected Scope:** Lines 17, 21 (and 58, 70, 71, 78)
- **Discrepancy:** `rankMatches` uses no search criteria. Per-search ranks are identical; "best-ranked search" is an arbitrary tie-break that decides which `applications` row a resume is filed under.
- **Recommendation:** Make rank a property of the job; say plainly which search, if any, a skill uses.

### K5. Stage and documents stay per search; jobs with no search are undefined - Severity: Major

- **Reviewer Lens:** `egm-design` (duplicates Stage 5 Z2, Z5)
- **Affected Scope:** Lines 13, 16, 25, 40 (and 60, 61, 66)
- **Discrepancy:** Two stages and two resumes per job are possible; Applications would list the job twice; deleting a search deletes written resumes (verified) and silently drops the job from "Being worked on". Rank, list membership and sort are undefined for a job with no search or a user with zero searches.
- **Recommendation:** Move applications to the job with reviews, or state which match owns them; define listing and sort for search-less jobs.

### K6. Most jobs become Closed, not Older, so trimming misses the growth it targets - Severity: Major

- **Reviewer Lens:** `egm-design`
- **Affected Scope:** Lines 9, 40-44, 46
- **Discrepancy:** Feed jobs close at 14 days unseen, before the 21-day age limit; trimming applies only to "Older and untouched", so most feed jobs stay Closed with description and embedding forever. Unattended reviews (daily search reviews the top few per search) count as "worked on", pinning roughly a thousand jobs per search per year with no user action.
- **Recommendation:** Trim Closed jobs too; count only user-requested reviews or user actions as "worked on".

### K7. The Closed rules will close live jobs, with no reopen path - Severity: Major

- **Reviewer Lens:** `egm-design` (duplicates Stage 5 Z6, Z7)
- **Affected Scope:** Line 43 (and 55-57)
- **Discrepancy:** Feed jobs are "unseen" when no daily search queried them: searches not marked daily, a machine off for two weeks (a local app), feeds returning only the newest N. `failBoard` deletes a board's listings on error, and an empty 200 looks the same. Reopening on a later sighting is unspecified.
- **Recommendation:** Close a feed job only when its feed was actually queried in the window; never close on a failed or empty board read; reopen on sighting.

### K8. The near-duplicate rule is not proven safe for its new use - Severity: Major

- **Reviewer Lens:** `egm-design` (extends Stage 5 Z4)
- **Affected Scope:** Lines 18, 31 (and 58)
- **Discrepancy:** 0.95 was tuned across companies; matches.ts:68 itself notes one company's postings share boilerplate. Within one company (title plus first 2,000 characters embedded), Senior vs Staff or one title in two cities likely cross 0.95, hiding a distinct job with no way to split. The other way, company names vary by source ("Stripe" vs "Stripe, Inc."), pasted text may have an empty company, and links matched "by address" miss the same role on another host.
- **Recommendation:** Require normalised title and location equality as well; normalise company names and URLs; run the near-duplicate check after reading a link; make the group root own chat, review and stage, and say how existing ones merge; measure the false-merge rate within one company first.

### K9. Adding many links spends money with no cap, no estimate and no partial-failure rule - Severity: Major

- **Reviewer Lens:** `egm-design`
- **Affected Scope:** Line 29
- **Discrepancy:** N links means N reads and N paid reviews. ARCHITECTURE requires on-demand work to show its estimated cost first; "Many things, a few at a time" (per-item saving, retry, failed items named) is not invoked. Which thread a task started from `/jobs` reports into (`tasks.thread_id`; one running task per thread from #82) is unstated.
- **Recommendation:** Cap links per add, show the estimate first, apply the few-at-a-time pattern, and say where progress shows.

### K10. Skill buttons on a page send the user into a chat, breaking triage on `/jobs` - Severity: Major

- **Reviewer Lens:** `egm-design`
- **Affected Scope:** Line 22 (with 16, 29)
- **Discrepancy:** Row buttons include Review, I applied and Not a fit (components/results/job-actions.tsx). Under line 22, pressing them on `/jobs` navigates to the job's chat, while line 29 keeps the user on the page for adding. Whether Today counts as "a page" or "inside a chat" is undefined.
- **Recommendation:** Keep the user in place for quick decisions (Review, I applied, Not a fit, Keep); move to the chat only for writing skills; define where Today belongs.

### K11. The ageing table mixes marks and states, has no precedence, and leaves terms undefined - Severity: Major

- **Reviewer Lens:** `egm-design`, `egm-structural`, `egm-style` (merged; also Stage 6 C5)
- **Affected Scope:** Lines 35-46, 64
- **Discrepancy:** New, Kept, Being worked on, Closed and Not a fit can hold at once with no order of precedence (is an applied job whose board drops it listed?). A posting dated 25 days ago and found today is New and Older at once, so hidden on arrival. "Untouched" is undefined (does opening a row count?). The 90-day start differs between lines 44 and 64. Pressing Discuss creates a chat and pins the job forever. "Cleared on opening it" is ambiguous.
- **Recommendation:** Split list membership (Open, Older, Not a fit, Closed, Trimmed) from marks (New, Kept, Being worked on); give a precedence rule; define "untouched" as a list of actions; count age from the later of posting date and first seen; name the 90-day clock.

### K12. Trimming conflicts with the schema and with links in old chats - Severity: Major

- **Reviewer Lens:** `egm-design` (extends Stage 5 Z3)
- **Affected Scope:** Lines 44, 64
- **Discrepancy:** `jobs.embedding` is `not null` with an HNSW index; `rankMatches`, the rejected-likeness join and the near-duplicate check all use it. Cards in old chats and reports link to `/jobs/<id>` for a trimmed job, with no defined page. Whether a trimmed job reappears at all when its source still lists it is unstated.
- **Recommendation:** Make the column nullable, exclude trimmed jobs from ranking and duplicate queries, give a trimmed job a stub page, state the seen-again rule.

### K13. The filter list is split across four places and contradicts itself - Severity: Major

- **Reviewer Lens:** `egm-structural`, `egm-style` (also Stage 6 C8)
- **Affected Scope:** Lines 14, 15, 41-43, 47
- **Discrepancy:** Line 15 says "a filter" for not-fit and closed; the table names three; line 14 omits Older; line 47 repeats line 14.
- **Recommendation:** One complete list on line 14; delete line 47; make line 15 refer to the separate filters.

### K14. The default list and the scope of `/jobs` are stated inconsistently - Severity: Major

- **Reviewer Lens:** `egm-structural`, `egm-style`
- **Affected Scope:** Lines 13, 15 (vs 29, 41, 44, 61)
- **Discrepancy:** "Every open job found across all searches" omits that Older, Not a fit, Closed and Trimmed are hidden by default and that added jobs are not found by any search.
- **Recommendation:** "`/jobs` lists every job Provenfit holds, one row per job; by default it hides Older, Not a fit and Closed jobs."

### K15. "Open" means three things - Severity: Major

- **Reviewer Lens:** `egm-style`
- **Affected Scope:** Lines 13, 14, 15, 16, 19, 38, 47
- **Discrepancy:** Listing state (Open), amber requirement ("proven or open", which AGENTS.md reserves "open" for), and the verb. A reader cannot tell whether the "proven or open" filter relates to the Open state.
- **Recommendation:** Rename the listing state (Listed, Active).

### K16. "Job", "posting" and "role" are used interchangeably - Severity: Major

- **Reviewer Lens:** `egm-style`
- **Affected Scope:** Lines 13, 17, 18, 31 (vs 58)
- **Discrepancy:** The UI's "job" is a group of postings; the data's job is one posting linked by `same_as`.
- **Recommendation:** Define once: "A posting is one listing from one source; a job is one or more postings of the same role."

### K17. "Within weeks there are thousands" is uncalibrated - Severity: Major (style) / Nit (design)

- **Reviewer Lens:** `egm-style`, `egm-design`
- **Affected Scope:** Line 9
- **Discrepancy:** The count drives the 5,000-job seed (line 82) but has no source.
- **Recommendation:** Quote a count from a real database and its age, or drop the time frame.

### K18. "The mockup" and "proof strip" are cited without a path - Severity: Nit

- **Reviewer Lens:** `egm-structural`, `egm-style` (also Stage 6 C4, rated Major there)
- **Affected Scope:** Lines 20, 23
- **Recommendation:** Link `design/mockup-chat-first.html` and the DESIGN.md "Proof strip" and "Job row" entries.

### K19. `/jobs/[jobId]` cannot sit beside `/jobs/[search]/[jobId]` in Next.js; PDF links stay keyed by search - Severity: Nit

- **Reviewer Lens:** `egm-design`
- **Affected Scope:** Line 24
- **Discrepancy:** Next.js rejects different slug names at the same level, so the redirect needs a shared segment name or a catch-all. `pdfPath(search, jobId, kind)` (lib/applications/document.ts) is still per search.
- **Recommendation:** Name the routing approach and the PDF address change.

### K20. "Title at Company" breaks when company is empty - Severity: Nit

- **Reviewer Lens:** `egm-design`
- **Affected Scope:** Line 20
- **Discrepancy:** `readHeader` blanks fields it cannot find in pasted text. Also unstated: whether the user can rename the job chat (#82 allows renaming chats).
- **Recommendation:** Give a fallback title and say whether the user can rename.

### K21. "Proven or open" undefined for unreviewed jobs; "posted within" undefined with no date - Severity: Nit

- **Reviewer Lens:** `egm-design`
- **Affected Scope:** Lines 14, 47

### K22. "Depends on" line and missing "Measure first" drift from #82's format - Severity: Nit

- **Reviewer Lens:** `egm-structural`
- **Affected Scope:** Line 5; lines 49-93
- **Discrepancy:** #82 has no "Depends on" line; #82 has a "Measure first" section for its budget and #83 does not, though line 82 sets a measured budget.
- **Recommendation:** Adopt "Depends on" across the series or fold it into line 3; add "Measure first" for the 5,000-job seed.

### K23. Wording - Severity: Nit

- **Reviewer Lens:** `egm-style`
- **Affected Scope:** Lines 9, 15, 16, 19, 21, 22, 23, 29-30
- **Discrepancy and recommendation:**
  - 9: "reachable a search at a time" → "can be seen one search at a time".
  - 15: "called 'Not a fit'" → "marked".
  - 16: "buttons for every next step" is unbounded → "the same buttons as the job page".
  - 19: "wherever a job appears" lists four places and misses report rows, Applications and the paste card.
  - 21: "need no question back" → "are answered about that job without asking which job is meant".
  - 22: "runs in that job's chat and goes there" → "runs in that job's chat and opens it".
  - 23: "openable rows" → "job rows that open in place".
  - 29: "each reviewed at once" → "immediately"; "a posting's text" → "one posting's text" if meant; "Added by you" reuses the name of the removed search.
  - 30: "The chat carries on where it is" → "The user stays in the chat".
