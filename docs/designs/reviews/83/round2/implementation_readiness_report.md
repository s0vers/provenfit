# Round 2, Stage 9: Implementation Readiness Test

**Target:** `docs/designs/83-a-jobs-page-and-one-conversation-per-job.md` (DetailedRange 72-314: Design, Measure first, Done when, Implementation plan, Not doing, Risks, Follow-ups)

## Reviewer Status

| Reviewer                       | Standard                          | Status                                                                              |
| ------------------------------ | --------------------------------- | ----------------------------------------------------------------------------------- |
| `egm-implementation-readiness` | implementation-readiness-standard | completed                                                                           |
| `egm-codebase-details`         | implementation-readiness-standard | completed (the first attempt stopped on a usage limit; it was resumed and finished) |
| `egm-style`                    | none                              | completed                                                                           |

**Verdict from both technical reviewers: not ready.** Most of the plan is concrete and matches the code, but a few mechanisms are left for the implementer to design. Neither reviewer reopened a settled decision.

**Claims the reviewers verified:**

- The schema, as the plan describes it.
- `closed_at` is never written today.
- `read_posting`'s `pasted` source and its hash of the text.
- `rankMatches` and `reviewPosting` take no search.
- Next redirects run before the filesystem and return 308; the regex parameter syntax is valid.
- The callable cap is exactly 22: 18 skills plus 4 chat tools.
- `z.object` drops unknown keys.
- `tasks.thread_id` can be null.
- The untrusted.ts comment.
- The mockup header.

**Claims the Elephant spot-checked, all of which hold:**

- `savePostings` inserts `jobs` without `posted_at` (save.ts:43).
- `messagesIn` drops a card that fails `skillResult.safeParse` (lib/threads/index.ts:90).
- `writtenFile` returns null without `search` (conversation.tsx:262).
- The setup step counts any search as done (setup.ts:93).

## Prioritized Findings

### R1. Job chats fail #82's chat page, list and action check - Severity: Blocker

- **Reviewer Lens:** both technical reviewers (same as Stage 5 Z1 and Stage 7 K1)
- **Affected Scope:** Lines 5, 92, 125, 204, 266, 273-274
- **Discrepancy:** As #82 specifies them (#82:44-45, 68, 72, 76):
  - `findThread` returns only general and report chats.
  - `listThreads` lists only general and report chats.
  - `app/chat/[id]/page.tsx` shows not-found for any other kind.
  - The action helper's chat-exists check fails for any other kind.

  So Discuss goes to a 404, a button pressed in a job chat answers "That chat was deleted.", and job chats never appear in the list. Line 5 says job chats appear in "#82's list", but that list excludes them.

- **Recommendation:** Widen all four in commit 8. Add them to Readers and writers and to Files. Say what replaces #82's rename field and Delete in a job chat.

### R2. `posted_at not null` with no default breaks every job insert in commits 1-4 - Severity: Blocker

- **Reviewer Lens:** `egm-codebase-details` (verified)
- **Affected Scope:** Lines 86, 102, 116, 259, 263
- **Discrepancy:** Migration 1 adds the column in commit 1. Until commit 5, `savePostings` inserts without it (save.ts:43-46). So every `find_jobs` and `read_posting` call fails, and so does every test that seeds jobs. That breaks "each commit passes its tests".
- **Recommendation:** Move the `posted_at` write into commit 1, or give the column a default.

### R3. The Add card's task has no channel for its result or cost - Severity: Blocker

- **Reviewer Lens:** both technical reviewers (codebase-details: Blocker; readiness: Major) (also Stage 5 Z6, Stage 8 Nit)
- **Affected Scope:** Lines 68, 126, 191, 265
- **Discrepancy:** A task with no chat writes no message, and nothing else can carry the result:
  - `TaskEvent` has no result payload (tasks.ts:4-26).
  - `tasks` has no result column.
  - `turnsSpent` and `lastFailure` are keyed by chat.
  - `runningTask` searches by chat only.

  "Finds it by its kind" names no kind string and no function. It also does not say whether two Add tasks can run at once, or what closes an Add task left orphaned by a restart.

- **Recommendation:** Name each of these:
  - the result channel: a `result` event carrying `jobId`, or a result column in a new migration;
  - the task kind, such as `add_job`;
  - a lookup function that includes `runningTask`'s check that this process still holds the task;
  - the per-task cost query;
  - the failure display;
  - one-at-a-time behaviour.

