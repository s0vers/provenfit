# Round 2 consolidated review: #86 Memory shows the profile map, kept up to date

**Target:** `docs/designs/86-memory-shows-the-profile-map-kept-up-to-date.md` (346 lines, revised after round 1)
**Method:** EGM review, consolidated preset, one round per stage, review only. No fixes were applied and the document is unchanged.
**Split:** `## Implementation plan` at line 272. FeatureRange is lines 1-271; DetailedRange is lines 272-346.
**GoldfishContext:** #85, #83, `followups/86.md`, `ARCHITECTURE.md`, `AGENTS.md`, `DESIGN.md`. Stage 6 read the document alone.
**Settled decisions** were given to every reviewer with the rule "raise only if they break something concrete". Each challenge below names the concrete breakage.

| Stage                      | Report                               | Reviewers                                         | Result            |
| -------------------------- | ------------------------------------ | ------------------------------------------------- | ----------------- |
| 5 Initial zoom out         | `zoom_out_report.md`                 | zoom-out, inventive-catalyst                      | 0 B / 6 M / 7 N   |
| 6 Comprehension            | `comprehension_report.md`            | comprehension                                     | 0 B / 5 M / 13 N  |
| 7 Critic                   | `critic_report.md`                   | design, structural, style                         | 0 B / 11 M / 16 N |
| 8 Intermediate zoom out    | `intermediate_zoom_out_report.md`    | zoom-out                                          | 1 B / 6 M / 6 N   |
| 9 Implementation readiness | `implementation_readiness_report.md` | implementation-readiness, codebase-details, style | 0 B / 12 M / 10 N |

All 10 reviewer runs completed, and none was marked not run. I checked every load-bearing code claim against the repo, and each one held:

- `now()` defaults, and `ingest` running in one transaction;
- the `documents` cascade;
- `retrieve`'s fixed 40-candidate pool and deterministic order;
- `write.ts` asking for 80 facts for a CV;
- `afterFactsChanged` marking stale every review that has an open requirement;
- the static `skillSteps`;
- `Ask` not being exported;
- the `Page` width cap;
- the scope of the hex check in `design.test.ts`;
- `followups/85.md` owning the `ats_check` change;
- #85's routing, gist and summary definitions.

## Verdict

**Much closer, but still not ready to build.** The structure now holds: two parts, a no-model full build, edits as build input, rebuild on read, an entry condition, a Choices table, Not doing, Risks, and an implementation plan. Every round-1 Blocker is resolved or narrowed. Round 2 found one Blocker, which Stage 8 raised: `route` is not the routing #85 measures. It also found a correctness bug, raised independently by six reviewers: the out-of-date check misses facts committed during a build. Most of the remaining work is specification the plan leaves to the implementer: node keys, the `map_node` shape, the proof query, per-commit checks and missing files. Stage 8 also showed that about half the right fixes delete text, so applying every reviewer's mitigation would make the doc worse.

## Findings, most severe first

### 🔴 Blocker

**B1. `route` must be #85's measured routing, not a merge with today's search.** (Z8-1, R2-ZO-5, R2-CR-3, R2-CR-4, R2-IR-11)

- **Problem.** As written, `route` always runs `retrieve(…, 40)`, puts node facts first, and cuts at today's caps. That sends exactly as many facts as today. So the Part 1 token gate (line 260) can only pass if the caps are cut, and Part 2 waits on that gate (line 7). #85's verdict, which #86 relies on at line 21, was measured on a different algorithm: technique 1 sends the matched nodes' facts up to a character cap, and technique 2 falls back to `retrieve` only when nothing matches. The merge also cuts the CV writer below its 80 facts (`write.ts:19`), lets a broad node crowd out search hits, and leaves the order undefined.
- **Fix.** Replace steps 1-4 (lines 146-149) with "techniques 1 and 2 as #85's report defines them, with its character cap and fallback limit". Keep line 151. Add one row to Choices made: "Not taken: merging with `retrieve`, unmeasured." Facts that come only from a node still need `source`, read with their document, and the `collections` filter. With this fix, `max(40, limit)`, slot caps, a third RRF list and the order rules are all dropped.

