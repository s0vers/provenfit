# Stage 8: Intermediate Zoom Out

**Target:** `docs/designs/83-a-jobs-page-and-one-conversation-per-job.md` (lines 1-93, full file), read with the Stage 5, 6 and 7 reports.

**Reviewer status:** `egm-zoom-out` completed.

**Verdict:** The plan still fails the zoom-out standard. Z1 (who owns rank, review and application) is still open, and applying all ~60 earlier recommendations would make the plan bigger, not clearer: about half refine sub-features that should be cut. A smaller plan delivers the Why.

## Findings

### N1. The recommendations together would bloat the plan; cut three sub-features instead of fixing them - Severity: Major

- **Affected Scope:** Lines 9, 18, 31, 33-47, 56, 58, 62-64, 84-85, 89-90
- **Discrepancy:** Most recommendations patch three sub-features the Why does not need:
  - ageing and trimming (Z3, Z10, Z11, C5, C9, C17, K6, K11, K12, K15, part of K2);
  - cross-source grouping with `same_as` (Z4, K8, K16, part of Z13, part of K2);
  - feed closure after 14 days unseen (Z6, half of K7).
    Applying them adds a state precedence order, a definition of "untouched", a nullable embedding and trimmed-job page, normalised company/title/location/URL, a group key and canonical resolver with a measured false-merge rate, and per-feed query timestamps: roughly a second and third plan inside #83.
- **Rationale:** The Why asks for a list of every job and a place to talk about one. Keyset paging handles thousands of rows, and the 5,000-job seed measures exactly that. Trimming saves unmeasured storage; cross-source grouping is not proven safe within one company (K8); the feed rule is wrong for tag- and title-queried feeds (Z6).
- **Recommendation:** Move to "Not doing", matching #82's format: the ageing table, Keep, New, the age-limit setting, trimming, cross-source grouping, and feed closure by absence. Keep the cheap reliable closure signals: a successful board refresh that no longer lists the job (from `saveBoard`'s diff, reopened on a later sighting) and `read_posting`'s closed flag. Sort by date, "posted within" and a Closed filter cover visibility; the posting already carries `postedAt`, `remote` and `salary` (lib/jobs/posting.ts:7-15). About 20 findings then disappear.

### N2. Settle Z1 and Z2 first, as one decision; drop Z2's "stay per search" option - Severity: Major

- **Affected Scope:** Lines 17, 24, 53, 59-61, 66, 70-71, 78
- **Discrepancy:** Per-search ownership with one chat per job is self-contradictory: the job chat would file a resume under an arbitrarily chosen search, since `rankMatches` reads no search criteria. Today `rankAllSearches` (matches.ts:110-113) also ranks the same job once per search that holds it.
- **Recommendation:** One data decision: rank, note, review, `reviewed_at`, stale, application and "not a fit" (`subject_kind 'job'`) belong to the job; `matches` means "this search found it". Then Z5, Z8, K4, K5, C1, C7, K19's PDF path and the search-less added job resolve or reduce to deleting a line, and the "Added by you" search (read-posting.ts:22) can go. Decide this before any other edit. The alternative, per-search ownership, means keeping the "Added by you" search, which already gives added jobs a home.

### N3. Missed by earlier stages: the plan never states its spine, that a job is addressed by its id alone - Severity: Major

- **Affected Scope:** Lines 17, 19, 22, 24, 25, 71, 78; Data section
- **Discrepancy:** Every job surface is keyed by (search, jobId) today: `jobNamed` (app/actions.ts:141), `loadJob`, `doWithJob`, `doWithJobFromPage`, `moveApplication` (actions.ts:474), `pdfPath`, and `/jobs/[search]/[jobId]`. The plan changes this piecemeal (a new address, an implicit search for skills, `jobById`, rebuilt Applications) without saying the identity changes.
- **Recommendation:** One Design line: "A job is addressed by its id everywhere: pages, actions, skill input, PDF paths. A search is only a reason the job was found." One Done-when check: no action or skill takes a search to find a job.

### N4. Earlier recommendations that conflict - Severity: Major

- **Discrepancy and recommendation:**
  - K6 (trim Closed too) vs Z3 (drop trimming): choose Z3.
  - K8 (stricter grouping) vs Z4 (defer grouping): defer.
  - K11, C5, K15 refine a table Z3 removes: moot.
  - K12 (nullable embedding, trimmed page): moot.
  - K9 (cap, estimate, few-at-a-time for multi-link add) vs a one-link-or-one-posting Add card, which is what `read_posting` already accepts (read-posting.ts:112-118) and needs only the existing cost display.
    Apply the cuts first, then go through the remaining findings once.

### N5. K10's fix adds a rule; a simpler one exists - Severity: Nit

- **Affected Scope:** Lines 19, 22
- **Recommendation:** Job buttons run in the job's chat and never navigate; only Discuss navigates. Results show in the row's detail and in the job chat. This keeps #82 line 17's promise without `doWithJobFromPage`'s redirect (actions.ts:215-224).

### N6. K1 and K2 should be Major, not Blocker - Severity: Nit

- **Discrepancy:** The series uses a compact format; #82 carries no Alternatives or Risks section and relies on "Not doing" plus "Measure first".
- **Recommendation:** Meet them in proportion: the "Not doing" list from N1, with one reason per deferred feature, is the alternatives record; one or two risk lines for the automatic closing that remains; a "Measure first" section (K22, C18) for the 5,000-job seed that also times `rankMatches` running over every job, the real growth cost.

### N7. "Added by you" is already the label for facts the user types - Severity: Nit

- **Affected Scope:** Lines 29, 61
- **Discrepancy:** `addFact` names its documents "Added by you" (lib/knowledge/facts.ts:85).
- **Recommendation:** Keep it if the shared meaning is intended; otherwise use "Added".

## The smaller plan that delivers the Why

1. **Data:** job-owned rank, review, application and "not a fit"; `matches` as membership; one migration that keeps the newest review and stage and unions documents; thread kind `job` (renaming the unused `match`); `closed_at` from a successful board diff and from `read_posting`, reopened on sighting; the "Added by you" search removed.
2. **`/jobs`:** one row per stored job, keyset paged. Filters: search, stage, proven/open, source, Closed, Not a fit, remote, posted within. Sort by rank or date. Rows open in place from `jobById`.
3. **Job chat:** Discuss on every job row; header from the mockup; job summary in each reply; skills get the job implicitly; buttons run there without navigating.
4. **Addresses:** `/jobs/<jobId>` with redirects from the old ones; Applications and morning-report rows reuse the same row.
5. **Add a job:** one link or one posting's text on `/jobs`, through the existing `read_posting`.
6. **Not doing:** ageing, Keep, New, trimming, cross-source grouping, feed closure by absence, multi-link add.

## Earlier findings that stand regardless of the cuts

Z1, Z2 (first option), Z5, Z7, Z9, Z12, C2-C4, C6, K13, K14, K17, K18, K19, K20, K22.
