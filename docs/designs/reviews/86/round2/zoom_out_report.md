# Round 2, Stage 5: Initial Zoom Out — #86

**Target:** `docs/designs/86-memory-shows-the-profile-map-kept-up-to-date.md` (lines 1-346, full file)
**Standard:** `zoom-out-standard.md`
**GoldfishContext:** #85, #83, `followups/86.md`, `ARCHITECTURE.md`, `AGENTS.md`, `DESIGN.md`. Settled decisions were passed with the rule "raise only if they break something concrete".

| Reviewer                 | Status                                |
| ------------------------ | ------------------------------------- |
| `egm-zoom-out`           | completed (0 Blocker, 5 Major, 7 Nit) |
| `egm-inventive-catalyst` | completed (0 Blocker, 2 Major, 5 Nit) |

Both reviewers found the goal clear and the shape sound. Elephant spot-checks: `chunks.created_at` defaults to `now()` (`0001-initial.ts:34`); `ingest` and `facts.ts` write inside `begin … commit` (`ingest.ts:42`, `facts.ts:45`); `followups/85.md:52-62` owns "Use the map in `pick_jobs` and `ats_check`"; `reply.ts:150` calls `retrieve(asked.slice(0, 2000), { limit }).catch(() => null)`. All confirmed.

## Major

### R2-ZO-1. The out-of-date check misses facts committed during a build

- **Lens:** zoom-out (M1), inventive-catalyst (M1). Raised against the settled "stored timestamps" decision, because it breaks something concrete.
- **Scope:** lines 65, 69-71, 99, 224, 252, 334-335
- **What breaks:** Postgres `now()` is the time the transaction started. An import transaction that starts at T1 and commits at T3 writes rows with `created_at = T1`. A build that runs at T2 does not see them and records `built_at = T2`. After the commit, every check compares T1 with T2 and finds the map current. The facts stay off routing and off Memory until some unrelated change happens. This breaks Done-when line 252 and edge case line 335. The parallel-build test (line 334) does not catch it. `built_at` is a watermark, and line 224 says the design avoids watermarks for exactly this kind of bug. Also, `map_names.updated_at` has only a default, so every update path has to set it explicitly.
- **Recommendation:** Keep "derived from stored data, no flag", but compare a fingerprint read in the same snapshot as the build, inside the lock. For facts, use the count of all `chunks` rows plus the count of retired ones; nothing deletes chunks, so a late insert or retire always changes a count. For `map_names`, use an md5 of its rows. Add a test in which a write commits during a build.

### R2-ZO-2. A failed build takes routing down with it

- **Lens:** inventive-catalyst (M2)
- **Scope:** lines 71, 146, 151, 162, 243
- **What breaks:** `route` calls `ensureMap()` first, so any build error reaches every caller. In `reply.ts:150` the `.catch(() => null)` would then give the model no facts at all, which is worse than today. `review-job`, `reevaluate`, `write` and `interview-prep` have no catch, so those skills fail. The design itself adds ways for a build to fail: the `kind` check constraint, key collisions (R2-ZO-3) and errors in the term-list file.
- **Recommendation:** `route` catches a build failure, logs it, and routes on the last committed map, or returns `retrieve` when there is no map. Add a Done-when: "a build that throws still leaves `route` returning at least what `retrieve` returns". Back off retries until the fingerprint changes.

### R2-ZO-3. Node keys are undefined for non-term nodes and can collide

- **Lens:** zoom-out (M2), inventive-catalyst (N1)
- **Scope:** lines 59, 77, 132
- **What breaks:** the key is defined as "its term-list name in lower case", but project, role, certification and personal-detail nodes have no term-list name. A repository named `react` or `docker` would share a primary key with the matching tool, and the build would fail (see R2-ZO-2). `map_names` rows for projects also have no stable key.
- **Recommendation:** Key every node as `kind:normalised name` (`tool:postgresql`, `project:owner/repo`), and define the key for each kind before `map_names` holds any rows.

### R2-ZO-4. The `ats_check` change duplicates follow-up #101 and breaks its rule

