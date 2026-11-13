# Stage 6: Comprehension Test — #86

**Target:** `docs/designs/86-memory-shows-the-profile-map-kept-up-to-date.md` (FeatureRange 1-65, DetailedRange 32-65)
**Reviewer:** `egm-comprehension` — completed. Read the document alone, no context files, no standard.

**Verdict:** Every section could be paraphrased, so no Blocker. The Design section only works for a reader who already knows #85, and three of the five Done-when criteria depend on numbers or schema that #85 sets.

## What this proposes

The Memory page will show what Provenfit knows about the user, not just "learnings". It will have:

- a short summary at the top, built automatically, with a date and links;
- a zoomable mind map: the user at the centre, then clusters, then nodes for skills, tools, projects and so on;
- amber "gap" nodes for requirements that many jobs ask for but no fact covers;
- a side panel for each node, where facts, spellings, merges, renames and hiding can be edited.

The map is the same structure #85 uses to choose what retrieval sends to the model. Fixing it on the page therefore fixes what the model sees.

A skill called `map_profile` keeps the map current:

- an incremental "Update" runs on fact changes and once a day, held to a budget;
- a manual "Update now" and a full "Rebuild" run on the user's say, and Rebuild asks first and shows its estimated cost.

User edits are stored apart from the extracted map and applied on top, so updates and Rebuild never undo them. Drawing uses d3-hierarchy and d3-force with the app's own SVG. Below 768px, and for screen readers, an indented list takes the map's place. #85's routing also replaces the fixed six facts in `reply()` and the broad `retrieve` in skills.

## How the existing system works, per this document

- Memory currently shows only learnings, so it is empty for most users.
- A Profile page lists facts grouped by where they came from, using a "fact row" component.
- Facts can be added, edited and retired. An edit produces a successor via `replaces`, and hooks `afterFactsChanged` and `afterFactRetired` fire.
- An existing `ask_gaps` counts open job requirements that no fact covers and can ask the user a "gap question".
- A worker does a daily pass. Model use is held to a user-set budget.
- `reply()` currently sends a fixed six facts to chat, and skills use a broad `retrieve`.
- #85, a prerequisite, defines a summary tree, node/edge tables, retrieval boosts, suggested spellings and a routing technique, and measures token cost. None of these is described here.

## Findings

### C-1. What #85 provides is never summarised - Major

- **Scope:** lines 5, 9, 13, 21, 44, 55, 63
- The design leans on #85 for the summary tree and layers, retrieval boosts, suggested spellings, the table schema, "the routing #85 proved useful" and "the shipped techniques". Line 5 says "built the way #85 recommends" but states or links no recommendation. A new reader cannot tell what a summary layer is (needed for line 52), what a retrieval boost is or what accepting/resetting one does (line 21), or what routing line 55 puts into `reply()` and skills.
- **Fix:** add a short "What #85 gives us" paragraph and a link to #85's report.

### C-2. "Budget" is never defined - Major

- **Scope:** lines 26-27, 55, 59
- What it limits, over what period, where it is set, and what happens when it runs out mid-update (stop, defer, skip) are unstated, so line 59 is not testable from the document.

### C-3. The map's shape is open but the rest is written as settled - Major

- **Scope:** line 36 (and 40, 62)
- "The user picks" seems to mean the product owner, while "user" elsewhere means the end user. Line 40 and line 62 do not say which layout is built or whether both d3 libraries are needed. "pstack's Prototype playbook" and "graphify style" are undefined references.

### C-4. Two Done-when criteria cannot be checked from this document - Major

- **Scope:** lines 59, 63
- "At an update's cost, not a rebuild's" has no threshold; "at or below what #85 measured" depends on a number not stated here.

### C-5. Map generation is only vaguely described - Major

- **Scope:** lines 15, 23, 44-46, 52
- The document never says a model extracts nodes, clusters and edges, or how clusters are chosen. "Merges nodes and edges" (line 52) could mean merging new extraction or merging duplicates (a user action at line 23). Gap matching (exact, fuzzy, model?) and the "many jobs" threshold are not given.

### C-6. Project identifiers used without a gloss - Nit

- **Scope:** lines 44, 46, 50, 55
- `replaces`, `afterFactsChanged`, `afterFactRetired`, `ask_gaps`, `reply()`, `retrieve`, the worker's daily pass, "Skill" — one clause each.

### C-7. "Proven", "evergreen", "requirements/jobs" undefined - Nit

- **Scope:** lines 14, 15, 20

### C-8. "Never empty once anything is stored" is ambiguous - Nit

- **Scope:** line 24
- Read as the Learnings section, it seems to conflict with line 9.

### C-9. Promised behaviours with no Done-when criterion - Nit

- **Scope:** lines 57-65
- Hiding a node keeps its facts (23); accept/remove/reset boosts and spellings (21); summary sentences linking to nodes (13); Ask in chat (22); the no-budget "updates paused" message (26).
