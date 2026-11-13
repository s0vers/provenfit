# Round 2, Stage 8: Intermediate Zoom Out

**Target:** `docs/designs/83-a-jobs-page-and-one-conversation-per-job.md` (lines 1-314, full file). The reviewer read it together with the round-2 reports from Stages 5, 6 and 7.

**Reviewer status:** `egm-zoom-out` completed. The Elephant checked the claim that `doWithJob` gates on a connected provider (app/actions.ts:189), refuses when the chat is busy (:191), and writes a user message (:195) before it starts a task. That claim holds.

**Verdict:** the earlier stages found the plan's real problems. Taken together, though, their fixes would add about six mechanisms the plan does not need, and one of them (Z1's listing option) conflicts with the code. Three simple rules replace most of them:

1. A page button that calls no model is a plain server action.
2. Only the three hosted-board APIs close jobs because a job stopped appearing.
3. The age rule reads `first_seen_at`.

## Findings

### N-A. Job chats cannot be opened under #82: merge Z1, K1, K7 and K12 into one edit - Severity: Blocker

- **Affected Scope:** Lines 5, 58, 92, 125, 204, 245, 266, 273-274
- **Recommendation:** make one combined edit:
  - Line 5 names the four #82 paths that must accept `job`: `findThread`, `listThreads`, the chat page and the chat-exists check.
  - The job header keeps Chats, New chat and Delete, and drops only the rename.
  - Deleting a job chat means the next Discuss makes a new one.
  - Add `app/chat/[id]/page.tsx` to Files and to commit 8.
  - Extend Done-when 12 so that `/chat/<job chat id>` renders.
- **What to cut:** Z1's rule "list a job chat once it holds a user message". `doWithJob` writes a user message on every button press, so every press would pass the rule. List job chats like any other chat. N-B keeps that list from flooding.

### N-B. Page buttons that call no model should not run as chat tasks - Severity: Major

- **Affected Scope:** Lines 57, 60-61, 203, 206, 284
- **Discrepancy:** `unfit` goes through `doWithJob`, and `learn_from_feedback` with no reason makes no model call. Because of that route, a verdict that needs no model:
  - fails before a model is connected;
  - is refused while the job's chat is busy;
  - creates a job chat, so triaging 50 jobs makes 50 chats.
- **Recommendation:** make Not a fit, Pin and the stage move plain server actions that write to the job. Not a fit calls `rejectJob(jobId, null)` and then reranks. Only buttons that call a model run in the job's chat and create it. `jobNote` mentions the verdict, so a reason can still be given in that chat. Fold in C6: list the row's buttons once, each marked "model, runs in chat" or "direct". This settles C3, K18 and Z1's worry about the list flooding.

### N-C. Board closing: keep Z2's reconciliation and K3's limit, cut the rest - Severity: Major

- **Affected Scope:** Lines 133-138, 263, 300
- **Recommendation:**
  - Compare against the current listing on each successful read, not against a "before" set that `failBoard` wipes.
  - Only Greenhouse, Lever and Ashby close a job because it stopped appearing. A careers-page job closes only when `read_posting` says the page is closed.
  - Cut Z2's job-count threshold. The hosted APIs return whole lists, and Risk line 300 covers the rest.
  - Cut Z2's new index. The existing unique `(source, external_id)` index already serves a prefix range.
  - Cut K3's N-consecutive-misses rule, which adds new state.
  - Cut Z5's closure-reason column. "The latest reading wins" is enough once careers pages cannot close by absence.
  - Add one sentence saying what `board_postings` is. This also clears up C5.

### N-D. Age by `first_seen_at`, with no new column and no special case - Severity: Major

- **Affected Scope:** Lines 46, 49, 86, 301
- **Discrepancy:** K2 is a concrete break, so it is valid to raise against the settled age shelf.
- **Recommendation:** have the Older rule read `first_seen_at`. By the plan's own definition, `posted_at` is never later than `first_seen_at`, so `first_seen_at` is always the later of the two dates. A newly connected board's jobs then stay Listed for 21 days, and Risk 301 goes away for every source. `posted_at` still drives the date sort and Posted within. Cut the board-only exemption.

### N-E. K5 stands as written - Severity: Major

- **Affected Scope:** Lines 44, 52, 53
- **Recommendation:** Today and the daily run take jobs that are Listed and not closed. Without this the change regresses `topMatches`, which filters closed jobs out today. Add it to Done-when 5.

### N-F. K4: take the first option only - Severity: Major

- **Affected Scope:** Line 44
- **Recommendation:** an application keeps a job Listed in any stage except `rejected`. Cut the archive action, which would add a new verb and a new state.

