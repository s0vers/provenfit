# Round 2, Stage 8: Intermediate Zoom Out — #86

**Target:** `docs/designs/86-memory-shows-the-profile-map-kept-up-to-date.md` (lines 1-346, not changed since round 2 began)
**Standard:** `zoom-out-standard.md`
**Inputs:** the round-2 Stage 5, 6 and 7 reports; #85; `followups/85.md`; and code checks in `retrieve.ts`, `ingest.ts` and `0001-initial.ts`.

| Reviewer       | Status                                |
| -------------- | ------------------------------------- |
| `egm-zoom-out` | completed (1 Blocker, 6 Major, 6 Nit) |

**What the Elephant checked, all confirmed:**

- `retrieve` takes a fixed `candidates = 40` from each search and orders by `score desc, c.id` (`retrieve.ts:16, 61`). So the first n of `retrieve(40)` are exactly `retrieve(n)`.
- `ingest` opens its transaction and inserts into `documents` before it inserts any chunks (`ingest.ts:42-47`).
- `chunks.document_id` is `on delete cascade` (`0001-initial.ts:27`).
- #85 defines routing as the matched nodes' facts up to a character cap, falling back to `retrieve` only when nothing matches (#85 technique table, 1 and 2).
- In #85, gists are copied facts, summaries come from counts, and the only paid piece is one `map-summary` call.

## Verdict

If every Stage 5-7 mitigation were applied, the design would grow in places it does not need to: a three-way fallback, retry backoff, a "skip check" option, a table lock, slot caps or a third ranked list, a pool formula, cards that re-read on render, and a product glossary. The smallest correct set is about half deletions. Each finding below picks one fix and names the competing proposals to drop.

## Findings

### Z8-1. Settle `route` first: make it #85's routing, not a merge - Blocker

- **Scope:** lines 7, 11, 142-153, 243, 255, 260
- **Problem:** As written, `route` sends exactly as many facts as today, so line 260's token check can pass only if the caps are cut. Line 7 makes Part 2 wait on that check, so Part 2 may never start. #85's verdict (line 21) was measured on its own algorithm: node facts up to a character cap, and `retrieve` only when nothing matches. The R2-CR-3, R2-CR-4 (alternatives), R2-CR-12 and R2-CR-22 fixes all patch the unmeasured merge.
- **Fix:** Replace steps 1-4 with "techniques 1 and 2 as #85's report defines them, with its character cap and fallback limit". Keep line 151. Do this and the 80-fact CV case, broad-node crowding and "by node" ordering become settings #85 reports, not design work for #86. R2-CR-22 shrinks to one Choices row ("not taken: merging with `retrieve`, unmeasured"). Only part of R2-CR-12 remains: facts sent from the map still need `source`, read with their document. Drop R2-CR-4's third bullet in any case, because `retrieve(40)` cut to n equals `retrieve(n)`.

### Z8-2. Out-of-date check: one hash in `map_build`, read in the build's own snapshot - Major

- **Scope:** lines 65, 69-71, 99, 128, 225, 334
- **The three proposals:**
  - **Count fingerprint (R2-ZO-1).** Correct today, but fragile. Because chunks cascade from documents, replacing a resume with one that has the same number of facts leaves both counts unchanged.
  - **Table lock (R2-CR-1 alternative).** Incorrect. `ingest`'s `now()` is fixed before it inserts the chunks that would block on the lock, so it misses the same rows as today. It would also stall writers.
  - **Hash (R2-CR-1 primary).** Take this one. Store `md5(current fact ids ‖ map_names rows ‖ term-list file hash)` and compare it on read. It catches inserts, retires, future deletes, deleted `map_names` rows and term-list deploys. Drop `map_names.updated_at`, which is the "dirty flag in disguise". R2-CR-18 no longer applies. Do not add a version constant for the build code: it would be a flag someone can forget to bump.
- **The detail every proposal misses:** under READ COMMITTED, each statement sees a new snapshot. After the advisory lock is granted, read the hash and the facts in one REPEATABLE READ snapshot, and check again. Compare the hash before taking the lock, so up-to-date reads never queue. That answers R2-ZO-13 without adding a "skip the check" option. Keep the test of a write that commits during a build.

