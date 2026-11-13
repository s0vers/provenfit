# Round 2, Stage 7: Critic Review — #86

**Target:** `docs/designs/86-memory-shows-the-profile-map-kept-up-to-date.md`, FeatureRange lines 1-271
**Standards:** `egm-design` and `egm-structural` use `feature-spec-standard.md`; `egm-style` uses none.
**Rounds:** 1. This was a review only, with no resolution step.

| Reviewer         | Status                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------- |
| `egm-design`     | completed: 0 Blocker, 8 Major, 9 Nit. All the sections the standard asks for are present. |
| `egm-structural` | completed: passes with changes. 0 Blocker, 4 Major, 8 Nit.                                |
| `egm-style`      | completed: 0 Blocker, 7 Major, 22 Nit.                                                    |

I spot-checked these claims myself, and all of them hold:

- `write.ts:19` asks for `{ cv: 80 }` facts.
- `afterFactsChanged()` (`questions.ts:39-47`) marks every review with any open requirement as stale.
- `chunks.created_at` defaults to `now()`, and `ingest` writes inside a transaction.

In round 1, Stage 7 found 2 structural Blockers: no Alternatives section and no Risks section. Both sections now exist and satisfy the standard.

## Major

### R2-CR-1. The out-of-date check misses commits that land during a build, edits that do not set `updated_at`, and term-list changes

- **Lens:** design (M1, M2) and structural (M3b, M3c). The same race appears in Stage 5 as R2-ZO-1.
- **Scope:** lines 65, 69, 81, 99, 132, 224-225
- **Problem:**
  - **Commit-order race.** `now()` is the time a transaction starts, so an import that commits after a build began is never seen as out of date.
  - **`updated_at` is a dirty flag in disguise.** `map_names.updated_at` defaults only on insert, so every rename, spelling change, hide and Show must set it explicitly. A deleted row leaves no timestamp behind. Merge only works because it also touches B's row, and the doc does not say so.
  - **Term-list changes are not tracked.** A deploy that changes the term list (for example dropping "Go", which line 244 relies on) or the build code does not rebuild the map.
- **Recommendation:**
  - Store a fingerprint of what the build read, inside the lock: chunk counts or a hash of current fact ids, a hash of the `map_names` rows, and a term-list/build version.
  - Alternatively, take `lock table chunks, map_names in share mode` and record `clock_timestamp()` once the lock is granted.
  - Test a write that commits during a build.

### R2-CR-2. A failed build or a failed search has no defined behaviour

- **Lens:** design (M5) and structural (M3a). Stage 5 raised the same point as R2-ZO-2.
- **Scope:** lines 142-151, 241-246
- **Problem:**
  - `ensureMap()` now runs in front of every reply, requirement, writer and ATS check. A build throw (key collision, bad term list, lock timeout) has no fallback.
  - The reverse case is also undefined: `retrieve` throws (embedding model not loaded) while the map is fine.
- **Recommendation:**
  - If the build fails, use the last committed map and log the error.
  - If reading the map fails, use `retrieve` alone.
  - If `retrieve` fails, use map facts alone.
  - Add all three cases to Risks and to Done-when.

### R2-CR-3. The fixed 40-fact pool cuts the CV writer below today's facts

- **Lens:** structural (M1)
- **Scope:** lines 148, 159, 164, 243
- **Problem:** `route` always calls `retrieve(text, { limit: 40 })`. The CV writer asks for 80 facts (`write.ts:19`). When the matched nodes hold fewer than 40 facts, `route(…, 80)` returns fewer than 80, which is worse than today and contradicts line 243.
- **Recommendation:**
  - Use `max(limit, 40)` as the pool size.
  - Add a Done-when that `route` never returns fewer facts than `retrieve` for the same cap.

### R2-CR-4. "Never worse than today" fails for broad nodes, and the fact order is undefined