### R4. Commit order breaks readers of dropped columns and promises work before its parts exist - Severity: Major

- **Reviewer Lens:** both technical reviewers (also Stage 7 K17, Stage 8 N-H)
- **Affected Scope:** Lines 112-115, 259-266
- **Discrepancy:**
  - Commit 1 drops `matches.rank`, `note`, `review` and `stale`, but these readers still use them:
    - `listApplications` (lib/applications/index.ts:142-145), assigned to commit 2;
    - `topMatches` (matches.ts:119-126), assigned to commit 3, though `pick_jobs` uses it in commit 1;
    - `matchDetail` (review.ts:70-76), replaced only in commit 6;
    - `addMatches`, which inserts `rank`.
  - Commit 4 claims Done-when 6 and 7, and adds `app/jobs/[jobId]/page.tsx` rendering from `jobById`. But `/jobs`, `listJobs` and `jobById` arrive in commit 6.
  - Page buttons go to "the job's chat" in commit 4, but `jobThread` arrives in commit 8.
  - No commit wires the Listed-shelf rule into `topMatches` and the daily run, and no test covers spec line 53.
  - `pinned_at` and `posted_at` have no reader until commits 4 and 6, against AGENTS.md's "Earn every addition".
  - The four indexes are not assigned to a migration.
- **Recommendation:**
  - List every reader of the dropped columns in commit 1.
  - Move `jobById` into commit 4, or move Done-when 6 and 7 to commit 6.
  - Keep page buttons as #82 leaves them until commit 8.
  - Wire the shelf rule into `topMatches` and the daily run in commit 6, with a test.
  - Add each column and each index in the commit that first reads it.

### R5. Dropping `search` breaks files the plan does not list - Severity: Major

- **Reviewer Lens:** both technical reviewers
- **Affected Scope:** Lines 122-124, 129, 273-275
- **Discrepancy:**
  - components/conversation/conversation.tsx:
    - `writtenFile` returns null without `search` (line 262, verified), so every written document loses its PDF attachment in the reply.
    - `plain()` strips `(job …, search "…")` (line 245).
  - components/results/review.tsx:45, 70-72 shows buttons only when `search` is set, so the review card loses every action.
  - components/results/document.tsx:18-19, 75 and components/results/jobs.tsx:45 still pass `search`.
  - components/searches/delete-search.tsx:17, 30 tells the user that jobs, reviews and documents "go with it", which becomes false.
  - app/searches/page.tsx uses `searchTotals`.
  - lib/threads/reply.ts:28-36 tells the model to pass "the search name" to `review_job`, `read_posting` and the writers.
  - Skill descriptions mention search (review-job.ts:133).
  - evals/chat.eval.ts:125, 134 asserts `search`.
  - `workingOn` falls back to `search` (working-on.ts:20).
  - `lib/skills/*` and `test/*` are globs where the standard asks for paths. The tests that need changes:
    - test/write.test.ts
    - test/worker.test.ts
    - test/review.test.ts
    - test/documents.test.ts
    - test/find-pick.test.ts
    - test/skills.test.ts
    - test/threads.test.ts
    - test/tasks.test.ts
    - test/boards.test.ts
- **Recommendation:**
  - Name each file.
  - Give the new wording of the chat instructions and skill descriptions, kept within prompt-size.test.ts.

### R6. A required `jobId` drops every stored morning report card - Severity: Major

- **Reviewer Lens:** `egm-implementation-readiness` (verified)
- **Affected Scope:** Lines 123, 249
- **Discrepancy:** `messagesIn` drops a card that fails `skillResult.safeParse` (lib/threads/index.ts:90). Old reports would lose their whole card, not "render as plain rows". New required fields on the read-posting result would drop old cards the same way.
- **Recommendation:** Make `jobId: z.string().optional()` (and any new result field optional). daily.tsx renders a row without `jobId` as a plain row.

### R7. Board closing diffs against a "before" set that `failBoard` wipes - Severity: Major