- **Lens:** zoom-out (M3); inventive-catalyst (N3) notes that hidden nodes are not excluded
- **Scope:** lines 73, 161, 308
- **What breaks:** `followups/85.md:52-65` (#101) owns this change. It says spellings apply only to `inFacts` and need their own labelled set of missed keywords. #86 makes it commit 6 with no labelled set, so one change has two owners. Line 73's hedge about "#85's node score for `pick_jobs`" refers to work #85 moved to the same follow-up, so it never ships. As written, the ATS row would also match hidden nodes, which goes against line 257.
- **Recommendation:** Drop line 161's change and commit 6, and leave both to #101. Delete the `pick_jobs` conditional in line 73.

### R2-ZO-5. `route` is not the routing #85 measures

- **Lens:** zoom-out (M4)
- **Scope:** lines 11, 142-153, 157, 260
- **What breaks:** #85's techniques 1+2 send the matched nodes' facts up to a character cap, and run `retrieve` only when nothing matches. #86's `route` always runs `retrieve(…, 40)`, puts node facts first, and then cuts at today's limit. With unchanged caps that only reorders the facts; it does not send fewer. So it does not deliver line 11's "a few precise facts instead of a pile", and line 260's token test compares against a different algorithm. Also, line 157 does not say whether `route` reads the whole message or the first 2,000 characters, as `reply.ts:150` does today.
- **Recommendation:** Define Part 1's `route` as exactly the techniques #85 ships, with the fallback #85 measured. Keep the "never worse than today" argument only if the report measured the always-merge variant.

### R2-ZO-6. Gists and summaries are defined differently from #85

- **Lens:** zoom-out (M5)
- **Scope:** lines 26, 37, 211-213
- **What breaks:** In #85 a gist is one of the node's own facts, copied word for word, and cluster and top summaries are filled from counts with no model. The only paid piece is one middle-tier `map-summary` call. #86 says gists are "written by a model" and calls the model once per cluster plus once more. If #85 keeps free gists, #86 pays for what #85 gets free, and "tier, timeout and effort are what #85 measured" describes a call #85 never made.
- **Recommendation:** Treat gists and count-based summaries as no-model work in Part 1, if #85 keeps them. The paid layer becomes #85's single `map-summary` rewrite. The hashes, the lock and the cost dialog stay, as settled.

## Nits

| ID       | Lens               | Lines             | Finding                                                                                                                                                                                                                                                                                                   |
| -------- | ------------------ | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R2-ZO-7  | both               | 58                | The words-and-word-pairs lookup misses spellings of three or more words (Amazon Web Services) and can drift from `mentions` (`.js` stripping, plurals). Say "matched with `mentions`", or export `plain` and use n-grams up to the longest spelling. Let line 245's 200ms limit trigger any optimisation. |
| R2-ZO-8  | zoom-out           | 108, 118-124, 139 | `map_edges` is a self-join of `map_node_facts`, so drop it unless #85 sends neighbours (rule 1). `map_nodes.hidden` copies `map_names.hidden`; say it is a deliberate snapshot.                                                                                                                           |
| R2-ZO-9  | both               | 292, 314          | Files and commit 9 name `d3-hierarchy` before the user picks. Write "the chosen layout package".                                                                                                                                                                                                          |
| R2-ZO-10 | zoom-out           | 205               | `askAboutNode` is not a map edit; move it to "In the conversation".                                                                                                                                                                                                                                       |
| R2-ZO-11 | zoom-out           | 81                | Merge deletes A's row, so undoing the merge loses A's rename or hide. Accept this, or keep the row.                                                                                                                                                                                                       |
| R2-ZO-12 | zoom-out           | 193               | "One function … maps a node's state to its class" is below this section's altitude.                                                                                                                                                                                                                       |
| R2-ZO-13 | inventive-catalyst | 158               | `review-job` and `reevaluate` run `ensureMap` once per requirement, and concurrent calls queue on the lock. Call it once per skill and let `route` skip the check.                                                                                                                                        |