### 🟡 Major

**M1. The out-of-date check misses facts committed during a build. Use one hash, read in one snapshot.** (R2-ZO-1, R2-CR-1, Z8-2, R2-IR-1; raised by zoom-out, inventive-catalyst, design, structural, implementation-readiness and codebase-details)

- **Problem.** `created_at` and `retired_at` take `now()`, the time their transaction started. An import that starts before a build and commits after it carries timestamps older than `built_at`, so it is never seen as out of date (it breaks lines 48, 252 and 335). `map_names.updated_at` is a dirty flag in all but name: it is set only on insert, and a deleted row leaves no trace. Changes to the term list are never detected.
- **Fix.** Store `md5(current fact ids ‖ map_names rows ‖ term-list file hash)` in `map_build`, and drop `map_names.updated_at`. Compare before taking the lock. After the advisory lock, read the hash and the facts in one REPEATABLE READ snapshot and recheck. Treat a missing row as out of date. Test a write that commits while a build is running.
- **Rejected alternatives.** A count fingerprint is fragile when a document is replaced by one with the same number of facts. A table lock is wrong, because `ingest` fixes `now()` before it blocks. The "newest timestamp read" approach has the same race. A build-version constant could be forgotten.

**M2. A build failure takes routing down with it.** (R2-ZO-2, R2-CR-2, Z8-3, R2-IR-11)

- **Problem.** `ensureMap()` now runs in front of every reply and skill. A build that throws, for example on a key collision or a bad term list, gives the model no facts (`reply.ts:150` has `.catch(() => null)`) or makes the skill fail.
- **Fix.** `route` logs the failure and routes on the last committed map. With no map, that is exactly `retrieve`. Add one Done-when and one line in Risks. Drop the retry backoff and the three-way fallback.

**M3. Node keys and clusters for non-term nodes.** (R2-ZO-3, R2-C-3, R2-CR-5, Z8-4, R2-IR-2)

- **Problem.** The key is only defined as "term-list name in lower case". A repository named `react` collides with the tool node, and the primary-key collision fails the build (see M2). `cluster not null` has no value for projects, roles or personal details.
- **Fix.** Use `kind:normalised name`, with `owner/repo` for projects. Do not use the document id, which changes on re-import and would orphan the user's edits. Give these nodes a fixed cluster.

**M4. Rename, merge and uniqueness rules.** (R2-C-2, R2-CR-8, Z8-5, R2-ZO-11, R2-IR-18)

- **Fix.**
  - A node's name is for display only, and its term-list name always stays one of its spellings, so line 79 holds.
  - Check uniqueness against `map_nodes` (hidden nodes included) and `map_names`, excluding the node being merged. Checking against the whole term list would refuse the merge's own write.
  - A merge into a node with no row copies that node's term-list spellings.
  - Accept that undoing a merge loses A's rename or hide.

**M5. Proof count: define "current review" and write the query.** (R2-CR-7, Z8-11, R2-IR-5)

- **Problem.** `afterFactsChanged` marks stale every review that has an open requirement, and #83 carries that over as `jobs.review_stale`. If "current" means not stale, adding any fact collapses "Proves N requirements" and removes the evergreen colour.
- **Fix.** Proof comes from the job's latest review, with the evidence fact still current, whatever the stale flag says. Write the SQL in `lib/knowledge/map.ts`: `jobs.review->'requirements'` → `evidence` → `factId` ⋈ `map_node_facts`, counting distinct `jobs.id`. Cover it with a unit test.

**M6. The paid summary is #85's single `map-summary` call.** (R2-ZO-6, Z8-7, R2-CR-16)

- **Problem.** In #85, gists are copied facts and summaries come from counts. #86 instead calls a model once per cluster, plus once more.
- **Fix.**
  - If #85 ships gists, the build picks them with no model.
  - If #85 keeps `map-summary`, it is one call with one input hash, and `map_texts` has one row.
  - The overspend bound is then one call.
  - Lines 37 and 211-216 shrink. The cost dialog, budget gate and lock stay, as settled.

