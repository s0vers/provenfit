# Memory shows the profile map, kept up to date

GitHub issue: s0vers/provenfit#86. Part of a series #82 to #88, built in order.

Depends on: [#85](85-prototype-a-profile-map-that-decides-what-retrieva.md), through [its report](85-report.md). See [What #85 settled](#what-85-settled).

This issue ships two deliverables, one after the other. Part 1 is the map store and routing. Part 2 is the Memory page. Part 2 starts only once Part 1 has passed its token check, and its drawing only once the user has picked a layout.

## Why

Retrieval today picks facts by a search over meaning and words. A map of the user, with the things they know and have done as nodes and each node holding its facts, lets retrieval put first the facts a message names. #85 measured that on a copy of the user's data: at the same number of facts, the model gets more of the facts it needs.

Memory shows only learnings today, so it stays empty until the user turns down a job and gives a reason. It should also show what Provenfit knows about the user, laid out by what each fact is about. It shows the same nodes and spellings retrieval matches on. A wrong node the user hides, or a spelling they add, changes what retrieval finds on the next turn.

## What #85 settled

[#85's report](85-report.md) recommends a map built with no model, so #86 goes ahead. Its numbers use agent-written labels the user has not checked yet. A corrected label set regrades them in code from the stored runs, with no new spend. Only a regrade that turns the recommendation over sends #86 back to the user.

1. **Routing ships in the fill shape** ([report §1](85-report.md#1-routing-go-or-no-go-and-its-shape)). On the held-out half, chat got 83% of its needed facts instead of 76%, and reviews were offered 56% of their proofs instead of 40%. Chat input was 11% higher, a tie by its range. Review and resume input were 3% and 6% lower. Routing does not save tokens; it sends better facts at the same size.
2. **At today's fact counts** ([report §3](85-report.md#3-routing-settings)): 6 facts for a chat turn, 4 per requirement, 40 for a resume or cover letter, 80 for a CV. No neighbours: in reviews they added characters and no proofs.
3. **The order.** Facts named by the most matched nodes come first, then by `retrieve`'s rank. Today's `retrieve` fills the rest up to the cap.
4. **The common-word rule.** A name the term list flags as a common word (Go, Rust, Swift, React, Next.js, Express, REST, Spring, Bun and others, 35 of 251) routes only when written with its capital and not as a sentence's first word, or through a spelling that is not a word ("golang", "Next.js"). None of #85's 18 no-fact turns, "go ahead" and "react to this" among them, routed anywhere.
5. **The build** ([report §4](85-report.md#4-the-no-model-build)). The term list is `lib/jobs/technologies.ts`, 251 entries in 11 categories with spellings and the common-word flag, taken from the prototype branch. Node kinds are skill, tool, project, role, certification and personal detail. A `github` document is a project. A role is "Title at Company" in a `resume` fact. A certification is a Credentials entry. A personal detail is years of experience, a spoken language or work eligibility, by fixed patterns.
6. **No model layer** ([report §6](85-report.md#6-the-optional-model-layer)). No gist or summary is written by a model. A node's gist is one of its facts, copied. Nothing on the map costs money, so nothing needs a budget, a cost dialog or a Rebuild summary button.
7. **When it is built** ([report §7](85-report.md#7-rebuild-time)). A build takes 115 ms on the user's 111 facts and 830 ms on five times as many. That is too slow to run in front of every turn, so the map is rebuilt when facts change, where ranking runs today, and every reader reads what was stored.
8. **The chat baseline** ([report §8](85-report.md#8-the-chat-baseline-for-86)). Fill at 6, 4 and 40 sends **4,925 input tokens a chat turn [4,433 to 5,488]**, held-out half, 3 runs. Today's code sent 4,429 [4,263 to 4,857].
9. **The tool list is unchanged** ([report §9](85-report.md#9-the-tool-list)). There is no `recall`, `retrieve` stays a chat tool, and the 22-callable cap in `test/prompt-size.test.ts` holds.

## Words used here

The product's terms are in [ARCHITECTURE.md](../../ARCHITECTURE.md#domain). These are this issue's own.

- **Node.** A thing facts are about, such as a skill, a tool or a project. It has a key, a name, a kind, a cluster, its spellings and the facts that mention it.
- **Spelling.** A way of writing a node, such as Postgres for PostgreSQL. A node's term-list name is always one of its spellings. A fact that mentions any spelling belongs to the node.
- **Cluster.** A group of nodes. For a term it is the term's category, such as Frontend or Data. Projects, roles and personal details sit in the fixed clusters Projects, Roles and About.
- **Gist.** One of a node's facts, copied word for word, shown under its name in the list.
- **Name row.** A row of `map_names`: the user's change to one node. See [The user's names](#the-users-names-are-input-to-the-build).
- **Proven node.** A node one of whose current facts the latest review of some job cites as proof of a requirement. See [Proof](#proof).
- **The fact hooks.** `afterFactsChanged()` and `afterFactRetired(id)` in `lib/learning/questions.ts`. Server actions and the import skills call them after facts change. They mark reviews stale and rank again.

## Part 1. The map store and routing

### What the user notices

Nothing on screen. Replies and skills are given the facts a message names first, then the facts today's search finds, at today's counts.

### The map is built with no model

`buildMap()` in `lib/knowledge/map.ts` reads every current fact with its document, and every name row, and writes the whole map again. It makes no model call. There is one mode, a full build.

A build:

1. Makes a node from each term of the term list, each GitHub document (a project), each role and each personal detail the patterns find. The rules are the prototype's (`findNodes` in `evals/profile-map/map.ts` on the prototype branch), moved into `lib/knowledge/map.ts` with tests.
2. Applies the name rows. A node whose name another row lists as a spelling is merged into that row's node and is not made. A row's `spellings` replace the node's own, with its term-list name kept. A spelling another row took is taken off every other node.
3. Links a fact to every node one of whose spellings it names. An ordinary spelling is matched with `mentions` from `lib/jobs/terms.ts`, as whole words in any case, plural or not. A spelling that is a common word follows the [common-word rule](#what-85-settled). Whether a spelling is a common word is a property of the spelling, not of the node, so a common spelling merged into another node keeps its rule.
4. Leaves out a node with no facts. Its name row stays, so the node comes back with the user's changes when a fact names it again.
5. Picks each node's gist: the fact that names the most of the nodes it shares facts with, then the shortest, then the lowest id.

A build reads current facts only, so an edited fact's new id is linked like any other fact. Nothing has to follow `replaces`.

Building twice from the same facts and names gives the same rows.

### When it is built

`refreshMap()` builds the map when it is out of date and does nothing otherwise.

- **Out of date** means the hash stored in `map_build` differs from the hash of what a build reads now: every current fact's id with its document's name, every name row, and the term list. A missing `map_build` row is out of date. Nothing is marked dirty, so nothing can forget to mark it.
- **Checked first, outside the lock.** Computing the hash is one query over ids, so a call with nothing changed costs that query.
- **One build at a time.** A build takes a session advisory lock (`pg_advisory_lock`, key `75860086`, a key no other code uses), then opens a REPEATABLE READ transaction. It reads the hash, the facts and the names in that one snapshot, checks the hash again, and returns if another build already did the work. Otherwise it writes the map and the hash it read, commits, and lets the lock go. A fact that commits while a build runs is not in its snapshot, so the stored hash differs from the next one and the next refresh builds again. Readers see the previous map until the new one commits.
- **Where it runs.** `rankJobs()` calls it when it ranks every job, which is where every fact change already ends: `afterFactsChanged()`, `removeProfileFact`, `reevaluate` and the learning actions. Import skills call `afterFactsChanged()` once after all their facts are stored, so a GitHub import of many repositories builds once. The map edits call it after writing a name row. `instrumentation.ts` calls it once after the migrations, so facts stored before #86's migration, or written to the database by hand, are mapped when the app starts.
- **A failed build** is logged with its error. The last committed map stays, and ranking goes on.
- **Its time** is logged on every build. If a real profile's build passes 2 seconds, the build moves to the worker as a task.

Routing never builds. It reads what is stored. The Memory page calls `refreshMap()` before it reads, which costs one hash query when the map is current. That puts facts written outside the app on the page, such as `e2e/seed.sql`, which CI and the e2e runs load after the app has started.

### The user's names are input to the build

`map_names` holds one row per node the user has changed. Its functions live in `lib/knowledge/map.ts`, and each ends with `refreshMap()`.

- **Rename** sets `name`. The name is for display. The key stays, and the node's term-list name stays a spelling, so routing and the facts are unchanged.
- **Spellings.** The row's `spellings` replace the node's own. Adding or removing one edits that list. The term-list name cannot be removed.
- **Merge A into B** adds A's name and spellings to B's row and deletes A's row, if it has one. A merge into a node with no row first copies B's own spellings into its new row. The next build links A's facts to B. Taking A's name off B's spellings undoes the merge, and A comes back without the rename or hide it had before.
- **Hide** sets `hidden`, and **Show** clears it. A hidden node is built and kept, but it is not drawn and routing does not match it. Its facts are still facts: on Profile, in today's search, and in what `retrieve` adds to fill. To keep a fact from every model, the user removes the fact. To stop a node matching a common word, the user removes that spelling; hiding the node would hide its real facts too.

Refused, with the reason under the field:

- A name or spelling another node uses, among `map_nodes`, hidden ones included, and other name rows. The node being merged does not count. The message is "Another node is called that. Merge them instead."
- Merging a node into itself.
- A key that is not on the map, such as one merged away since a card was drawn. The message is "That is no longer on the map."

### Tables

Migration `0018-profile-map.ts`, registered in `lib/db/migrations/index.ts`:

```sql
create table map_names (
  key text primary key,
  name text,
  spellings text[],
  hidden boolean not null default false
);

create table map_nodes (
  key text primary key,
  kind text not null check (kind in ('skill', 'tool', 'project', 'role', 'certification', 'personal')),
  name text not null,
  cluster text not null,
  spellings text[] not null,
  gist text not null,
  hidden boolean not null
);

create table map_node_facts (
  node_key text not null references map_nodes (key) on delete cascade,
  fact_id uuid not null references chunks (id) on delete cascade,
  primary key (node_key, fact_id)
);
create index on map_node_facts (fact_id);

create table map_build (
  one boolean primary key default true check (one),
  hash text not null,
  built_at timestamptz not null
);
```

- **The key** is `kind:name`, lower case: `tool:postgresql`, `role:frontend developer at acme`, `personal:5 years of experience`. A project's is `project:owner/repo`. A key never uses a document id, which changes on re-import and would lose the user's changes. Kinds in the key mean a repository named `react` and the React tool are two nodes.
- **`spellings`** in `map_nodes` holds every spelling the build matched on, the name first. A null `name` or `spellings` in `map_names` means the node's own.
- **Connections** are worked out when read, by a self-join of `map_node_facts`: two nodes are connected by each fact they share. No edge table is stored, since routing sends no neighbours.

| Table            | Holds                                                              | Read by                             |
| ---------------- | ------------------------------------------------------------------ | ----------------------------------- |
| `map_names`      | The user's names, spellings and hidden nodes. Input to every build | `buildMap`, the Memory page         |
| `map_nodes`      | The built nodes                                                    | Routing, the Memory page, the edits |
| `map_node_facts` | Which facts each node is about                                     | Routing, the Memory page            |
| `map_build`      | The hash of what the map was last built from, and when             | `refreshMap`                        |

### Routing

`route(text, { limit, collections })` in `lib/knowledge/route.ts` takes the same options as `retrieve` and returns the same `Fact[]`. It is the prototype's `filled`, which #85 measured:

1. Read the stored nodes that are not hidden, and keep those one of whose spellings `text` names.
2. Run `retrieve(text.slice(0, 2000), { limit: 80, collections })`. Eighty is the pool the prototype ranked against. `retrieve` merges two searches of forty candidates each and orders them the same way at any limit, so its first `limit` facts are exactly `retrieve(text, { limit })`.
3. Count, for each fact of a matched node, how many matched nodes name it. Keep facts in `collections`. Order them by that count, then by their place in `retrieve`'s list (a fact not in it comes after those that are), then by id. A fact that is not in `retrieve`'s list is read with its document, so it carries `source` like the rest.
4. Return those facts, then `retrieve`'s that are not among them, cut at `limit`.

The text is matched in full, and only the search reads the first 2,000 characters, as the prototype did. Callers stop cutting the text themselves.

**Fallbacks.** A message that names no node gets exactly what `retrieve` gives it today, and so does every call with an empty map. If reading the map fails, `route` logs the error and returns `retrieve`'s facts, so a broken map never leaves a reply without facts.

| Call site                                                                                     | Today                                                                                   | With #86                                                                                         |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `reply` in `lib/threads/reply.ts`                                                             | `retrieve(asked.slice(0, 2000), { limit: factsGiven }).catch(() => null)`, 6 facts      | `route(asked, { limit: factsGiven }).catch(() => null)`. The facts go with the message, as today |
| The `review_job` and `reevaluate` skills, each calling `reviewPosting`                        | `retrieve(text, { limit: factsOffered })`, 4 per requirement                            | `route(text, { limit: factsOffered })`                                                           |
| `writer` in `lib/skills/write.ts`, behind `build_resume`, `build_cv` and `write_cover_letter` | `retrieve` on the first 2,000 characters of title and description, `factsOffered[kind]` | `route` on title and description, same cap: 40 for a resume or cover letter, 80 for a CV         |
| The `interview_prep` skill in `lib/skills/interview-prep.ts`                                  | `retrieve` on the same text, `factsOffered` facts                                       | `route` on the same text and cap                                                                 |

The `retrieve` chat tool keeps calling `retrieve`. #85 measured the fill shape with the tool unchanged (`retrieveLimit: 8` in every configuration), and the tool list stays as it is.

The `ats_check` change, counting a keyword a node spells as in the facts, is not part of #86. It belongs to [#85's follow-ups](followups/85.md) (s0vers/provenfit#101), which need their own labelled set.

### Callables

Part 1 adds no tool and no skill. `test/prompt-size.test.ts` caps chat tools and skills at 22 together, and today the count is exactly 22. Building the map needs no prompt and no step, so it is a domain function and not a skill.

### The token check

#85's stored runs say what the fill shape costs. The check shows that what ships is that fill shape, with no new spend.

`evals/profile-map/route-check.ts` runs on a copy of `provenfit_prototype` migrated to #86, the prototype's eval set and its stored runs. For every held-out chat turn, requirement and resume, it compares the fact ids `route` returns with the ids the stored fill run recorded. Same facts in the same order means the same text beside the conversation, so #85's 4,925 tokens a chat turn [4,433 to 5,488] is the figure for what ships.

- **Passes** when every chat list is identical, since #85's figure is chat tokens a turn. Reviews and resumes may differ, and each difference is printed with the characters it adds. Since the fix that matches a spelling ending in "js" as written, one requirement of 62 gets 112 more characters and one more of its needed facts, 2 of 4 against 1, and one resume gets the same facts in another order.
- **Otherwise** it prints each difference with the characters it adds or removes. If the added characters put the median chat turn above 4,925 tokens, at #85's 6.4 characters a token, Part 1 is not merged and #86 goes back to the user, who decides whether to approve a paid run.

## Part 2. The Memory page

### What the user sees

1. **The map.** A drawing of what the user knows, in the layout the user picks (see [Drawing](#drawing)). Zoom and pan, and click a node to open it. A proven node is evergreen and every other node is in the text colour. Amber, which means open, and grey, which marks a missing requirement, are not used on the map. Hidden nodes are not drawn.
2. **The list.** Under the map, the same nodes grouped by cluster, one collapsed group per cluster, each node with its gist. It is how a keyboard or screen reader reaches every node, and the quick way to scan. Clicking a node in the drawing opens it in the list. Hidden nodes come last, under Hidden, each with Show.
3. **A node opens in place** in the list, the way a job row does, as the node card. It shows:
   - the node's name and other spellings;
   - its facts, each the Profile fact row (`FactRow`), with its edit and Remove as on Profile;
   - the nodes it connects to, most shared facts first;
   - how many requirements it proves and across how many jobs ("Proves 12 requirements across 9 jobs");
   - Rename, Spellings, Merge into, Hide, and Ask in chat.
4. **Gap questions beside the map.** The open gap questions, with Yes and No, in the card "Needs you" already uses (`Ask`, exported from `components/shell/needs-you.tsx`), answered through `answerGap`. They sit in the 640px column. A yes stores a fact, and the map is rebuilt as for any fact.
5. **Learnings** under the map, as today.
6. **When nothing is stored**, one line says that what Provenfit knows about the user shows here once they add a resume, their GitHub or a fact. Learnings show as today.

Profile stays. It shows facts by where they came from, and Memory shows them by what they are about.

### Proof

A node proves a requirement when the job's latest review marks it proven and cites one of the node's current facts as evidence. The latest review is `jobs.review`, whatever `jobs.review_stale` says: `afterFactsChanged` marks stale every review that leaves anything open, and proof must not vanish each time a fact is added. A review citing a retired fact does not count, since a retired fact is on no node.

`nodeProof(key)` in `lib/knowledge/map.ts` counts it in one query: each requirement of `jobs.review->'requirements'` whose status is proven, joined through its `evidence[].factId` to `map_node_facts`, counting requirements and distinct `jobs.id`. A node is proven when that count is above zero.

### Drawing

The user picked the force-directed graph on 14 Nov 2026. Two throwaway versions were drawn on branch `prototype/86-map-layout` from a seeded profile shaped like the user's: a radial tree (the user at the centre, clusters around them, nodes around their cluster) laid out by `d3-hierarchy`, and a force-directed graph laid out by `d3-force`, its positions computed once and not animated. The user saw screenshots of both in light and dark. The user's real data is never in a committed screenshot.

The drawing is the prototype's force layout: link, charge and collide forces, and a pull toward an anchor for each cluster so clusters are told apart, run a fixed number of ticks at once so it draws once. Each cluster's name is drawn over its nodes. Labels lie flat.

`d3-force` ships at an exact version with `@types/d3-force`, and its commit says it lays out the map. `d3-hierarchy` does not ship. The app's own SVG draws the nodes with token classes such as `fill-foreground` and `fill-proof`, never a hex value: `test/design.test.ts` does not catch an SVG `fill="#…"`, so this rests on review. One function in the drawing component maps a node's state to its class. Zoom and pan move the SVG `viewBox` on pointer and wheel events, with no further package. Nothing animates, so reduced motion needs no case.

The drawing takes the pane's full width. The list and everything else stay in the 640px `wide` column. `Page` gets a `bleed` slot drawn above the column for it, and DESIGN.md gets that exception under Shell.

### In the conversation

The node card is one component, `components/memory/node-card.tsx`, drawn on Memory and in the conversation. `components/results/index.tsx` registers it for `map_node`. Its buttons call the same server actions in both places. Buttons are not callables, so the count does not change.

The card's result, in `lib/skills/results.ts`:

```ts
export const mapNodeResult = z.object({
  kind: z.literal("map_node"),
  key: z.string(),
  name: z.string(),
  spellings: z.array(z.string()),
  hidden: z.boolean(),
  facts: z.array(z.object({ id: z.string(), text: z.string() })),
  connections: z.array(z.object({ key: z.string(), name: z.string(), facts: z.number() })),
  proof: z.object({ requirements: z.number(), jobs: z.number() }),
})
```

`map_node` joins `skillResult` though no skill returns it, so the union's comment changes from "when a skill ran for it" to "when a skill or a button made it". ARCHITECTURE.md rule 6 becomes "Every result card has one typed shape and one component that renders it".

**Ask in chat** is the server action `askAboutNode(key)`. It goes through `startInChat` from #82 with a null chat, so a new chat is made, and answers `connectFirst` when no model is connected. It stores the user's message "What do you know about <name>?", then an agent message carrying the node card, then starts a reply. The reply's task first calls `task.step("map_node", name)`, and `skillSteps` gets `map_node: "Opening"`, so the step reads "Opening PostgreSQL". `brief()` in `lib/skills/brief.ts` gives the model `{ node: name, spellings, facts: facts.map((fact) => fact.text), connections: connections.map((one) => one.name), proves: proof }`, so the reply needs no round to look them up. A hidden node has no Ask in chat.

### Map edits

Four server actions in `app/actions.ts` write name rows: `renameNode`, `setSpellings`, `mergeNode` and `setHidden(key, hidden)`, which is also Show. Each has its zod schema in `app/forms.ts`, calls its function in `lib/knowledge/map.ts`, and revalidates. Each refuses a key not on the map, so a card stored in a chat before a merge cannot write to a node that is gone. Facts change only through the existing fact actions.

## Choices made

| Choice               | Taken                                                                       | Not taken, and why                                                                                                                                                        |
| -------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| How the map is built | With no model, in full                                                      | A fast-tier build found 3 points more of the labelled nodes (#85 §5), at a model call per rebuild and a budget gate                                                       |
| Updates              | None. Every build is full                                                   | A build is 115 ms on the user's facts. An update mode needs a watermark and its bugs, and the build-time log says when that changes                                       |
| Routing shape        | Fill: the map's facts first, then `retrieve`, at today's counts             | Replace: as many facts found, but 19 answers right of 26 against 23 (#85 §1). Bigger caps: 26% to 31% more input                                                          |
| When it is built     | When facts change, where ranking runs; read from what is stored             | On every read: 830 ms at five times the facts, in front of every turn. In each fact hook: misses `removeProfileFact`, and an import of many documents builds per document |
| Out of date          | A hash of what a build reads, in one snapshot                               | Timestamps against `built_at`: a transaction that commits during a build carries an older `now()`. A dirty flag can be forgotten                                          |
| The user's changes   | Input to the build                                                          | An overlay on built nodes needs keys that survive a build, matching rules and a screen for orphans                                                                        |
| Edges                | Worked out when read, from shared facts                                     | A stored edge table: routing sends no neighbours, so only the node card reads them                                                                                        |
| Gaps                 | The existing gap questions beside the map                                   | Amber gap nodes need requirement-to-node matching, a threshold, an outcome for "no" and a second way to answer. Moved to a [follow-up](followups/86.md)                   |
| Layout               | A force-directed graph (`d3-force`), picked by the user from two prototypes | A radial tree (`d3-hierarchy`): clusters are clean wedges, but labels are small and rotated, and it uses 40% of the pane's width                                          |
| Building the map     | A domain function                                                           | A skill would be a 23rd callable                                                                                                                                          |
| Scope                | Two parts in one issue, Part 2 after Part 1's token check                   | Two issues. The series keeps the map and its page together                                                                                                                |

## Not doing

- Gists or summaries written by a model, and the Rebuild summary button. #85 found no gain for their cost.
- `recall`, and routing inside the `retrieve` chat tool. Neither was measured.
- The `ats_check` change. It is #101's.
- Boost and learned-spelling controls on a node. They are s0vers/provenfit#100. The user's own spellings stay.
- The embedding model and reranker switch, and work and answers reused across chats. Both are #85's follow-ups.
- An incremental update, and a map built by a model.
- Editing clusters, moving a node to another cluster, export of the map, and a history of map edits.
- Amber gap nodes (s0vers/provenfit#102), and Memory on narrow screens (s0vers/provenfit#103).

## Risks and limits

- **A coarse map.** The no-model build found 63.5% of the labelled nodes on the user's data, and skills are its gap: labels name practices the term list does not hold. A message that names no node gets what it gets today. One that names a node gets that node's facts first, which #85 measured as better on its eval set, not on every message.
- **Spellings that are also words.** The common-word rule keeps "go ahead" from routing to Go. A spelling it still gets wrong is removed by the user, not hidden.
- **Build time.** Every build logs how long it took. The move to the worker is triggered at 2 seconds, since nothing waits on a build but the action that changed the facts.
- **Labels not yet checked.** #85's figures may be regraded after the user checks 30 labels. A regrade changes numbers in this doc, not the code, unless it turns the recommendation over.
- **Personal data.** The token check runs on the user's machine, on a copy of their data, and only its counts leave the machine, in the pull request. Screenshots come from `e2e/seed.sql`, whose facts are made up.

## Done when

Part 1:

- With no budget set, a fact added on Profile, by an import or by a gap answer is on the map, and returned first by `route` for a message naming its node, on the next call.
- Building the map adds no row to `model_calls`.
- Two builds from the same facts and names give the same rows.
- A fact that commits while a build runs is on the map after the next refresh.
- With an empty map, and for a text that names no node, `route(text, { limit })` returns the same facts as `retrieve(text, { limit })`.
- For a text that names a node, that node's facts come first, the facts more matched nodes name ahead of the rest.
- When reading the map throws, `route` returns `retrieve`'s facts.
- A renamed, merged, re-spelled or hidden node keeps the user's change after a fact is added, changed or removed.
- A hidden node is never matched by routing, and its facts are still stored, still on Profile and still found by today's search.
- A node whose only fact is removed is left out of the map, and comes back with the user's changes when a fact names it again.
- `test/prompt-size.test.ts` passes with its cap unchanged.
- The token check passes on the prototype's copy.
- ARCHITECTURE.md changes in the commits named under [Commits](#commits).

Part 2:

- e2e on the seeded data covers the map and list showing; a node opening with its facts, connections and proof count; a fact edited in a node card changing on Profile; a rename, a new spelling, a merge and a hide still there after a reload; Show bringing a hidden node back; a gap question answered Yes adding a fact; and Ask in chat opening a chat with the node card. Screenshots in light and dark.
- axe reports no violations on `/memory`, in light and in dark.
- `test/design.test.ts` passes with the drawing in place.
- The user checks the map on their own profile, in light and dark, and finds every node label readable and every cluster told apart. Those screenshots stay on their machine.
- DESIGN.md gets the Memory width exception under Shell, and the profile map under Signature components, with evergreen for proven nodes and amber left off the map.

## Implementation plan

### Files

Created:

- `lib/db/migrations/0018-profile-map.ts`, the four tables.
- `lib/jobs/technologies.ts`, the term list, from the prototype branch.
- `lib/knowledge/map.ts`: the map's types, `buildMap`, `refreshMap`, reading the map, the name changes and `nodeProof`.
- `lib/knowledge/route.ts`, `route`.
- `test/map.test.ts` and `test/route.test.ts`. `route.test.ts` mocks `embed` as `test/knowledge.test.ts` does. Both clear the map tables in `beforeEach`.
- `evals/profile-map/route-check.ts`, the token check.
- `components/memory/map-drawing.tsx`, `components/memory/map-list.tsx` and `components/memory/node-card.tsx`.

Changed:

- `lib/db/migrations/index.ts` and `test/migrate.test.ts`, for the table list.
- `lib/jobs/matches.ts` (`rankJobs` refreshes the map) and `instrumentation.ts`.
- The call sites in [Routing](#routing).
- `lib/skills/results.ts`, `lib/skills/brief.ts`, `components/results/index.tsx` and `components/conversation/steps.ts`, for `map_node`.
- `app/actions.ts`, `app/forms.ts` and `app/memory/page.tsx`.
- `components/shell/needs-you.tsx` (export `Ask`) and `components/shell/page.tsx` (the `bleed` slot).
- `package.json` and `pnpm-lock.yaml`, for `d3-force` and `@types/d3-force`.
- `e2e/seed.sql` and `e2e/screens.spec.ts`.
- ARCHITECTURE.md and DESIGN.md.

### Commits

Each commit passes `pnpm typecheck`, `pnpm lint` and `pnpm test`, and the app builds. Each part ends with the Docker image built.

Part 1:

1. Settle the plan for the profile map from #85's report
2. Store the profile map
   - The migration, and the Data rows in ARCHITECTURE.md. Checked by `test/migrate.test.ts`.
3. Build the profile map from the facts with no model
   - The term list, `buildMap`, `refreshMap`, the calls in `rankJobs` and `instrumentation.ts`. ARCHITECTURE.md gets "Node" in Domain and a Behaviour line on the map. Checked by `test/map.test.ts`: no model call, the same rows twice, a fact added with no budget, a node with no facts left out, an edited fact's new id linked, the common-word rule, a three-word spelling and a plural, a project keyed by `owner/repo`, a write committed during a build, and a failed build leaving the last map.
4. Keep the user's names for the map across builds
   - Rename, spellings, merge and hide. ARCHITECTURE.md's Learning loop step 2 says a wrong node is hidden or renamed on Memory. Checked by `test/map.test.ts`: each change surviving a build after a fact is added, changed and removed; a merge chain; a merge undone; a common spelling merged into another node; a taken name, a self-merge and an unknown key refused.
5. Pick facts through the map first
   - `route`. ARCHITECTURE.md's Layout line for `lib/knowledge/` adds the profile map and routing. Checked by `test/route.test.ts`: the empty map and an unnamed text equal to `retrieve`, a matched node's facts first and in order, hidden nodes never matched, the `collections` filter on map facts, and a failed map read.
6. Send facts through the map in replies and skills
   - The call sites. Checked by `pnpm test`.
7. Check that what ships sends the facts #85 measured
   - `evals/profile-map/route-check.ts`. Run on the copy; the counts go in the pull request.

Part 2, after the user picks the layout:

8. Draw the profile map on Memory
   - `d3-force`, the drawing, the list, the page, `Page`'s `bleed` slot, and DESIGN.md. Checked by `pnpm e2e` with axe on `/memory`, and the screenshots.
9. Open a node in place with its facts, connections and proof count
   - `nodeProof` and the node card. Checked by a `test/map.test.ts` case for the proof count against a stale review and a retired fact.
10. Rename, merge, re-spell and hide a node on Memory
    - The four actions and their schemas. Checked by `test/actions.test.ts`.
11. Show the gap questions beside the map
    - Checked by e2e.
12. Ask in chat about a node
    - `map_node`, `askAboutNode`, its `brief()` case and its step label, and rule 6 in ARCHITECTURE.md. Checked by a test that `askAboutNode` stores the user's message, the `map_node` card and starts a reply, and that `brief` gives its fields.
13. Seed the map's facts, a hidden node and a gap question, and cover Part 2's e2e list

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
| Two refreshes at once                | The same rows as one                                                     | `test/map.test.ts`, two `refreshMap()` calls in parallel |
| A fact committed during a build      | Mapped by the next refresh                                               | `test/map.test.ts`                                       |
| A GitHub import of many facts        | One build, after the import                                              | `test/map.test.ts`, facts inserted in bulk then one rank |
| No budget set                        | Map and routing work                                                     | `test/map.test.ts`                                       |
| A repository named like a term       | Two nodes, `project:owner/react` and `tool:react`                        | `test/map.test.ts`                                       |
| A stale review                       | Its proofs still count                                                   | `test/map.test.ts`                                       |

## How the round-2 majors were settled

The round-2 review is `docs/designs/reviews/86/round2/consolidated_review_report.md`.

| Finding                                          | Settled                                                                                                                                                                                                                            |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1 `route` must be what #85 measured             | #85 measured the fill shape and recommends it, so `route` is the prototype's `filled`, at #85's counts and order. The token check proves the ids match                                                                             |
| M1 The out-of-date check races with commits      | A hash of what a build reads, compared before the lock and again in one REPEATABLE READ snapshot after it. `map_names.updated_at` is gone. Tested with a write during a build                                                      |
| M2 A build failure takes routing down            | Builds run where ranking runs, not in front of routing. A failed build is logged and the last map stays. A failed map read in `route` falls back to `retrieve`                                                                     |
| M3 Keys and clusters for nodes off the term list | `kind:name` keys, `project:owner/repo` for projects, never a document id. Fixed clusters Projects, Roles and About                                                                                                                 |
| M4 Rename, merge and uniqueness                  | As the review proposed: the name is for display and the term-list name stays a spelling; uniqueness against `map_nodes` and other rows; a merge into a rowless node copies its spellings; an undone merge loses A's rename or hide |
| M5 Proof collapses on a stale review             | Proof reads the latest review whatever its stale flag, through current facts only. `nodeProof` is one query with a test                                                                                                            |
| M6 The paid summary                              | Gone. #85 keeps no model layer, and gists are copied facts                                                                                                                                                                         |
| M7 The `ats_check` change                        | Dropped; #101 owns it                                                                                                                                                                                                              |
| M8 The `map_node` result and step                | The zod shape, the `brief()` object and `task.step("map_node", name)` are written above                                                                                                                                            |
| M9 A check for every commit; the token gate      | Each commit names its check. The token check passes or sends #86 back to the user                                                                                                                                                  |
| M10 The file list                                | Completed, with the migrate test, the lock file, `needs-you.tsx` and `page.tsx`                                                                                                                                                    |
| M11 The layout package and its prototype step    | The chosen package, written as such. The prototype and the stop before the drawing are in [Drawing](#drawing). The list is "the same nodes, grouped by cluster"                                                                    |
| M12 Commit subjects and ARCHITECTURE placement   | Subjects on their own lines; each ARCHITECTURE.md change assigned to its commit. The summary's commits are gone with it                                                                                                            |
| M13 Map-edit actions                             | Four actions, `setHidden` covering Show. `askAboutNode` lives in [In the conversation](#in-the-conversation) and goes through `startInChat`, since #83 removed `askInChat`. Every action refuses a key not on the map              |
| M14 Claims that overreach                        | "Never worse than today" is now what #85 measured, on its eval set. The size claim names 115 ms. The unsourced layout claims and "the decision" sentence are gone                                                                  |

Of the nits: `map_edges` is dropped and connections are a self-join; `map_node_facts.fact_id` cascades; the `kind` check is in the SQL; matching uses `mentions` per spelling with no word-pair table; the lock key is named; tests clear the map tables and mock `embed`; call sites name functions, not lines; the gap questions sit in the 640px column.

## Follow-ups

Split out during the review, each its own issue: s0vers/provenfit#102, gap nodes on the map, and s0vers/provenfit#103, Memory on narrow screens. Both are drafted in [followups/86.md](followups/86.md).
