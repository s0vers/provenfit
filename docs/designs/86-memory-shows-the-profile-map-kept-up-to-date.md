# Memory shows the profile map, kept up to date

GitHub issue: s0vers/provenfit#86. Part of a series #82 to #88, built in order.

Depends on: [#85](85-prototype-a-profile-map-that-decides-what-retrieva.md), through its report. See [Entry condition](#entry-condition).

This issue ships two deliverables, one after the other. Part 1 is the map store and routing. Part 2 is the Memory page. Part 2 starts only once part 1 has shipped and passed its token check.

## Why

Retrieval today picks facts by a search over meaning and words, and sends a model whatever comes back. A map of the user, with the things they know and have done as nodes and each node holding its facts, lets retrieval pick facts by what a message names. A model then gets a few precise facts instead of a pile. [#85](85-prototype-a-profile-map-that-decides-what-retrieva.md) measures how much that saves.

Memory shows only learnings today, so it stays empty until the user turns down a job and gives a reason. It should also show what Provenfit knows about the user, laid out by what each fact is about. It shows the same nodes and spellings retrieval matches on. A wrong node the user hides, or a spelling they add, changes what retrieval finds on the next turn.

## Entry condition

#86 starts only once #85's report exists and recommends a map built with no model. If the report finds a no-model map too coarse to route with, #86 is planned again with the user before anything is built.

What #86 takes from the report:

1. **The verdict.** Routing on names and spellings alone sends fewer tokens than today and misses no more facts.
2. **The term list.** Where it lives, and for each term its name, its other spellings, its kind and its cluster (PostgreSQL; Postgres, pg; tool; Data).
3. **Node kinds.** Which kinds a no-model build finds, and how it finds projects, roles and personal details.
4. **Techniques and caps.** Which of #85's techniques ship, the fact cap at each call site in [Routing](#routing), whether the map's outline goes in the instructions, and whether `recall` replaces the `retrieve` chat tool.
5. **Edges.** Whether sending a node's neighbours helps routing, or edges are only shown.
6. **Gists and summaries.** Whether they are kept, at which tier, and what writing them for the 111 facts cost.
7. **The token figure.** Chat input tokens per turn for the shipped techniques, the scripted conversations it was measured on, and the per-round records used, so the same measure judges #86.

The rest of this doc stands without the report. That is the map built with no model, the user's names as input to the build, the fallback to today's search, the callable count and the Memory page.

## Words used here

- **Fact.** One statement about the user, a row in `chunks`. Editing a fact retires the row and adds a new one whose `replaces` points at the old.
- **Node.** A thing facts are about, such as a skill, a tool or a project. It has a name, other spellings, and the facts that mention it.
- **Spelling.** Another way of writing a node's name, such as Postgres for PostgreSQL. A fact that mentions any spelling belongs to the node.
- **Cluster.** A group of nodes such as Frontend or Data, taken from the term list.
- **Gist and summary.** A line about one node, and a few sentences about a cluster or about the user, written by a model. Built only if #85 keeps them.
- **Budget.** The daily cap on unattended spending, set in Settings. Unattended work does not start until one is set ([ARCHITECTURE.md](../../ARCHITECTURE.md), Cost).
- **Proven node.** A node one of whose current facts a current review cites as proof of a requirement.
- **Evergreen and amber.** The two colours that carry meaning. Evergreen means proven and amber means open ([DESIGN.md](../../DESIGN.md), Colour).
- **The fact hooks.** `afterFactsChanged()` and `afterFactRetired(id)` in `lib/learning/questions.ts`. Server actions and the import skills call them after facts change. They mark reviews stale and rank again.
- **Gap questions.** The `questions` rows that `ask_gaps` lists. Each is a requirement reviews leave open, with how many reviews leave it open, and the user answers yes or no.

## Part 1. The map store and routing

### What the user notices

Nothing on screen. Replies and skills are given facts the map picks first, then facts today's search finds. A fact the user just added is found on the next turn, with or without a budget.

### The map is built with no model

`buildMap()` in `lib/knowledge/map.ts` reads every current fact and every row of the user's names, and writes the whole map again. It makes no model call and costs nothing. There is one mode, a full build, and it does not run when nothing changed.

A build:

1. Gives each of the user's name rows its spellings first, so the user's merges and spellings win over the term list.
2. Makes a node from each remaining term of the term list, with the spellings no name row took.
3. Links a fact to every node it mentions by any spelling, as whole words, the way `mentions` in `lib/jobs/terms.ts` matches. The fact's words and word pairs are looked up in one table of spellings, so build time grows with the facts and not with facts times terms.
4. Adds the other node kinds the way #85's report says, for instance a project node for each GitHub document.
5. Leaves out a node with no facts. Its name row stays, so the node comes back with the user's changes when a fact names it again.
6. Joins two nodes with an edge when one fact names both, and counts those facts.

A build reads current facts only, so an edited fact's new id is linked like any other fact. Nothing has to follow `replaces`.

The build runs in one transaction that holds an advisory lock. Two builds at once run one after the other, and the second finds nothing to do. Readers see the previous map until the new one commits.

### When it is built

The map is out of date when a fact was added or retired, or a name row changed, after the last build. That is worked out from times already stored. `chunks.created_at`, `chunks.retired_at` and `map_names.updated_at` are compared with `map_build.built_at`. No dirty flag exists to set or to forget.

`ensureMap()` builds the map when it is out of date. Everything that reads the map calls it first, which is routing, the Memory page and the map edits. The fact hooks therefore stay as they are and call no skill and no model. A fact added on Profile, by an import, by a gap answer or by `e2e/seed.sql` is on the map the next time anything reads it. Facts stored before #86's migration are mapped on the first read.

This is the decision's "mark the map dirty and rebuild where ranking runs" (`rankAllSearches()` today, `rankJobs()` after #83), with the mark worked out instead of stored. It also covers `removeProfileFact`, which calls `afterFactRetired` and ranking but not `afterFactsChanged`. If #85's node score for `pick_jobs` ships, ranking reads the map through `ensureMap()`, so the rebuild runs where ranking runs.

### The user's names are input to the build

`map_names` holds one row per node the user has changed.

- **Rename** sets `name`. The key stays, so routing and the facts are unchanged.
- **Spellings.** The row's `spellings` replace the term list's spellings for that node. Adding or removing a spelling edits that list.
- **Merge A into B** adds A's name and spellings to B's row and deletes A's row, if it has one. The next build links A's facts to B. Taking those spellings off B undoes the merge.
- **Hide** sets `hidden`. A hidden node is built but neither drawn nor matched by routing. Its facts stay facts, on Profile and in today's search. To keep a fact from every model, the user removes the fact.

Refused, with the reason under the field:

- A new name or spelling another node already uses. The message is "Another node is called that. Merge them instead."
- Merging a node into itself.

### Tables

One migration, numbered after the migrations of #82 to #85 and registered in `lib/db/migrations/index.ts`:

```sql
create table map_names (
  key text primary key,
  name text,
  spellings text[],
  hidden boolean not null default false,
  updated_at timestamptz not null default now()
);

create table map_nodes (
  key text primary key,
  kind text not null,
  name text not null,
  cluster text not null,
  spellings text[] not null,
  hidden boolean not null
);

create table map_node_facts (
  node_key text not null references map_nodes (key) on delete cascade,
  fact_id uuid not null references chunks (id),
  primary key (node_key, fact_id)
);
create index on map_node_facts (fact_id);

create table map_edges (
  a text not null references map_nodes (key) on delete cascade,
  b text not null references map_nodes (key) on delete cascade,
  facts integer not null,
  primary key (a, b),
  check (a < b)
);

create table map_build (
  one boolean primary key default true check (one),
  built_at timestamptz not null
);
```

A node's `key` is its term-list name in lower case, such as `postgresql`, so it is the same in every build. `kind` gets a check constraint listing the kinds #85 names. A null `name` or `spellings` in `map_names` means the term list's.

| Table            | Holds                                                              | Read by                                        |
| ---------------- | ------------------------------------------------------------------ | ---------------------------------------------- |
| `map_names`      | The user's names, spellings and hidden nodes. Input to every build | `buildMap`, the Memory page                    |
| `map_nodes`      | The built nodes                                                    | Routing, the Memory page                       |
| `map_node_facts` | Which facts each node is about                                     | Routing, the Memory page                       |
| `map_edges`      | Nodes named in the same facts                                      | The node card; routing if #85 sends neighbours |
| `map_build`      | When the map was last built                                        | `ensureMap`                                    |

### Routing

`route(text, { limit, collections })` in `lib/knowledge/route.ts` takes the same options as `retrieve` and returns the same `Fact[]`.

`route` is built in the shape #85's report chose, at the cap it measured, so what ships is what was measured. #85 measures two shapes:

- **Fill.** Call `ensureMap()`. Find the nodes, not hidden, whose spellings the text mentions. Run today's `retrieve(text, { limit: max(40, limit), collections })`. Put the found nodes' facts first, then the rest of `retrieve`'s facts, and cut at the report's fact cap for that call site.
- **Replace.** Call `ensureMap()`. Find the nodes as above and send only their facts, up to the report's character cap. When nothing matches, run today's `retrieve` with its limit.

Either way, a fact that comes from a node is read with its document, so it carries `source` as `retrieve`'s facts do, and the `collections` filter applies to it. A message that names no node gets what it gets today, and with an empty map `route` returns exactly what `retrieve` returns. That is the fallback to today's search for every fact not yet on the map. If the report picks neither shape, Part 1 builds the map for the Memory page only and `route` is not added.

#85's other shipped techniques go on top of this, one commit each with its own test, in the order the report credits them.

| Call site                                                     | Today                                                                                         | With #86                                                                                                              |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `lib/threads/reply.ts:150`                                    | `retrieve(asked, 6)` into "Known facts"                                                       | `route(asked, 6)` in the same place. The facts go with the message, so the instructions stay the same and stay cached |
| `lib/skills/review-job.ts:155`, `lib/skills/reevaluate.ts:48` | `retrieve(requirement, 4)` per requirement                                                    | `route(requirement, 4)`                                                                                               |
| `lib/skills/write.ts:120`                                     | `retrieve` on the first 2,000 characters of title and description, `factsOffered[kind]` facts | `route` with the same text and cap                                                                                    |
| `lib/skills/interview-prep.ts:108`                            | `retrieve` on the same text, `factsOffered` facts                                             | `route` with the same text and cap                                                                                    |
| `lib/skills/ats-check.ts:80`                                  | A missing keyword counts as in the facts when one of `retrieve(term, 3)` mentions it          | It also counts when a node with facts has the keyword as a spelling, so Postgres finds PostgreSQL facts               |
| `lib/tools/retrieve.ts`, the `retrieve` chat tool             | Calls `retrieve`                                                                              | Calls `route`. Name and description unchanged                                                                         |

The caps are today's. #85's report may lower some, and a lowered cap lands in the same commit as the figure that justifies it.

### Callables

Part 1 adds no tool and no skill. `test/prompt-size.test.ts` caps chat tools and skills at 22 together, and today the count is exactly 22. #86 leaves the count where #85 leaves it. Building the map needs no prompt and no step, so it is a domain function and not a `map_profile` skill. If #85 ships `recall`, it takes the `retrieve` chat tool's place in `chatTools`, so the count holds.

## Part 2. The Memory page

### What the user sees

1. **The map.** A graph of what the user knows, in the layout the user picks before Part 2 is built (see [Drawing](#drawing)). Zoom and pan, and click a node to open it. A proven node is evergreen and every other node is in the text colour. Amber, which means open, and grey, which means missing, are not used on the map. Hidden nodes are not drawn.
2. **The list.** Under the map, the same tree as a list, one collapsed group per cluster. It is how a keyboard or screen reader reaches every node, and the quick way to scan. Clicking a node in the drawing opens it in the list. Hidden nodes come last, under Hidden, each with Show.
3. **A node opens in place** in the list, the way a job row does, as the node card. It shows:
   - the node's name and other spellings;
   - its facts, each the Profile fact row (`FactRow`), whose Remove retires the fact as it does on Profile;
   - the nodes it connects to, most shared facts first;
   - how many requirements it proves and across how many jobs ("Proves 12 requirements across 9 jobs");
   - Rename, Spellings, Merge into, Hide, and Ask in chat.
4. **Gap questions beside the map.** The open gap questions, with Yes and No, in the card Needs you already uses, answered through `answerGap`. A yes stores a fact, and the next read of the map links it to the node it names.
5. **Learnings** under the map, as today.
6. **When nothing is stored**, one line says that what Provenfit knows about the user shows here once they add a resume, their GitHub or a fact. Learnings show as today.
7. **The summary**, only if #85 keeps it. See [The summary](#the-summary-only-if-85-keeps-it).

Profile stays. It shows facts by where they came from, and Memory shows them by what they are about.

A requirement counts as proved by a node when a current review marks it proven with one of the node's current facts as evidence. Jobs are counted once each, from the reviews as #83 stores them. A review citing a retired fact is stale and does not count.

### Drawing

The user picks the layout before Part 2 is built. Two throwaway versions are drawn from the user's real map, on a prototype branch: a radial tree (the user at the centre, clusters around them, nodes around their cluster) laid out by `d3-hierarchy`, and a force-directed graph laid out by `d3-force`. Screenshots of both, in light and dark, stay local and git-ignored, since they show the user's data. Only the chosen layout's package ships, pinned to an exact version with its `@types` package, and its commit says it lays out the map. The app's own SVG draws the nodes with token classes, since `test/design.test.ts` rejects hex. One function in the drawing component maps a node's state to its class. Zoom and pan move the SVG `viewBox` on pointer and wheel events, with no further package. Nothing animates, so reduced motion needs no case.

The drawing takes the pane's full width. The list and everything else stay in the 640px `wide` column. DESIGN.md gets that exception.

### In the conversation

The node card is one component, `components/memory/node-card.tsx`, drawn on Memory and in the conversation. Its buttons call the same server actions in both places. Buttons are not callables, so the count does not change.

Ask in chat starts a new chat, the way #82 starts one. It stores the user's message "What do you know about <name>?", then an agent message carrying the node card as a `map_node` result built with no model, then starts a reply. `brief()` gives the model the node's name, facts and connections, so the reply needs no round to look them up. The step reads "Opening <name>". `map_node` joins `skillResult` in `lib/skills/results.ts` though no skill returns it, so the union's comment changes from "when a skill ran for it" to "when a skill or a button made it". A hidden node has no Ask in chat.

### Map edits

Five server actions in `app/actions.ts` change the map: `renameNode`, `setSpellings`, `mergeNode`, `hideNode` and `askAboutNode`. Each has its zod schema in `app/forms.ts`, writes `map_names` through `lib/knowledge/map.ts`, calls `ensureMap()` and revalidates. Facts change only through the existing fact actions.

### The summary (only if #85 keeps it)

If #85 drops gists and summaries, this section is not built and Memory has no summary. Then nothing on the map costs money and nothing needs a cost warning.

- **What the user sees.** At the top of Memory, a few sentences about the user with the date they were written, each linked to the nodes it draws on. Gists show on node cards. A sentence is fixed by fixing the facts or names it draws on, not edited.
- **Code.** `describeMap(context, { again })` in `lib/skills/describe-map.ts`. It is not registered as a skill, so it adds no callable. One `generate` call named `describe_map` per cluster writes its nodes' gists and its summary, and one more writes the user's summary from the cluster summaries. Tier, timeout and effort are what #85 measured. Each gist and sentence is checked with `ungrounded` against the facts it draws on, and dropped if it fails. Contact details become placeholders inside `lib/ai`, as on every call.
- **Spending once.** Each text is stored with a hash of the fact ids it was written from. A cluster whose hash has not changed is not written again, so with nothing changed `describeMap` makes no call.
- **Daily.** `runDailyIfDue` in `lib/worker/daily.ts` calls it after the daily search, in the same task, with `unattended: true`. It calls `assertWithinBudget()` once and passes `budgetChecked: true`, so a description that starts is finished. With no budget set, or today's spent, it does not start, and the old texts stay with their date. A failure is logged and the texts stay. `describeMap` holds an advisory lock, so a daily run and Rebuild summary never write at once. A daily run that waited finds the hashes current and makes no call.
- **Rebuild summary.** A button on the summary writes every text again, ignoring the hashes. A dialog first shows the estimated cost, which is the facts' text at four characters a token priced through `costUsd` for the tier's model. When `costUsd` returns null, as for a local model, the dialog says the cost is unknown. Confirm runs it as a task in the conversation, as Connect GitHub does. Its card is the summary component, as a `map_summary` result, with what it cost.
- **Table.** `map_texts (key text primary key, text text not null, nodes text[] not null, facts_hash text not null, written_at timestamptz not null)`. The key is a node key, `cluster:<name>` or `user`.
- **Eval.** `evals/describe-map.eval.ts`, as build step 7 asks of anything with prompts.

## Choices made

| Choice               | Taken                                                                                                                            | Not taken, and why                                                                                                                                                   |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| How the map is built | With no model, in full                                                                                                           | A model-built map that keeps itself current needs a task, budget gating, a watermark and a cost prompt on every change                                               |
| Updates              | None. Every build is full                                                                                                        | An update mode saves nothing at this size and adds the watermark and its bugs                                                                                        |
| When it is built     | On read, when stored times say it is out of date                                                                                 | A build in each hook misses `removeProfileFact`. A stored dirty flag can be forgotten                                                                                |
| The user's changes   | Input to the build                                                                                                               | An overlay on built nodes needs keys that survive a build, matching rules and a screen for orphans                                                                   |
| Gaps                 | The existing gap questions beside the map                                                                                        | Amber gap nodes need requirement-to-node matching, a threshold, an outcome for "no" and a second way to answer. Moved to a [follow-up](followups/86.md)              |
| Layout               | The user picks between a radial tree (`d3-hierarchy`) and a force-directed graph (`d3-force`), both prototyped on their real map | A radial tree reads more clearly at 100 to 300 nodes; a force graph is closer to graphify's look but moves on every load. The user chose to see both before deciding |
| Building the map     | A domain function                                                                                                                | A `map_profile` skill would be a 23rd callable                                                                                                                       |
| Scope                | Two parts in one issue, part 2 after part 1                                                                                      | Two issues. The series keeps the map and its page together, and part 2 waits for part 1's token check                                                                |

## Not doing

- Boost and suggested-spelling controls on a node. They belong to #85's "retrieval that improves with use" follow-up, where any boost that changes what the model sees goes through approval. The user's own spellings stay.
- The embedding model and reranker switch, and work and answers reused across chats. Both are #85's.
- An incremental update, and a map built by a model.
- Editing the summary, or correcting it a sentence at a time.
- Editing clusters, moving a node to another cluster, export of the map, and a history of map edits.
- Amber gap nodes, and Memory on narrow screens. Both are [follow-ups](followups/86.md).

## Risks and limits

- **A coarse map.** A no-model build may miss roles and certifications. Routing then falls back to today's search, so it is never worse than today, and the page shows fewer nodes. The entry condition stops #86 if the map is too coarse to route with.
- **Spellings that are also words.** Go, R and C name languages and are common words. The term list should leave such spellings out, and the user can hide a wrong node.
- **Build time.** Builds run on read. Each build logs how long it took. If a real profile's build passes 200ms, the build moves to the worker with the same out-of-date check.
- **Personal data.** The check on the user's real profile happens on their machine, and its screenshots are not committed. e2e screenshots come from `e2e/seed.sql`, whose facts are made up.

## Done when

Part 1:

- With no budget set, a fact added on Profile, by an import or by a gap answer is returned by `route` on the next call.
- Building the map adds no row to `model_calls`.
- Two builds from the same facts and names give the same rows.
- With an empty map, `route(text, n)` returns the same facts as `retrieve(text, n)`.
- A renamed, merged, re-spelled or hidden node keeps the user's change after a fact is added, changed or removed.
- A hidden node is never matched by routing, and its facts are still stored, still on Profile and still found by today's search.
- A node whose only fact is removed is left out of the map, and comes back with the user's changes when a fact names it again.
- `test/prompt-size.test.ts` passes with its cap unchanged.
- On #85's scripted conversations, measured #85's way, chat input tokens per turn are at or below #85's figure for the shipped techniques.
- ARCHITECTURE.md changes in the commits that need it. Data gets the five tables. Domain gets "Node". Layout's `lib/knowledge/` line adds the profile map and routing. Tools says `retrieve` searches through the map first. Behaviour gets a line on building the map with no model. The Learning loop's step 2 says a wrong node is hidden or renamed on Memory. Rules gets rule 6 widened to "every result card has one typed shape and one component", since the `map_node` card is made by a button, not a skill. The Skills table and Build order stay as they are.

Part 2:

- e2e on the seeded data covers the map and list showing; a node opening with its facts, connections and proof count; a fact edited in a node card changing on Profile; a rename, a new spelling, a merge and a hide still there after a reload; Show bringing a hidden node back; a gap question answered Yes adding a fact; and Ask in chat opening a chat with the node card. Screenshots in light and dark.
- axe reports no violations on `/memory`, in light and in dark.
- `test/design.test.ts` passes with the drawing in place.
- The user checks the map on their own profile, in light and dark, and finds every node label readable and every cluster told apart. Those screenshots stay on their machine.
- DESIGN.md gets the Memory width exception under Shell, and the profile map under Signature components, with evergreen for proven nodes and amber left off the map.
- If the summary ships, `describeMap` makes no call when nothing changed, the daily run does not start it with no budget set, a sentence that fails `ungrounded` is dropped, Rebuild summary shows its cost before it runs, and `pnpm eval` runs `evals/describe-map.eval.ts`.

## Implementation plan

### Files

Created:

- `lib/db/migrations/<next>-map.ts`, the five tables.
- `lib/knowledge/map.ts`, the map's types, `buildMap`, `ensureMap`, reading the map, and the name changes (rename, spellings, merge, hide).
- `lib/knowledge/route.ts`, `route`.
- The term list, at the path and in the format #85's report gives.
- `test/map.test.ts` and `test/route.test.ts`, on `test/create-database.ts`.
- `components/memory/map-drawing.tsx`, `components/memory/map-list.tsx` and `components/memory/node-card.tsx`.
- For the summary only, `lib/db/migrations/<next>-map-texts.ts`, `lib/skills/describe-map.ts`, `components/memory/summary.tsx` and `evals/describe-map.eval.ts`.

Changed:

- `lib/db/migrations/index.ts`.
- The call sites in [Routing](#routing) and `lib/tools/retrieve.ts`.
- `lib/skills/results.ts`, `lib/skills/brief.ts`, `components/results/index.tsx` and `components/conversation/steps.ts`, for `map_node` (and `map_summary`).
- `app/actions.ts`, `app/forms.ts` and `app/memory/page.tsx`.
- `package.json`, for `d3-hierarchy` and `@types/d3-hierarchy`.
- `e2e/seed.sql` and `e2e/screens.spec.ts`.
- For the summary only, `lib/worker/daily.ts`.
- ARCHITECTURE.md and DESIGN.md.

### Commits

Each commit passes `pnpm check`. Each part ends with the Docker image built.

Part 1:

1. Store the profile map. The migration and the Data rows in ARCHITECTURE.md. Checked by `test/migrate.test.ts`.
2. Build the profile map from the facts with no model. `buildMap`, `ensureMap` and the term list. Checked by `test/map.test.ts` for no model call, the same rows twice, a fact added with no budget, and a node with no facts left out.
3. Keep the user's names for the map across builds. Checked by `test/map.test.ts`, which shows a rename, spellings, a merge, a hide and Show surviving a build after a fact is added, changed and removed, and a taken name and a self-merge refused.
4. Pick facts through the map first. Checked by `test/route.test.ts` for the empty map equal to `retrieve`, hidden nodes never matched, and facts on no node still found.
5. Send facts through the map in replies and skills. The call sites and the tool. Checked by `pnpm test`, and `pnpm eval` for `review-job` and `chat` still passing.
6. Count a keyword a node spells as in the facts. Checked by a test that `ats_check` finds a PostgreSQL fact for Postgres.
7. #85's other shipped techniques, one commit each, each with its test.
8. Measure chat tokens on #85's conversations, on this machine. The numbers go in the pull request, and the labels stay local.

Part 2:

9. Draw the profile map on Memory. `d3-hierarchy`, the drawing, the list and the page, with DESIGN.md. Checked by `pnpm e2e` axe on `/memory` and the screenshots.
10. Open a node in place with its facts, connections and proof count.
11. Rename, merge, re-spell and hide a node. The actions and their schemas.
12. Show the gap questions beside the map.
13. Ask in chat about a node. `map_node`, its `brief()` case and its step label.
14. Seed the map's facts, a hidden node and a gap question, and cover Part 2's e2e list.
15. For the summary only, the `map_texts` migration; `describeMap` with its tests and eval; the daily call; then Rebuild summary with its dialog and card.

### Edge cases and the test for each

| Case                                 | Expected                                                                 | Test                                                     |
| ------------------------------------ | ------------------------------------------------------------------------ | -------------------------------------------------------- |
| No facts                             | No nodes, the one-line empty state, learnings as today                   | `test/map.test.ts` builds zero nodes                     |
| Facts that name no term              | No nodes for them; `route` returns what `retrieve` returns               | `test/route.test.ts`                                     |
| A node's only fact removed           | Node left out; its name row kept; back with its changes when named again | `test/map.test.ts`                                       |
| A fact edited                        | The new id is linked; the old one is not                                 | `test/map.test.ts`                                       |
| Merge, then a build                  | The merged node's facts sit on the target                                | `test/map.test.ts`                                       |
| Merge chain, A into B then B into C  | C holds A's and B's spellings                                            | `test/map.test.ts`                                       |
| Merge undone by removing spellings   | A comes back as its own node                                             | `test/map.test.ts`                                       |
| A name or spelling another node uses | Refused with its message                                                 | `test/map.test.ts`                                       |
| Two builds at once                   | Same rows, one build does the work                                       | `test/map.test.ts`, two `ensureMap()` calls in parallel  |
| A GitHub import of many facts        | One build on the next read                                               | `test/map.test.ts`, facts inserted in bulk then one read |
| No budget set                        | Map and routing work; the summary does not start                         | `test/map.test.ts`; summary test                         |
| Budget spent mid-day                 | The summary does not start; old texts stay                               | Summary test                                             |
| Local model with no price            | The dialog says the cost is unknown                                      | Summary test                                             |
| Rebuild summary during the daily run | One waits for the other; the daily run then makes no call                | Summary test                                             |

## Before building

This plan went through two Elephant-Goldfish review rounds, the last one by agreement. Round 2's blockers are fixed in this text. Its majors are not: before the first commit, work through the majors in `docs/designs/reviews/86/round2/consolidated_review_report.md` and settle each in this doc or in the code.

## Follow-ups

Split out during the Elephant-Goldfish review, each its own issue:

- s0vers/provenfit#102: Gap nodes on the map
- s0vers/provenfit#103: Memory on narrow screens
