# Consolidated review: #83 A Jobs page, and one conversation per job

**Target:** `docs/designs/83-a-jobs-page-and-one-conversation-per-job.md` (93 lines)
**Run:** EGM review, consolidated (uninterrupted) preset, one round per stage, review only: no findings resolved, the design doc unchanged.
**Split:** no "Implementation Plan" header; FeatureRange 1-48, DetailedRange 49-93 (taken at `## Design`).
**Goldfish context:** #82 plan, AGENTS.md, ARCHITECTURE.md, DESIGN.md, `design/mockup-chat-first.html`, and the code under `lib/`, `app/`, `components/`, `test/`, `e2e/`. Stage 6 read the document alone.

## Stage status

| Stage                      | Reviewers                                         | Status    | Report                                                                   |
| -------------------------- | ------------------------------------------------- | --------- | ------------------------------------------------------------------------ |
| 5 Initial Zoom Out         | zoom-out, inventive-catalyst                      | completed | [zoom_out_report.md](zoom_out_report.md)                                 |
| 6 Comprehension            | comprehension                                     | completed | [comprehension_report.md](comprehension_report.md)                       |
| 7 Critic                   | design, structural, style                         | completed | [critic_report.md](critic_report.md)                                     |
| 8 Intermediate Zoom Out    | zoom-out                                          | completed | [intermediate_zoom_out_report.md](intermediate_zoom_out_report.md)       |
| 9 Implementation Readiness | implementation-readiness, codebase-details, style | completed | [implementation_readiness_report.md](implementation_readiness_report.md) |

Every reviewer ran. The Elephant spot-checked the load-bearing code claims and all held: `rankMatches` reads no search criteria; `failBoard` deletes a board's listings on any error; `deleteSearch` cascades through `matches` to `applications`; `dailySearchResult.reviewed` has no job id; `matches.stale` is written by lib/learning/questions.ts.

## Verdict

**Not ready to build.** The direction holds up under every lens: one row per job, one chat per job and one review per job match how the user thinks about jobs. But the plan only moves part of the model over to the job. Reviews move to the job. Rank, applications (stage, documents, prep) and "Not a fit" stay keyed on the per-search match. Most Blockers come from that half-step. The plan also carries three sub-features the Why does not need: ageing and trimming, grouping the same role across sources, and closing feed jobs that go unseen. These sub-features account for about a third of all findings.

The recommended order is to make the data decision (A1), cut the three sub-features (A2), and then work through what remains. Stage 8 lays out a smaller plan that still meets the Why.

## Action items

### 🔴 Blockers

**A1. Decide who owns rank, review, application and "Not a fit": the job.**

- **Lines:** 17, 21, 59-61, 66, 70-71, 78
- **Problem:** Rank and review do not depend on the search.
  - `rankMatches` ranks against the facts, global "not a fit" and global learnings.
  - `reviewPosting` takes only the posting and the facts.
- **The plan contradicts itself:**
  - Line 60 moves reviews to the job.
  - Line 71 serves "the review from the best-ranked search".
  - Line 78 gives skills "its best-ranked search", which is an arbitrary tie-break.
  - Line 61 "ranks an added job against every search", which requires match rows the plan says it doesn't need.
- **Applications are keyed per match,** through `applications.match_id`, which is unique and cascades. That allows:
  - two stages and two sets of documents for one job;
  - documents that seem to vanish when the best-ranked search changes;
  - no home at all for an added job that has no search.