- **Lens:** design (M6) and style (1, 7, 11)
- **Scope:** lines 149, 151, 243
- **Problem:**
  - A requirement that names a broad node (TypeScript, 40 facts) at limit 4 or 6 fills every slot with that node's facts and pushes out `retrieve`'s top hits.
  - "By node" does not define an order, so results, evals and token figures are not deterministic.
  - Nothing shows that `retrieve(40)` cut to n equals `retrieve(n)` under hybrid ranking, yet line 255 assumes it.
  - No alternatives are weighed: a third ranked list in the reciprocal-rank merge, or a cap on how many slots map facts can take.
- **Recommendation:**
  - Define the sort keys: `retrieve` score, then `created_at`, then id.
  - Document the cap or merge alternative in Choices made.
  - Soften line 243 to "never worse when the message names no node". This also relates to Stage 5's R2-ZO-5: the merge is not what #85 measures.

### R2-CR-5. Node keys collide for nodes not on the term list

- **Lens:** design (M4). Also R2-ZO-3 and R2-C-3.
- **Scope:** lines 59, 132
- **Problem:**
  - A repository named `react` or `postgres` gets the same key as the tool.
  - Two repositories with the same name from different owners get the same key.
  - A primary-key collision fails the whole build transaction, and a user's rename or hide can attach to the wrong node.
- **Recommendation:** Key every node as `kind:…`, for example `project:<document id>`.

### R2-CR-6. The matcher misses spellings of three or more words

- **Lens:** design (M3) and style (6). Also R2-ZO-7.
- **Scope:** line 58
- **Problem:** A lookup on single words and adjacent pairs never matches "Ruby on Rails", "Amazon Web Services" or "Google Cloud Platform". It agrees with `mentions` only if both sides go through `plain()`.
- **Recommendation:**
  - Index n-grams up to the longest spelling, or call `mentions` for each spelling.
  - State that both sides use `plain()`.
  - Test a three-word spelling and a plural.

### R2-CR-7. "Current review" is undefined, and the likely reading wipes proof counts

- **Lens:** design (M7)
- **Scope:** lines 39, 174, 180, 189
- **Problem:** `afterFactsChanged()` marks every review with an open requirement as stale, and #83 carries that over as `review_stale`. If "current" means "not stale", then adding any fact drops "Proves 12 requirements across 9 jobs" to near zero and removes evergreen until `reevaluate` runs again, which needs a budget.
- **Recommendation:**
  - Define proof as a proven requirement in the job's latest review whose evidence fact is still current, whatever the stale flag says.
  - Add an e2e check that proof survives adding an unrelated fact.

### R2-CR-8. Rename, merge and uniqueness rules leave routing unclear

- **Lens:** design (M8). Also R2-C-2 and R2-ZO-11.
- **Scope:** lines 56-57, 79-87
- **Problem:**
  - It is not said whether a node's name, original or renamed, is matched like a spelling.
  - After a merge, A's term is still in the term list, so whether A is "remaining" is ambiguous.
  - It is not said whether uniqueness covers hidden nodes and term-list terms that have no facts.
  - Undoing a merge loses A's earlier rename or hide.
- **Recommendation:**
  - A node matches on its display name plus its spellings.
  - A term is "remaining" when no name row claims it.
  - Uniqueness is checked against all `map_names` rows plus the whole term list.
  - Either accept the loss on undo or keep A's row.

### R2-CR-9. The map-edit actions are miscounted, and Show has no action

- **Lens:** structural (M4) and style (4). Also R2-C-5 and R2-ZO-10.
- **Scope:** lines 175, 201, 205, 265
- **Recommendation:**
  - Four actions write `map_names`.
  - `askAboutNode` starts a chat and belongs under "In the conversation".
  - Name the Show action, or give `hideNode` a boolean.

### R2-CR-10. The call-site table does not match `route`'s signature or the code

- **Lens:** structural (M2), design (N1) and style (10)
- **Scope:** lines 144, 157-158, 255
- **Problem:**
  - The table writes `route(asked, 6)` and `retrieve(requirement, 4)`, but the declared signature takes `{ limit, collections }`.
  - The real code is `retrieve(asked.slice(0, 2000), { limit: factsGiven }).catch(() => null)` and `{ limit: factsOffered }`.
  - The table drops both the slice and the catch.