### Z8-3. Build failure: one catch, no backoff, no three-way fallback - Major

- **Scope:** lines 71, 146, 243
- **Fix:** `route` logs a build failure and routes on the last committed map. With an empty map, that is exactly `retrieve`. Add one Done-when for it.
- **Drop:** R2-ZO-2's retry backoff, which adds stored state. Also drop R2-CR-2's "`retrieve` fails, so use map facts alone": a `retrieve` failure breaks these callers today, so it is not a regression. "Map read fails, so use `retrieve`" is the same catch and needs nothing extra.

### Z8-4. Node keys: `kind:` plus a stable name, not a document id - Major

- **Scope:** lines 59, 77, 132
- **Problem:** R2-CR-5 proposes `project:<document id>`. A repository imported again with new content gets a new `documents` row, so the user's rename or hide would quietly stop applying, which breaks line 256.
- **Fix:** Use `kind:normalised name`, with `owner/repo` for GitHub projects. Add one sentence per kind #85 names.

### Z8-5. A node's name is for display only, and uniqueness must not block merge - Major

- **Scope:** lines 79-87
- **Problem:** R2-CR-8's "match on the display name" contradicts line 79. Its "uniqueness against the whole term list" would refuse merge's own write, since merge adds A's term-list name to B.
- **Fix:** The name is for display only, and the term-list name always stays one of the node's spellings. Check uniqueness against `map_nodes` (including hidden nodes) and the `map_names` rows, leaving out the node being merged. Accept that undoing a merge loses A's rename or hide; keeping it would need a "merged into" state.

### Z8-6. Drop the `ats_check` change and commit 6; #101 owns them - Major

- **Scope:** lines 73, 161, 289, 308
- **Fix:** Follow R2-ZO-4. This makes R2-CR-13 (hidden-node leak) disappear. Delete line 73's `pick_jobs` sentence too.

### Z8-7. The paid summary is #85's single `map-summary` call - Major

- **Scope:** lines 37, 211-216, 339
- **Fix:** Follow R2-ZO-6. If #85 ships gists, the build picks them with no model. If #85 keeps `map-summary`, it is one call with one input hash, and `map_texts` holds one row. The overspend bound is then one call, so most of R2-CR-16 no longer applies. The cost dialog, budget gate and lock stay, as already settled.

## Nits

| ID    | Lines                         | Fix (and what to drop)                                                                                                                                                                     |
| ----- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Z8-8  | 58                            | Delete the word-pair sentence and write "linked with `mentions` for each spelling". Add a test for a three-word spelling and a plural. Drop the n-gram indexing and the export of `plain`. |
| Z8-9  | 60, 118-124, 139, 261, 278    | Drop `map_edges`; connections are a self-join of `map_node_facts`. That leaves four tables. Add `on delete cascade` to `map_node_facts.fact_id` (R2-CR-15).                                |
| Z8-10 | 205                           | Use `setHidden(key, bool)` and move `askAboutNode` to "In the conversation". For stale cards (R2-CR-14), the actions refuse an unknown or merged key; cards do not re-read on render.      |
| Z8-11 | 39, 189                       | Define proof as "the job's latest review, with its evidence fact still current, whatever the stale flag says", and check it with a unit test. Do not add another e2e step.                 |
| Z8-12 | 73 and the comprehension nits | Link ARCHITECTURE.md Domain/Skills and #85's technique table instead of defining terms. Delete line 73's "the decision" sentence.                                                          |
| Z8-13 | 175, 292, 314                 | Write "the chosen layout package" and "the same nodes, grouped by cluster".                                                                                                                |

## Net effect

- **Removed:** `map_edges`, `map_names.updated_at`, the word-pair sentence, the `ats_check` row and commit 6, the `pick_jobs` hedge, the fixed 40-fact pool and the merge, and the per-cluster summary calls and their hashes.
- **Added:** one hash column and a sentence on reading it in one snapshot, one catch in `route` with its Done-when, a `kind:` key rule, "the name is for display only", `setHidden`, and a definition of proof.
- **Not taken:** the table lock, the count fingerprint, retry backoff, the three-way fallback, `max(limit, 40)`, slot caps or a third ranked list, a "skip the check" option, cards that re-read on render, and a product glossary.

No settled decision is broken.