**M7. Drop the `ats_check` change and commit 6; #101 owns them.** (R2-ZO-4, Z8-6, R2-IR-12, R2-CR-13)

- **Problem.** `followups/85.md:52-65` already owns this change and requires its own labelled set.
- **Fix.** Remove line 161's row, commit 6, and line 73's `pick_jobs` hedge. This also removes the hidden-node leak.

**M8. Define the `map_node` result and its step label.** (R2-IR-3, R2-IR-4)

- **Fix.**
  - Write the zod schema in `lib/skills/results.ts` style: key, name, spellings, facts `{id,text}`, connections `{key,name,facts}`, `{requirements,jobs}`.
  - Specify the `brief()` object.
  - Add `map_node: "Opening"` to `skillSteps` and pass the name as detail via `task.step("map_node", name)`, as `connectGithubInChat` does.
  - Do the same for `map_summary` if it ships.
  - Widen ARCHITECTURE rule 6 in the same commit (13).

**M9. Every commit needs its check, and the token gate needs a failure action.** (R2-IR-6, style M5-M7)

- **Fix.**
  - Commits 10-13 each get a test: the proof count, action and schema tests, and `askAboutNode` storing user → `map_node` → reply plus its `brief` case.
  - Commit 4 tests the matched-node path, not only the fallbacks.
  - Commit 8 is a measuring script or a release step. It states: "at or below #85's figure; otherwise Part 1 is not merged and #86 goes back to the user."

**M10. Complete the file list.** (R2-IR-7)

- **Add:** `test/migrate.test.ts` (table list and count), `pnpm-lock.yaml`, `components/shell/needs-you.tsx` (export `Ask`), `components/shell/page.tsx` (full-width breakout; `/memory` passes `wide`), the summary test file, and the `map_summary` card file.
- **State:** `components/results/index.tsx` registers `node-card.tsx`.

**M11. The layout package and the prototype step.** (R2-C-1, R2-ZO-9, R2-IR-8, Z8-13)

- **Fix.**
  - Write "the chosen package (`d3-hierarchy` or `d3-force`) and its `@types`, at an exact version".
  - Add a step before commit 9 that builds both throwaway versions and records the user's pick.
  - Line 175 becomes "the same nodes, grouped by cluster".

**M12. Commit subjects and ARCHITECTURE placement.** (R2-IR-9, R2-IR-10)

- **Fix.**
  - Put each subject on its own line with no full stop (AGENTS.md).
  - Commit 7 becomes a pattern: "Add <technique> to routing".
  - Split commit 15 into four commits.
  - Assign each ARCHITECTURE change from line 261 to its commit: Domain and Behaviour → 2, Layout and Tools → 4/5, Learning loop → 11, Rule 6 → 13.

**M13. Map-edit actions.** (R2-C-5, R2-CR-9, Z8-10, R2-IR-13)

- **Fix.**
  - Four actions write `map_names`: rename, spellings, merge, and `setHidden(key, bool)`, which also covers Show.
  - `askAboutNode` moves to "In the conversation", with `connectFirst`/`busy` as in `askInChat`, and #82's `newThread`.
  - Actions refuse an unknown or merged key, which handles stale stored cards.

**M14. Claims that overreach.** (R2-CR-11, R2-CR-4, style)

- **Fix.**
  - Line 243 "never worse than today" holds for messages that name no node. After B1 it rests on #85's measurement; say so.
  - Line 224 "saves nothing at this size … its bugs": give the size, or tie it to the 200ms trigger.
  - Line 228: "reads more clearly" and "100 to 300 nodes" are unsourced, "graphify" is undefined, and "moves on every load" contradicts line 193's "Nothing animates".
  - Line 73 "the decision": delete the sentence (Z8-12).

### 🟢 Nits (grouped)