- **Reviewer Lens:** `egm-implementation-readiness` (also Stage 5 Z2, Stage 8 N-C)
- **Affected Scope:** Lines 135-136, 241
- **Recommendation:** Reconcile against `jobs` on each successful read:
  - set `closed_at` on that board's prefix where the job is not in the new listing;
  - skip this when the read is empty;
  - use `LIKE system||':'||slug||':%'` with `%` and `_` escaped, because careers-page slugs are URLs that contain `:`.

  Add the case of a failed read followed by a drop to Done-when 8.

### R8. Migration 3 fails on orphan feedback - Severity: Major

- **Reviewer Lens:** `egm-implementation-readiness`
- **Affected Scope:** Line 104
- **Discrepancy:** `feedback.subject_id` has no foreign key. `deleteSearch` cascades `matches` away and leaves `'match'` feedback pointing at nothing. Those rows cannot be rekeyed, so the new check fails and the migration aborts.

  Separately, keeping only the newest "unfit" can lose the reason shown on the Memory page (learnings.ts:17-18).

- **Recommendation:**
  - Delete orphan `'match'` feedback. `learnings.feedback_id` is `on delete set null`, so the learning survives.
  - Carry the reason forward with coalesce, as `rejectMatch` does.
  - Add an orphan to Done-when 3's seed.

### R9. The migration test cannot run as described - Severity: Major

- **Reviewer Lens:** `egm-codebase-details`
- **Affected Scope:** Lines 236, 274
- **Discrepancy:** test/migrate-database.ts migrates to the latest schema in `beforeAll` for every test file (vitest.config.ts:26). Migrations use the module-level `pool` (migrate.ts:1, 10). A database seeded in the old shape therefore never exists.
- **Recommendation:**
  - Specify a second database, or a fresh schema plus a client parameter on `migrate`, and the seed.
  - Give the new expected migration count: 9 + #82's + 5.

### R10. A row's "work running, then its result" has no mechanism - Severity: Major

- **Reviewer Lens:** `egm-implementation-readiness`
- **Affected Scope:** Lines 60, 203, 206, 266
- **Recommendation:** The row follows `/api/tasks/<id>`, shows the step, and on `end` reloads `loadJob(jobId)`. A refusal shows in the row's existing alert.

  Stage 8 N-B adds a rule here: buttons that call no model (Not a fit, Pin, stage) skip the task entirely. Today `doWithJob` refuses before a provider is connected (actions.ts:189) and when the chat is busy.

### R11. `JobRow` props and data are unspecified - Severity: Major

- **Reviewer Lens:** `egm-implementation-readiness`
- **Affected Scope:** Lines 35, 192, 274
- **Discrepancy:** The row renders from five shapes:
  - `JobListRow`;
  - `topMatches` rows;
  - pick_jobs cards;
  - read_posting cards;
  - report rows.

  Stage, searches, closed and pinned exist only in `JobListRow`.

- **Recommendation:** Define the prop type and its optional fields, and say whether a card row loads the missing fields live.

### R12. The Today outline and the hidden Discuss have no data path - Severity: Major

- **Reviewer Lens:** both technical reviewers
- **Affected Scope:** Lines 57, 62, 266
- **Discrepancy:** Today is a server component in the layout and does not know which chat is open. `JobActions` reads `SendContext`, which carries no job id.
- **Recommendation:**
  - `Conversation` provides `jobId` in `SendContext`.
  - A client wrapper in Today matches `usePathname()` against a chat id returned per row.
  - Name components/shell/page.tsx or the chat page.

### R13. `/jobs` page mechanics are missing - Severity: Major

- **Reviewer Lens:** `egm-implementation-readiness`
- **Affected Scope:** Lines 140-185, 200-206
- **Discrepancy:** The plan gives:
  - no page size;
  - no server action that loads the next page;
  - no encoding of filters (URL params or client state);
  - no query for the Source options (boards that have jobs) or the Search options.
- **Recommendation:** Name `loadJobs(filters, after)`, the page size, the URL encoding, and the source-options query.

### R14. Duplicate paste still spends or still misses - Severity: Major