- **"Not a fit"** is `subject_kind 'match'`, so it cannot hide a job in every search.
- **Fix:** move these to the job, or a 1:1 job-keyed table: rank, note, review, `reviewed_at`, stale, the application, and feedback (`subject_kind 'job'`). `matches` then only means "this search found it".
- **Add these lines to the plan:**
  - "A job is addressed by its id everywhere: pages, actions, skill input, PDF paths."
  - The migration, which keeps the newest review and stage, unions documents, and rekeys feedback.
  - The list of affected readers and writers:
    - lib/jobs/review.ts
    - lib/learning/questions.ts
    - lib/skills/reevaluate.ts
    - `keptRate`
    - `topMatches`
    - `listApplications`
    - daily-search
    - interview-prep
    - lib/applications/*
    - app/api/documents/route.ts
    - e2e/seed.sql
  - How the Kept-rate definition changes.
- **What it resolves:** Z5, Z8, K4, K5, C1, C7, R5, R6 and R17 then shrink to a line each.

**A2. Removing the "Added by you" search would cascade-delete added jobs' data.**

- **Line:** 61
- **Problem:** Deleting that search cascades through `matches` to `applications`, taking reviews, documents and prep with it.
  - Old chat cards keep `search: "Added by you"`, and their PDF links resolve through `findSearch`, so they would 404.
- **Fix:** order the migration as follows:
  1. Set `added_by_user`.
  2. Move reviews and applications, as in A1.
  3. Delete the search.

  Also state:
  - what happens to stored PDF links;
  - `read_posting`'s `search` input;
  - `readPostingResult.search`.

**A3. The list's keyset index cannot be built as written.**

- **Lines:** 65, 70, 82
- **Problem:** "rank desc, first seen desc, id" spans `matches` and `jobs`, and "best rank across searches" is an aggregate.
- **Fix:** with A1, rank lives on `jobs`. Then give:
  - the index for each sort order, including the date sort;
  - the cursor type for each sort order;
  - the `listJobs` filter and row types (R16).

### 🟡 Major

**A4. Cut three sub-features into "Not doing", with one reason each.**

- **Lines:** 9, 18, 31, 33-47, 56, 58, 62-64, 84-85, 89-90
- **Problem:** each of the three needs a second plan's worth of rules to be safe.
- **Ageing and trimming:**
  - It has eight overlapping states, no precedence, and "untouched" is undefined.
  - Pressing Discuss pins a job forever.
  - A posting dated 25 days ago is hidden the moment it arrives.
  - Most feed jobs close before they reach "Older", so they are never trimmed.
  - Unattended reviews count as "worked on", pinning about 1,000 jobs per search per year.
  - Trimming breaks `embedding not null`, its HNSW index, ranking, and links in old chats.
  - Nobody has measured the storage it would save.
- **Grouping the same role across sources (`same_as`):**
  - The 0.95 threshold was tuned across different companies, and matches.ts:68 itself warns that one company's postings share boilerplate. Senior and Staff versions of a role, or one title in two cities, would merge.
  - The plan does not say which member owns the chat, review or stage.
  - Today's `topMatches` is not grouped, so Discuss on a duplicate opens a second chat.
  - Company names and URLs differ between sources.
- **Closing feed jobs unseen for 14 days:**
  - Remote OK and Jobicy query by tag, and Himalayas by title. Jobs from searches that are paused, not daily, or deleted therefore close while still open, and so does every job when the machine is off for two weeks.
- **Fix:**
  - Keep the "posted within" filter, the date sort and a Closed filter for visibility.
  - Keep `read_posting`'s closed flag.
  - Keep board closure, under A5.
- **What it resolves:** Z3, Z4, Z6, Z10, Z11, C5, C9, C17, K6, K8, K11, K12, K15, K16, R10, R11, R12, R21, and part of K2 and K7.

**A5. Board closure must not fire on a failed read, and it needs a reopen path.**

- **Lines:** 55, 84
- **Problem:** `failBoard` deletes all of a board's listings on any error, so one timeout would close every job from that company.
- **Fix:**
  - Close from `saveBoard`'s diff, only on a successful read, matching the `companies` external_id prefix.
  - Clear `closed_at` when the job is seen again.
  - Add a Done-when line: "a failed board read closes nothing".
- **Findings:** Z7, K7, R9.

**A6. Deleting a search must not delete chats, and the jobs outlive it.**

- **Line:** 66
- **Problem:** this silently destroys conversations, against #82's precedent of asking first and keeping what was stored.
- **Fix:**
  - Remove line 66.
  - State that `/jobs` lists jobs, not matches.
  - With A1, deleting a search removes only membership.
- **Findings:** Z5, C7, R17.

**A7. Say how the job chat hands the job to skills.**

- **Lines:** 76-78
- **Problem:** every job skill's zod input requires `search` and `jobId`. `reply()` passes the model's input straight to `runSkill`, and changing the schemas changes the cached tool list.
- **Fix:**
  - Name the mechanism. For example: `SkillContext.job` set when `thread.kind = 'job'`, with the schema fields optional.
  - Name the job-summary builder.
  - Say what the "Not a fit" button sends outside a job chat.
- **Findings:** R7, R8.

**A8. Skill buttons on a page should not navigate.**

- **Lines:** 19, 22
- **Problem:** Review, I applied and Not a fit, pressed on `/jobs`, would send the user into a chat in the middle of triage.
- **Fix:** job buttons run in the job's chat and stay in place, and only Discuss navigates. This is Stage 8's single rule, chosen over K10's split.
- **Findings:** K10, N5.

**A9. The Add card: one link or one posting, deduplicated by a normalised address.**

- **Lines:** 29, 31, 87
- **Problem:**
  - A multi-link add spends money with no cap, no estimate first and no rule for partial failure, against ARCHITECTURE's rule that a cost is shown first.
  - "Matched by address" misses board copies: a paste is stored as `source 'pasted'` under its raw URL.
- **Fix:**
  - Take one link or one posting, which `read_posting` already accepts.
  - Look up `jobs.url` normalised through `samePage` across all sources, and map hosted-board links through `boardFromLink`.
  - Say which thread the task reports into.
- **Findings:** K9, R13, N4.

**A10. Name the routing approach for `/jobs/<jobId>` and the redirect.**

- **Lines:** 24, 86
- **Problem:**
  - Next.js rejects `[search]` and `[jobId]` as different slug names at the same level.
  - `pdfPath(search, jobId, kind)` is still keyed by search.
- **Fix:** check `node_modules/next/dist/docs/` as AGENTS.md requires, then state the approach.
- **Findings:** K19, R14.

**A11. Morning report rows need job ids.**

- **Line:** 23
- **Problem:** `dailySearchResult.reviewed` holds no job id, so its rows cannot open.
- **Fix:**
  - Add `jobId` to the schema and to its producer.
  - Say how reports already stored without it render.
- **Finding:** R15.

**A12. Add the missing plan sections, in proportion to the series format.**

- **Problem and fix:**
  - **"Not doing":** add it, using A4's list with one reason per item. This also serves as the alternatives record, which K1 asked for.
  - **Risks:** add one or two lines for the automatic closing that remains.
  - **"Measure first":** add it as #82 has one. It should cover the 5,000-job seed, a trunk baseline, the server response for `/jobs` on the first and a filtered page, and the time `rankMatches` takes once it ranks every job.
  - **Line 82:** replace "correctly" with checks:
    - no job appears twice or is skipped across pages;
    - every filter returns only matching rows;
    - both sort orders hold across a page boundary.
- **Severity note:** K1 and K2 were rated Blocker under the feature-spec standard. Stage 8 argued, and this report agrees, that the compact series format meets them through "Not doing" plus "Measure first". They are rated Major here.
- **Findings:** K1, K2, K3, K22, C18, R19, N6.

**A13. Make the remaining spec text consistent.**

- **Filters:** list them once. They are now spread over lines 14, 15, 41-43 and 47, and line 15 says "a filter" where the table names three. (K13, C8)
- **Default list:** "every job Provenfit holds, one row per job; hides Not a fit and Closed by default". (K14)
- **"Open":** don't use it for a listing state. AGENTS.md reserves it for amber requirements. (K15; moot if A4 removes the state table)
- **Job, posting and role:** define them once. (K16)
- **Line 9:** support the figure with a real count, or drop it. (K17)
- **Undefined terms:** define or link board/feed, proven/open, proof strip, facts, stage and stale. (C2, C3, C11)

**A14. Add a file list, a commit order and a test per Done-when line.**

- **Lines:** 49-93
- **Commit order:** schema, then reviews and applications, then `listJobs`, then the UI.
- **Files, all implied but not named:**
  - a migration placed after #82's, which drops and re-adds the `threads.kind` check;
  - lib/db/migrations/index.ts
  - app/jobs/page.tsx
  - app/jobs/[jobId]/page.tsx
  - components/shell/rail.tsx
  - components/results/job-path.ts
  - components/results/job-row.tsx
  - lib/settings/index.ts, if any setting survives A4
  - lib/jobs/boards/refresh.ts
  - lib/skills/results.ts
  - e2e/seed.sql
  - test/read-posting.test.ts, which asserts "Added by you"
- **Missing tests:**
  - "Not a fit" hides a job across searches;
  - the migration keeps the newest review;
  - a stage survives across searches;
  - Discuss on a job found by two searches opens one chat;
  - an added job with no searches;
  - `read_posting` writes `closed_at`.
- **Findings:** R18, R20, Z13.

**A15. Comprehension gaps a fresh reader hits.**

- **Line 5:** say what #82 provides that this plan relies on. (C6)
- **Lines 20 and 23:** link `design/mockup-chat-first.html` and the DESIGN.md entries for proof strip and job row. (C4, K18)

### 🟢 Nits

**A16.** Reuse the unused `threads.kind 'match'` by renaming it to `job`. Confirm that #82 leaves `threads.subject_id` as a uuid. (Z9, R22)

**A17.** Add `Domain` (Match, Application, Feedback, Thread) to the ARCHITECTURE.md update list on line 91. (Z12)

**A18.** Two fixes to "Title at Company":

- Give a fallback for when company is empty, since pasted text can leave it blank.
- Say whether the user can rename the job chat.

(K20)

**A19.** "Added by you" is already the label `addFact` gives typed facts. Keep it only if the shared meaning is intended. (N7, K23)

**A20.** Update the comment at lib/ai/untrusted.ts:16 to match the new rule placement, and say how much posting text the chat sends. (R23, C14)

**A21.** Code-reference accuracy:

- `loadJob` already calls `matchDetail`, so `jobById` replaces `matchDetail` itself.
- `read_posting`'s closed flag already exists, so this plan only needs to save it.

(R24, R25, C13)

**A22.** Wording passes from Stage 7 (K23) and Stage 9 (R26), and the code-level lines 65, 72 and 78. (Z14, C15, C16)

**A23.** "Proven or open" is undefined for a job not yet reviewed. "Posted within" is undefined when a posting gives no date. (K21, C12)

## Traceability matrix

| Action | Raw findings                                                                                          |
| ------ | ----------------------------------------------------------------------------------------------------- |
| A1     | Z1, Z2, K4, K5, C1, R1, R2, R3, R5, N2, N3                                                            |
| A2     | R4, Z2 (added jobs), K5                                                                               |
| A3     | Z8, R6, R16, R26 (line 65)                                                                            |
| A4     | Z3, Z4, Z6, Z10, Z11, C5, C9, C17, K6, K7 (feeds), K8, K11, K12, K15, K16, R10, R11, R12, R21, N1, N4 |
| A5     | Z7, K7 (boards), R9                                                                                   |
| A6     | Z5, C7, R17                                                                                           |
| A7     | R7, R8, C15, Z14 (line 78)                                                                            |
| A8     | K10, N5                                                                                               |
| A9     | K9, R13, C16, N4 (K9)                                                                                 |
| A10    | K19, R14                                                                                              |
| A11    | R15                                                                                                   |
| A12    | K1, K2, K3, K22, C18, R19, N6                                                                         |
| A13    | K13, K14, K15, K16, K17, C2, C3, C8, C11                                                              |
| A14    | R18, R20, Z13                                                                                         |
| A15    | C4, C6, K18                                                                                           |
| A16    | Z9, R22                                                                                               |
| A17    | Z12                                                                                                   |
| A18    | K20                                                                                                   |
| A19    | N7, K23 (line 29)                                                                                     |
| A20    | R23, C14                                                                                              |
| A21    | R24, R25, C13                                                                                         |
| A22    | K23, R26, Z14, C15, C16                                                                               |
| A23    | K21, C12                                                                                              |

C10 (undefined UI and system terms such as rail, Today panel and task) is accepted as is. These plans are read alongside ARCHITECTURE.md and DESIGN.md, which define those terms.

## What holds up

- `unique (kind, subject_id)` gives one chat per job.
- `read_posting` already detects closed postings.
- `jobs.last_seen_at` is already updated on every save.
- Wrapping posting text with `untrusted` follows the existing pattern, and placing its rule beside the block keeps the instructions cached.
- One `jobById` in place of `matchDetail` for both the page and the in-place detail is a real simplification.
- The Done-when list is mostly measurable, and the 5,000-job seed is the right test of list speed.