- **Recommendation:** Write each call in its real shape and quote the caps by name, or say once that the table is shorthand.

### R2-CR-11. Claims that overreach

- **Lens:** style (2, 3, 5)
- **Scope:** lines 73, 224, 228
- **Problem:**
  - Line 224: "saves nothing at this size … its bugs" is unmeasured. Give a size, or tie it to the 200ms limit.
  - Line 228: "reads more clearly" and "100 to 300 nodes" are unsourced. "graphify" is undefined. "Moves on every load" contradicts line 193's "Nothing animates".
  - Line 73: "the decision" cites no source.

## Nits

| ID       | Lens                        | Lines                                                     | Finding                                                                                                                                                                                                                                    |
| -------- | --------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| R2-CR-12 | design N2                   | 144                                                       | Map facts that `retrieve` did not return need the full `Fact` shape (`source`, `score`). Say what score they get.                                                                                                                          |
| R2-CR-13 | design N3                   | 161                                                       | Hidden nodes and `ats_check`. This change is moot if R2-ZO-4 moves it to #101.                                                                                                                                                             |
| R2-CR-14 | design N4                   | 199-201                                                   | A stored `map_node` card can go stale. Re-read the node by key on render, or refuse unknown or hidden keys.                                                                                                                                |
| R2-CR-15 | design N5                   | 113                                                       | `map_node_facts.fact_id` should have `on delete cascade`, or a future document delete will be blocked.                                                                                                                                     |
| R2-CR-16 | design N6, style 22-23      | 211-216                                                   | Summary (only if kept). State the overspend bound of one full run. Include names in the hash, since a rename leaves links pointing at dead keys. The cost estimate counts input only. "A description that starts is finished" overreaches. |
| R2-CR-17 | design N8, style 26         | 261                                                       | ARCHITECTURE Data needs `map_texts` if the summary ships. Split the seven ARCHITECTURE changes into sub-bullets.                                                                                                                           |
| R2-CR-18 | design N9                   | 69                                                        | `max(created_at)`/`max(retired_at)` have no index and run on every `route` call. Note this under Build time.                                                                                                                               |
| R2-CR-19 | structural 5, style 27      | 178, 265                                                  | The node card's `FactRow` lists Remove, but e2e tests editing. Say both are present.                                                                                                                                                       |
| R2-CR-20 | structural 6                | 104, 132                                                  | The `kind` check constraint is described but missing from the SQL.                                                                                                                                                                         |
| R2-CR-21 | structural 9, style 19      | 175                                                       | "The same tree as a list" assumes the radial layout. Write "the same nodes, grouped by cluster".                                                                                                                                           |
| R2-CR-22 | structural 10               | 219-230                                                   | Choices made has no row for the routing design (map first vs map only vs score merge, and why 40).                                                                                                                                         |
| R2-CR-23 | structural 11               | 9-13                                                      | Add one Goals sentence under Why.                                                                                                                                                                                                          |
| R2-CR-24 | structural 12               | 250-261                                                   | Done-when does not check that matched-node facts come first or that the build time is logged.                                                                                                                                              |
| R2-CR-25 | style 8, 9                  | 39, 40, 174, 189                                          | "Proven" is defined twice and inflected three ways. Line 40 says two colours carry meaning, but grey does too.                                                                                                                             |
| R2-CR-26 | style 12-18, 20, 24, 28, 29 | 11, 21, 26, 29, 52, 82, 153, 168, 182, 217, 7/174/193/230 | Wording: "a pile", "That is", "111 facts" (whose?), "costs nothing", "facts stay facts", "credits", "step", "Needs you" unquoted, "build step 7" unlinked, "Part"/"part", and line 21's verdict reads as already proven.                   |
| R2-CR-27 | style 21, 25                | 193, 244                                                  | Split line 193 into a list. Hiding Go hides real Go facts; the fix is to remove the spelling.                                                                                                                                              |