- **Reviewer Lens:** both technical reviewers (also Stage 7 K8, K19)
- **Affected Scope:** Lines 70, 188-191, Done-when 11
- **Discrepancy:**
  - Same text pasted twice calls `readHeader`, a fast-tier model call, before the hash check (read-posting.ts:97-105, 132).
  - A hosted-board link pasted twice is stored as `pasted` with `external_id = url`, so `findJobByLink`, which looks only at the `companies` key, misses it.
  - Greenhouse embed links carry the job as `?gh_jid=` or the `token` query, and Lever links can end in `/apply`. Neither has the job id "at the end of its path".
  - `samePage` takes a `URL`, not a string.
  - `addJob` always runs `review_job`, which spends on an unreviewed or stale stored job.
  - Done-when 11's "records no model call" cannot hold in a chat, because the chat turn is itself a model call.
- **Recommendation:**
  - Look up `('pasted', hash)` before `readHeader`.
  - Check both keys for links.
  - Define how the job id is extracted for each system.
  - On a hit, pin and skip `review_job`. Stage 8 N-J says pin and do not review.
  - Reword Done-when 11 to "no `read_posting` or `review_job` model call".

### R15. Age-limit setting needs a form, schema and action that the plan does not name - Severity: Major

- **Reviewer Lens:** `egm-codebase-details`
- **Affected Scope:** Line 220
- **Discrepancy:** Editing the setting needs three pieces the plan does not name:
  - a form schema in app/forms.ts;
  - a form in components/settings/forms.tsx;
  - a server action. `saveBudget` (actions.ts:80) covers only budget and time zone.

### R16. Migration 4 reopens the "search" setup step - Severity: Major

- **Reviewer Lens:** `egm-codebase-details` (verified)
- **Affected Scope:** Line 105
- **Discrepancy:** `openSetup` marks the step done when any search exists (setup.ts:93). A user whose only search is "Added by you" loses it in migration 4, and pasting no longer creates a search. The agent then starts asking for a first search again.
- **Recommendation:** State that this is intended, or handle it.

### R17. Measure first has no testable threshold - Severity: Major

- **Reviewer Lens:** `egm-style`
- **Affected Scope:** Lines 224-228, 235
- **Discrepancy:** "No slower than" between two interleaved timing runs has no tolerance. The seed is vague ("a few hundred", "about a third"). "The benchmark checklist" is not linked. Stage 8 N-G adds that one Not a fit press, which reranks every job, should be measured too.
- **Recommendation:** State the statistic and tolerance, for example the median of N interleaved runs within X% of trunk. Give exact seed counts, link the checklist, and say where the seed script lives.

### R18. Not doing and Follow-ups disagree - Severity: Major

- **Reviewer Lens:** `egm-style` (also Stage 7 K16)
- **Affected Scope:** Lines 289, 291-296, 306-314
- **Recommendation:**
  - Put the issue number on each Not doing bullet.
  - Say Rank per search has no follow-up.
  - Use the same names in both lists.

### R19. Proof filter has no bucket for "missing" or a review with zero requirements - Severity: Nit

- **Reviewer Lens:** all three (also Stage 6 C4, Stage 7 K10, Stage 8 merge)
- **Affected Scope:** Line 149
- **Recommendation:** Use "all proven", "not all proven" and "not reviewed".

### R20. Smaller precision gaps - Severity: Nit

- **Reviewer Lens:** all three
- **Discrepancy and recommendation:**
  - 92: drop "whatever type #82 leaves the column". #82 keeps `subject_id` a uuid.
  - 100: "It" → "The schema change".
  - 102: give the date pattern (`^\d{4}-\d{2}-\d{2}`), and say whether a later sighting updates `posted_at`.
  - 103: split the merge rules into a sub-list.
  - 106: name the 0009 file.
  - 112: write "or, given none, every job".
  - 116 and 138: define "sighting".
  - 135 and 183: name `jobs.external_id` and its `system:slug` prefix.
  - 150: say how `board:<system>:<slug>` is parsed.
  - 198 and 206: quote the error strings.
  - 203: give the user-message words for `unfit`, and settle the argument order of `doWithJob` against #82, which puts the chat id first.
  - 210: the `node_modules` link is dead on GitHub.
  - 262: "3 (Added by you jobs)".
  - 274: give the `migrate` stop signature.
  - 279: state that the behaviour is accepted.
  - 291: "the storage it would save is unmeasured".
  - 300: drop the repeated clause.
  - 304: measure the `jobNote` tokens once, or state the decision.
  - `reevaluateResult.searches`, criteria.ts:10 and app/searches/page.tsx:37 ("Only jobs you add") still describe the old search for pasted jobs.
