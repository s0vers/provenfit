# Round 2, Stage 7: Critic Review

**Target:** `docs/designs/83-a-jobs-page-and-one-conversation-per-job.md` (FeatureRange 1-71; the rest read for context and for document-wide structure)

## Reviewer Status

| Reviewer         | Standard              | Status    |
| ---------------- | --------------------- | --------- |
| `egm-design`     | feature-spec-standard | completed |
| `egm-structural` | feature-spec-standard | completed |
| `egm-style`      | none                  | completed |

Not doing and Risks were accepted as the compact series' form of the standard's Alternatives and Risks sections. Structural confirms the required areas are present, every anchor resolves and the order matches #82.

The Elephant checked these claims and all hold:

- Greenhouse, Lever and Ashby give the original publish date as `postedAt` (lib/jobs/boards/systems.ts:111, 143, 173).
- The careers-page reader stops at 40 job links (site.ts:11, 61) and swallows a failed page read (site.ts:43).
- `topMatches` filters `j.closed_at is null` today (matches.ts:123).

## Prioritized Findings

### K1. Job chats fail every #82 chat path - Severity: Blocker

- **Reviewer Lens:** `egm-design` (same as Stage 5 Z1)
- **Affected Scope:** Lines 5, 57-58
- **Discrepancy:** Under #82, a `kind = 'job'` chat fails each of these:
  - `findThread` (#82:44);
  - `app/chat/[id]/page.tsx`'s `notFound()` (#82:68);
  - `listThreads` (#82:45);
  - the action helper's chat-exists check, which answers "That chat was deleted." (#82:72, 76).

  The results are a 404 after Discuss, page buttons refused as deleted, and no listing.

- **Recommendation:** Line 5 says #83 widens all four to include `job`. Add them to the lib/threads row, the Files list and commit 8, and add a Done-when that Discuss lands on a page that renders.

### K2. Company boards state the original publish date, so connecting a company shelves most of its live jobs as Older - Severity: Major

- **Reviewer Lens:** `egm-design` (raised against the settled age shelf, with the concrete break; verified)
- **Affected Scope:** Lines 46, 49, 53, 301
- **Discrepancy:** Long-open roles carry dates months old. They go straight to Older, never appear in Today and are never reviewed by the daily run, even though the board confirms every day that they are open. The feature the user set up to follow a company returns little. Risks line 301 treats this as a feed edge case, but for boards it is the normal case.
- **Recommendation:** Age a board job that is still listed by `first_seen_at`, or exempt it while listed. Otherwise state the effect in Risks.

### K3. A careers-page read can succeed while missing jobs, so jobs close and reopen day to day - Severity: Major

- **Reviewer Lens:** `egm-design` (verified)
- **Affected Scope:** Lines 17, 45, 135-136, 300
- **Discrepancy:** `site.ts` reads at most 40 links and drops any job page whose read fails, and the read still counts as successful. Those jobs close, leave Today and the daily review, then reopen. Risk line 300's "the next full read reopens them" does not stop this happening again each day.
- **Recommendation:** Close by absence only for the Greenhouse, Lever and Ashby APIs. For careers-page boards, close only on the page saying closed, or gone (404/410), or after N consecutive misses.

### K4. Any job with an application, including a rejected one, stays Listed forever, and Not a fit is the only way out - Severity: Major

- **Reviewer Lens:** `egm-design`
- **Affected Scope:** Lines 11, 44, 64
- **Discrepancy:** Stage `rejected` counts as an application (0001-initial.ts:82). Unpinning does not help. The only way to tidy such a job away is Not a fit, which records `unfit` feedback, and through the rejected-likeness join that lowers the rank of similar postings at other companies.
- **Recommendation:** Keep the application rule for open stages only, and let `rejected` (and untouched jobs) fall through to the age rule. Or add an archive action that is not a verdict.

### K5. A closed job that is pinned or has an application is Listed, so Today and the daily run would take it - Severity: Major

- **Reviewer Lens:** `egm-design` (verified)
- **Affected Scope:** Lines 44, 52, 53
- **Discrepancy:** Today `topMatches` excludes closed jobs. Under the new rule, a closed job can be Listed, so Today shows it and the daily run pays to review a posting that can no longer be applied to. That defeats line 53's stated reason.
- **Recommendation:** Today and the daily run take Listed and not closed. Add this to Done-when 5 or 10.

### K6. Not a fit on a page has no undo - Severity: Major

- **Reviewer Lens:** `egm-design`
- **Affected Scope:** Lines 61, 281
- **Discrepancy:** One click with no confirmation changes ranking for similar postings and removes the job from Today. Edge case 281 assumes an undo that no action, function or test defines, and `rejectJob` only upserts.
- **Recommendation:** Add an undo, either "It is a fit" or an Undo on the row. It deletes the feedback and any pending learning from it, then runs `rankJobs([jobId])`. Add a Done-when for it.

### K7. The job chat header drops #82's working controls - Severity: Major

- **Reviewer Lens:** `egm-design`
- **Affected Scope:** Line 58
- **Discrepancy:** #82's chat header holds New chat, Delete, the editable name and, below 1280px, the only Chats button (#82:18-22). The mockup's job header has none of them. Built as drawn, a job chat on a narrow screen cannot reach the Chats list and can never be deleted.
- **Recommendation:** Say the job header keeps the Chats button, New chat and Delete, and drops only the rename. Say what deleting a job chat means: the next Discuss makes a new one.

### K8. Pasting a stored link that sits off the Listed shelf leaves it hidden - Severity: Major

- **Reviewer Lens:** `egm-design`
- **Affected Scope:** Lines 68, 70
- **Discrepancy:** A link to a stored job on the Older, Closed or Not a fit shelf adds nothing and pins nothing, so the job the user just asked for stays off the default view. A stored job never reviewed cannot be shown "reviewed" without spending.
- **Recommendation:** Pin a stored job on paste, which is free. Review it only if it has no review. Say what the card shows for a Not a fit job.

### K9. The row spec omits marks and controls the rest of the spec needs - Severity: Major

- **Reviewer Lens:** `egm-design`
- **Affected Scope:** Lines 34-35, 51-52, 68
- **Discrepancy:** The row spec lists no Closed mark, no Added by you mark, no Pin control or pinned state, and no date. Without the date the user cannot see why a job is under Older. `JobListRow` already carries all of them.
- **Recommendation:** List them on line 35, and say where Pin sits.

### K10. The Proof filter does not cover "missing" - Severity: Major

- **Reviewer Lens:** `egm-style` (also Stage 6 C4)
- **Affected Scope:** Lines 18, 31, 149
- **Recommendation:** Give a value for every reviewed case, or say where a job with missing and no open requirements falls.

### K11. "Listed", "listing" and "Closed" each carry two or three meanings - Severity: Major

- **Reviewer Lens:** `egm-style`
- **Affected Scope:** Lines 15, 18, 28, 39-47, 52-53
- **Discrepancy:**
  - "Listing" is a posting (line 15).
  - "Listed" is a shelf and a filter value.
  - A board "stopped listing it".
  - Closed is both a shelf and a mark on a Listed job.
  - "Applied job" (52) is a third term beside "has an application" (44).
- **Recommendation:** Add "shelf" to Words and bold the shelf names everywhere. Say a board "stopped showing" a job. Use "job with an application" and "Closed mark".

### K12. Line 5's dependency claim is both wrong and hard to parse - Severity: Major

- **Reviewer Lens:** `egm-style`, `egm-design`
- **Affected Scope:** Line 5
- **Discrepancy:** "Nothing else from #82 is assumed" is contradicted by the next sentence and by the reliance on #82's `threads.kind` (lines 92, 106).
- **Recommendation:** List each dependency: chats at `/chat/<id>`, actions taking a chat id, the Chats list, `findThread` and the chat page, and the kind check. Drop "Nothing else". Ties to K1.

### K13. The Why contradicts itself - Severity: Major

- **Reviewer Lens:** `egm-style`
- **Affected Scope:** Line 9
- **Discrepancy:** Jobs are "reachable a search at a time", yet "none of it can be browsed".
- **Recommendation:** "none of it can be browsed as one list". Add a sentence motivating board closing (Stage 5 Z11).

### K14. Not doing records deferrals, not the design choices that were rejected - Severity: Major

- **Reviewer Lens:** `egm-structural`
- **Affected Scope:** Lines 287-296 (inline reasons at 92, 196-198, 210)
- **Discrepancy:** Four of six items defer features. The main design choices have no rejected alternative written down:
  - job-owned data vs a canonical pointer;
  - a shelf computed in SQL vs stored;
  - a per-chat note vs per-chat tool schemas;
  - a `next.config` redirect vs a legacy route.
- **Recommendation:** Add two or three entries lifted from the inline reasons.

### K15. Risks leaves out prompt injection through `jobNote` and the irreversible migrations - Severity: Major

- **Reviewer Lens:** `egm-structural`
- **Affected Scope:** Lines 298-304 (with 103-105, 197)
- **Discrepancy:**
  - 2,000 characters of untrusted text go into every round of a job chat, and the mitigation appears only in Design.
  - Migrations 2-4 merge and delete rows with no backup or rollback step.
  - Lines 302 and 303 state consequences with no mitigation.
- **Recommendation:** Add two risks with their mitigations: the `untrusted` wrapper, and the migration test plus a pre-migration dump.

### K16. Not doing and Follow-ups disagree - Severity: Major

- **Reviewer Lens:** `egm-structural`
- **Affected Scope:** Lines 289, 291-296, 308-314
- **Discrepancy:** Line 289 says each item is drafted as a follow-up, but there are six items and five follow-ups; Rank per search is rejected for good. Order and titles also differ.
- **Recommendation:** Exempt Rank per search on line 289, and align the order and titles.

### K17. Done-when to commit mapping gaps, and the shelf filter arrives after its users - Severity: Major

- **Reviewer Lens:** `egm-structural` (also Stage 6 C7, C9)
- **Affected Scope:** Lines 234-250, 259-267, 112, 115
- **Discrepancy:**
  - Done-when 3's review and rekey parts are not credited to commits 1 and 3.
  - Done-when 4's chat part is not credited to commit 8.
  - `topMatches` and the daily run change in commits 1 and 3, but the shelf condition they share lands in commit 6.
- **Recommendation:** Add the credits, and say which commit adds the Listed-only filter.

### K18. Page buttons also create the job chat, so triage floods the Chats list - Severity: Nit

- **Reviewer Lens:** `egm-design` (merged into Stage 5 Z1)
- **Affected Scope:** Lines 57, 60

### K19. "Spends nothing" cannot hold for a paste in a chat - Severity: Nit

- **Reviewer Lens:** `egm-design`
- **Affected Scope:** Line 70, Done-when 11
- **Discrepancy:** The chat reply itself is a model call.
- **Recommendation:** "reads and reviews nothing again".

### K20. Add-card cases left unspecified - Severity: Nit

- **Reviewer Lens:** `egm-design` (also Stage 5 Z6)
- **Affected Scope:** Line 68
- **Discrepancy:** A second Add while one runs; no model connected yet; a page that cannot be read.

### K21. A job found by two searches is outlined twice in Today - Severity: Nit

- **Reviewer Lens:** `egm-design`
- **Affected Scope:** Line 62 (components/shell/today.tsx:84-95)

### K22. Source label for careers-page boards; "Posted within a month" is a no-op on Listed - Severity: Nit

- **Reviewer Lens:** `egm-design`
- **Affected Scope:** Lines 32-33

### K23. Lines 62-64 sit under "One chat per job" but are not about it - Severity: Nit

- **Reviewer Lens:** `egm-structural`

### K24. Format drift: "Words" vs #82's "Terms", issue reference styles, a link into node_modules - Severity: Nit

- **Reviewer Lens:** `egm-structural`
- **Affected Scope:** Lines 3, 5, 13, 210, 310-314
- **Discrepancy:** The `node_modules` link breaks on GitHub and in a fresh checkout.

### K25. Done-when 17 and 18 name no check; the benchmark checklist is unlinked; "Listed" repeats in the shelf table - Severity: Nit

- **Reviewer Lens:** `egm-structural`
- **Affected Scope:** Lines 41-47, 224, 232, 250-251

### K26. Wording - Severity: Nit

- **Reviewer Lens:** `egm-style`
- **Discrepancy and recommendation:**
  - 3: "built in that order".
  - 9: "one search at a time".
  - 11: "leave the list without the user acting", with a link to the shelves.
  - 16: drop "nothing more".
  - 19: "stale" is unused before line 85.
  - 26: "Deleting a search does not remove its jobs".
  - 35: "It shows the review, the documents written for the job, the stage, and the job's buttons".
  - 50: "the next time a page loads".
  - 57: "creates it on first use"; say "only button that leaves the page" once.
  - 58: the mockup is mentioned twice.
  - 60, 61, 69: "as today" clashes with the Today panel; "no model call"; "The user stays in that chat".
  - 64: "built from the job row".
  - 70: "identical after trimming".