### N-G. Z3 and Z4 are one cost problem; cut the elaborate fixes - Severity: Major

- **Affected Scope:** Lines 112, 228, 279
- **Discrepancy:** today a verdict reranks one search. `rankJobs()` reranks every job, with nearest-neighbour subqueries for each row, on every Not a fit press.
- **Recommendation:** add "one Not a fit press" to Measure first. If it misses the budget, `rankJobs()` with no ids ranks only Listed jobs, which also settles Z4. Cut the HNSW-neighbour rerank and the snapshot paging. Downgrade the cursor issue to Nit: the row a page Not a fit removes leaves the list anyway, and the client can skip a `jobId` it has already shown.

### N-H. Missed by earlier stages: page buttons have no defined target between commit 4 and commit 8 - Severity: Major

- **Affected Scope:** Lines 203, 262, 266
- **Discrepancy:** commit 4 deletes `doWithJobFromPage` and sends page buttons to "the job's chat", but `jobThread` arrives only in commit 8. In commits 4-7, which are each meant to build and pass, page buttons have nowhere defined to run. Commit 6's `/jobs` rows depend on them.
- **Recommendation:** commit 4 drops `search` but leaves page buttons as #82 leaves them. Commit 8 switches them to the job's chat and deletes `doWithJobFromPage`. In the same way, `topMatches` keeps its current closed and unfit filters until commit 6 swaps in the shelf condition. This merges K17 and C7.

### N-I. K6: undo, but smaller - Severity: Major

- **Affected Scope:** Lines 61, 281
- **Recommendation:** add a **Move back** button on Not a fit rows. It deletes the verdict and ranks that one job. Drop K6's "delete pending learning": a page verdict has no reason, so it never creates a learning. If even this is too much, delete line 281's implication that an undo exists.

### N-J. K8: pin on paste, don't review - Severity: Major

- **Affected Scope:** Lines 68, 70
- **Recommendation:** when the pasted link is already stored, pin the stored job. Cut "review if unreviewed", which contradicts "spends nothing". The row already offers Review.

## Downgrades and cuts

- **K11:** downgrade to Nit. Add one Words entry for "shelf" and change the wording "a board stopped listing it". Cut "bold shelf names everywhere".
- **K14:** cut. The reasons for the choices already sit beside them at lines 92, 196-198 and 210.
- **K15:** downgrade to Nit. Add one Risks line pointing to `pg_dump` in README.md:122, to run before migrations 2-4. Cross-reference line 197 for prompt injection.
- **C1, C2, C11, C12:** keep C1 as one short "Today" paragraph. Link C2 and C12 out to ARCHITECTURE.md and DESIGN.md. Gloss only "facts" from C11. A full glossary would conflict with Z12.
- **C4 and K10:** merge. The Proof filter values become "all proven", "not all proven" (any open or missing) and "not reviewed".
- **K9:** downgrade to Nit. Name the marks on line 35.
- **Z6 and K20:** downgrade to Nit, in one sentence. A second Add is refused while one runs. Add tasks with no chat get the same restart cleanup that `runningTask` does (tasks.ts:72-85).
- **Z7:** cut.

## Also missed at plan level

- **Nit: where the Add task's result lives.** A task with no chat has no message to hold its card. Either the task's end event carries the `jobId`, or the id goes in `tasks.progress` so the card survives a reload. Say which. A pinned job stays on `/jobs` either way.
- **Nit: `jobs.last_seen_at` already exists** (save.ts:28). Name it in follow-up #92 so that work does not add a column.

## Conflicts between recommendations

| Conflict                                                                         | Resolution                           |
| -------------------------------------------------------------------------------- | ------------------------------------ |
| Z1 "list once it holds a user message" vs `doWithJob` writing one on every press | N-B                                  |
| Z2 threshold and Z5 reason column vs K3                                          | K3's limit makes both unneeded (N-C) |
| K8 "review on paste" vs line 70 and K19                                          | Pin only (N-J)                       |
| Z3 neighbour rerank vs Z4 listed-only                                            | One budgeted rule (N-G)              |
| K6 learning removal vs a page verdict having no reason                           | Drop the removal (N-I)               |
| Z12 "less detail" vs C5 and C11 "more glosses"                                   | Link out; gloss only C1 and "facts"  |
| K14 and K15 adding sections vs anti-bloat                                        | Cut K14, shrink K15                  |

## Priority order for the revision

1. N-A
2. N-B
3. N-H
4. N-C
5. N-D
6. N-E
7. N-F
8. N-G
9. N-I
10. N-J
11. The Nits.
