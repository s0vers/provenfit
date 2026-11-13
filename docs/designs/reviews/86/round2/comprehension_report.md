# Round 2, Stage 6: Comprehension Test — #86

**Target:** `docs/designs/86-memory-shows-the-profile-map-kept-up-to-date.md` (FeatureRange 1-271, DetailedRange 272-346)
**Reviewer:** `egm-comprehension`, completed. It read the document alone, with no context files and no standard.

## What this proposes

The document proposes a "profile map": a graph of the user's skills, tools, projects and other things, where each node holds the facts that mention it by any of its spellings. Code builds the map from a term list and the user's own name edits, with no model involved. It rebuilds the whole map whenever a reader finds it out of date by comparing stored timestamps, under an advisory lock (Part 1). A new `route()` function puts facts from the nodes a message names ahead of today's `retrieve()` results and falls back to `retrieve()` when no node matches. It replaces `retrieve()` at every call site, keeps today's caps, and must not raise chat tokens per turn above #85's figure. Part 2, which starts only after Part 1 passes its token check, adds a Memory page with:

- a drawn map plus an accessible list;
- node cards showing facts, connections and proof counts, with rename, spelling, merge, hide and "Ask in chat";
- the existing gap questions beside the map;
- an optional model-written summary that runs on a budget and only if #85 keeps one.

None of this starts until #85's report recommends a map built with no model.

## How the existing system works, per this document

Provenfit stores facts about the user as rows in `chunks`. Editing a fact retires the old row and adds a new one linked through `replaces`. Retrieval finds facts by meaning and keyword search (`retrieve`) and passes the top few to replies and to skills such as review-job, write, interview-prep and ats-check. Jobs are reviewed against their requirements, and a review cites facts as proof. When facts change, the hooks `afterFactsChanged`/`afterFactRetired` mark reviews stale and rank jobs again. Open requirements become yes/no "gap questions". The Memory page shows only learnings today, which appear when the user turns down a job and gives a reason. Chat tools plus skills are capped at 22 "callables", and the cap is reached now. Unattended model spending needs a daily budget set in Settings.

## Findings

### R2-C-1. The layout reads as both open and already chosen (Major)

- **Lines:** 174, 175, 193, 228 against 292, 314
- The feature section says the user picks between a radial tree and a force graph. The plan hardcodes `d3-hierarchy` in `package.json` and commit 9, and line 175 calls the list "the same tree". A reader cannot tell which is true.

### R2-C-2. What a rename does to matching is unclear (Major)

- **Lines:** 35, 56, 79, 86
- Line 79 says a rename leaves routing unchanged, yet line 86 refuses a name another node uses, which only matters if names take part in matching. The document never says whether a node's name counts as a spelling, or whether the old term-list name still matches after a rename.

### R2-C-3. Keys for nodes not on the term list are undefined (Major)

- **Lines:** 59, 77, 132, 256
- Keys are "the term-list name in lower case", but project, role and personal-detail nodes may have no term-list name. How their keys are formed, and whether they stay the same between builds, is not said, and `map_names` and line 256 depend on it.

### R2-C-4. "The decision" is quoted without a source (Major)

- **Line:** 73
- "The decision's 'mark the map dirty and rebuild where ranking runs'" cites an authority the document never names. The same sentence leans on `rankJobs()` "after #83" without saying what #83 changes.

### R2-C-5. The list of map-edit actions does not match the behaviours (Major)

- **Lines:** 81, 175, 201, 205, 265, 305
- The document says there are "five server actions… each writes `map_names`". But `askAboutNode` starts a chat and edits no names. Show (unhide) and undoing a merge have no action listed.

### Nits

| ID      | Lines                  | Finding                                                                                                        |
| ------- | ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| R2-C-6  | 149                    | Route ordering is ambiguous: are node facts outside `retrieve`'s 40 included, and in what order?               |
| R2-C-7  | 29, 52, 56             | "The user's names" and "name rows" are used before `map_names` is defined at line 77.                          |
| R2-C-8  | 69, 72                 | Before the first build, `map_build` has no row. The implied "out of date" is never stated.                     |
| R2-C-9  | 182                    | "The card Needs you already uses" is undefined.                                                                |
| R2-C-10 | 228                    | "graphify" is undefined and not linked.                                                                        |
| R2-C-11 | 217                    | "Build step 7" is not linked.                                                                                  |
| R2-C-12 | 26, 212, 215           | "Tier" and "the tier's model" are not explained.                                                               |
| R2-C-13 | 166, 168, 201          | "Skill", "callable" and "step" are only implied.                                                               |
| R2-C-14 | 24, 153, 168           | `recall`, the "node score" and "#85's techniques" each need a line of explanation.                             |
| R2-C-15 | 13, 39-42, 189         | The product domain (jobs, reviews, requirements, ranking) is never introduced in one place.                    |
| R2-C-16 | 215                    | "As Connect GitHub does" assumes the reader knows how that runs as a task.                                     |
| R2-C-17 | 310                    | It is unclear which "labels" stay local.                                                                       |
| R2-C-18 | 308, 315, 320, 336-339 | Commit 6's test, commit 10's check and the "Summary test" name no file, and Files lists no `describeMap` test. |