- **Matching (R2-ZO-7, R2-CR-6, Z8-8).** Replace the word-pair lookup at line 58 with "linked with `mentions` for each spelling". Test a three-word spelling and a plural.
- **Schema (R2-ZO-8, Z8-9, R2-CR-15, R2-CR-20).** Drop `map_edges`; connections are a self-join, which leaves four tables (update lines 261 and 278). Add `on delete cascade` to `map_node_facts.fact_id`. Show the `kind` check in the SQL.
- **Locking and tests (R2-IR-14, R2-IR-16, R2-ZO-13).**
  - Name the lock key; it must not be `75860001`. Check before locking.
  - There is no transaction helper; use `ingest`'s `pool.connect` pattern.
  - `route.test.ts` needs the `embed` mock.
  - Reset `map_nodes` and `map_build` in `beforeEach`.
  - Tests don't build "on" `create-database.ts`.
- **Hex (R2-IR-17).** `design.test.ts` misses SVG `fill="#…"`, so don't rely on it.
- **Call sites (R2-CR-10, R2-IR-15).** Write the real signatures, keeping the `slice(0, 2000)` and the `.catch`. Cite functions, not line numbers, because #83 edits these files.
- **Page (R2-IR-20, R2-CR-19, R2-CR-21).** Put the gap questions inside the 640px column. Note that the node card's `FactRow` has both edit and Remove. Unify the two definitions of "proven". Line 40 should acknowledge that grey carries meaning.
- **Summary, if kept (R2-IR-19, R2-CR-16).** Get the price via `modelFor(tier)` with `inputTokens` = chars/4, and note that the estimate is a lower bound.
- **Comprehension (R2-C-6–R2-C-18, Z8-12).** Link to ARCHITECTURE Domain/Skills and #85's technique table rather than defining terms. Forward-point "name rows". State that the first build happens on the first read. Quote "Needs you". Link build step 7.
- **Wording (R2-CR-26, R2-CR-27, R2-IR-22).** "A pile", "That is", "costs nothing", "facts stay facts", "credits", "Part"/"part" (capitalise consistently), and line 21's verdict reads as already proven. Hiding Go hides real Go facts; the fix is removing the spelling. "One build does the work" cannot be observed. Line 339 assumes one order. Follow-ups are listed in two places.
- **Done-when (R2-CR-24, R2-CR-17).** Add checks for matched facts coming first and for the build-time log. Split line 261 into sub-bullets. Add `map_texts` to the ARCHITECTURE update if the summary ships.

## Reviewer proposals not taken

| Proposal                                                                                                 | Why not                                                                                    |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Count fingerprint (R2-ZO-1), "newest timestamp read" (R2-IR-1), counts plus max timestamps (codebase M4) | They still miss late commits or replaced documents. The hash covers both (M1).             |
| `lock table … in share mode` (R2-CR-1 alt)                                                               | Wrong: `ingest`'s `now()` is fixed before it blocks. It also stalls writers.               |
| `max(limit, 40)` pool, slot caps, third RRF list, order rules (R2-CR-3, R2-CR-4, codebase M3)            | These patch an unmeasured merge. B1 replaces it.                                           |
| Retry backoff, three-way fallback (R2-ZO-2, R2-CR-2)                                                     | They add state for failures that tests catch. A failing `retrieve` is not a regression.    |
| `project:<document id>` keys (R2-CR-5, R2-IR-2)                                                          | The id changes on re-import and orphans user edits (M3).                                   |
| Match on display name; uniqueness against the whole term list (R2-CR-8)                                  | Contradicts line 79 and refuses merge's own write (M4).                                    |
| n-gram index and exporting `plain` (R2-CR-6, codebase M8)                                                | `mentions` per spelling is simpler, and the 200ms log is the trigger if it ever gets slow. |
| A `route` option to skip the check (R2-ZO-13)                                                            | Comparing before taking the lock makes up-to-date reads free.                              |
| Cards that re-read the node on render (R2-CR-14)                                                         | Chat cards are snapshots everywhere. Actions refuse stale keys instead.                    |
| Product glossary in #86 (R2-C-13–15)                                                                     | It would duplicate ARCHITECTURE.md. Link instead.                                          |

## Round-1 Blockers and Majors: status

| Round 1                                                | Status              | Evidence in the revised doc / what remains                                                                                       |
| ------------------------------------------------------ | ------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 🔴 A1 Split into map store and routing, then page      | **Resolved**        | Two parts, with Part 2 gated on Part 1 (lines 7, 44, 170). Settled.                                                              |
| 🔴 A2 #85 entry condition; break the schema loop       | **Resolved**        | Entry condition (15-29); DDL written (91-132). Deferrals are listed.                                                             |
| 🔴 A3 Retrieval must not degrade with no budget        | **Resolved**        | No-model build, and `route` falls back to `retrieve` (48, 52, 151). The new race (M1) is a separate bug.                         |
| 🔴 A4 Hooks must not run a skill or model              | **Resolved**        | Build on read via `ensureMap`; hooks unchanged; covers `removeProfileFact` (69-73). Its out-of-date test has the M1 race.        |
| 🔴 A5 22-callable prompt cap                           | **Resolved**        | Domain function, no skill; `recall` replaces the `retrieve` tool (166-168). Confirmed 4 + 18 = 22.                               |
| 🔴 A6 Edit identity across Rebuild                     | **Partly resolved** | Edits are build input, with term-name keys (75-87, 132). Keys for non-term nodes and uniqueness rules are open (M3, M4).         |
| 🔴 A7 Alternatives, Risks, Not doing                   | **Resolved**        | Choices made (219-230), Not doing (232-239), Risks (241-246). Missing: failure modes (M2) and a routing row (B1).                |
| 🔴 A8 Implementation plan: files, phases, tests        | **Partly resolved** | Files, 15 commits and an edge-case table exist (272-339). Some checks, files and the `map_node` shape are missing (M8-M10, M12). |
| 🟡 A9 Settle layout; one d3 package                    | **Partly resolved** | One package ships after the user picks (193). The plan still hard-codes `d3-hierarchy` and has no prototype step (M11).          |
| 🟡 A10 One full build; budgeted model work as one unit | **Partly resolved** | One full build with no model (52, 224). The summary is still per-cluster calls rather than #85's single call (M6).               |
| 🟡 A11 Defer or rework gap nodes                       | **Resolved**        | Existing gap questions beside the map; gap nodes moved to #102 (182, 227).                                                       |
| 🟡 A12 Boosts to Not doing                             | **Resolved**        | Line 234.                                                                                                                        |
| 🟡 A13 Proven, colours, hide                           | **Partly resolved** | Colours (174) and hide (82, 257) are defined. "Current review" makes proof collapse (M5).                                        |
| 🟡 A14 Conversation-first and rule 6                   | **Partly resolved** | Node card with buttons, Ask in chat, rule 6 widened (197-201, 261). The `map_node` shape and step label are undefined (M8).      |
| 🟡 A15 Retrieval call sites                            | **Partly resolved** | Call-site table (155-162). The algorithm is not #85's (B1), and the signatures do not match the code.                            |
| 🟡 A16 Testable Done-when                              | **Partly resolved** | Concrete checks (248-270). No failure action on the token gate, and no check that matched-node facts come first (M9).            |
| 🟡 A17 Explain #85's terms; link sources               | **Resolved**        | "Words used here" (31-42); links to #85, ARCHITECTURE and DESIGN. Small leftovers ("the decision", graphify).                    |
| 🟡 A18 e2e harness fit                                 | **Resolved**        | Seeded data, shots from `e2e/seed.sql`, a manual check of the real profile (246, 265, 268, 319).                                 |
| 🟡 A19 Name ARCHITECTURE and DESIGN changes            | **Partly resolved** | Named (261, 269). Not assigned to commits (M12).                                                                                 |
| 🟡 A20 Unclear and overstated sentences                | **Resolved**        | Round-1 wording fixed. New overreaches are listed in M14.                                                                        |

**Tally:** of 8 round-1 Blockers, 6 are resolved and 2 partly resolved. Of 12 round-1 Majors, 5 are resolved and 7 partly resolved. None is still open as originally stated. The remaining work has moved from "what to build" to "specify it precisely".
