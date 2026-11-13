# Prototype: a profile map that decides what retrieval sends

GitHub issue: s0vers/provenfit#85. Part of a series #82 to #88, built one after another in that order.

## Why

The user wants the model to get a few precise facts instead of a pile. A map of what Provenfit knows about them
(skills, tools, projects, roles, certifications, personal details) could sit in front of retrieval and pick those
facts for each turn and each step. The same map is what the Memory page shows in
[#86](86-memory-shows-the-profile-map-kept-up-to-date.md).

This prototype answers one question with numbers before #86 builds anything. After the cheap fixes that need no
map, how many tokens does routing through the map still save, and does it get the needed facts to the model more
often than today's retrieval? It also settles how #86 builds the map. #86 builds it with no model, as a full
rebuild, so the prototype measures that build against one made by the fast tier.

Facts, tiers, gateways, learnings and the approval rule are as defined in [ARCHITECTURE.md](../../ARCHITECTURE.md).

## Where tokens go today

Read from the code. Step 2 measures each row.

| Where                                 | What it sends                                                                                                         |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Chat, every round                     | 6 facts (about 150 tokens), the instructions and the tool list                                                        |
| Chat history, every round             | The last 20 messages, up to about 6k tokens. Older messages are cut to 1,200 characters and tool output to `[used X]` |
| Chat, each `retrieve` the model calls | One more round, with 8 facts, `retrieve`'s default limit                                                              |
| `review_job`                          | 4 facts for each of up to 8 requirements, 32 in all. The same fact often appears under several requirements           |
| Resume, cover letter, CV              | 40, 40 or 80 facts, retrieved on the posting's first 2,000 characters                                                 |
| `check_claims`                        | The facts each line cites, listed again under every line                                                              |
| Every skill except chat               | Instructions with no cache mark                                                                                       |

A turn can take up to 6 rounds. The user's gateway never reads a cached prompt back, so every round pays for all
of it again ("Spending once" in ARCHITECTURE.md). The six chat facts are a small share. The map is judged on rounds,
skill sends and whether the needed facts arrive, not on those six facts alone.

## The map

### What it holds

- **Nodes.** Skill, tool, project, role, certification and personal detail (work eligibility, languages, years of
  experience). Contact details are not nodes and stay placeholders. A location equal to the contact address is left
  out, since it is hidden as `[ADDRESS]`.
- **A node's facts.** Every fact that names the node or one of its spellings, matched with `mentions`
  (`lib/jobs/terms.ts`), which compares whole words in any case.
- **Spellings.** One list beside `mentions` maps each name to its other spellings ("PostgreSQL" to "Postgres" and
  "pg"). Spellings come only from this list, never from a model. The one exception is a project's full repository name, made by rule (see the no-model build).
- **Names.** A node's name must appear in one of its facts, checked with `stated` (`lib/ai/grounding.ts`).
- **Edges.** A project uses a tool, a role was at a company, a certification covers a skill.
- **Gists.** A gist is one of the node's facts, copied as written. It is the fact that names the node and the most
  of its neighbours, the shortest on a tie. Nothing is generated, so a gist cannot say what no fact says.
- **Clusters and summaries.** A cluster is a category from the list ("Frontend", "Data", "Infrastructure"). Code
  writes its summary line from counts ("Frontend: React, Next.js, 3 projects"). The top summary of the user is a
  template filled from the same counts.

The map is held in memory for the prototype. #86 decides its tables from the report.

### Two builds

Both builds produce the same shape from the same facts, so routing and gists run the same way on each. They differ
only in which nodes and edges they find.

**No model.** This is the build #86 ships. It is a pure function of the facts, their documents and the stored
postings, so the same input always gives the same map.

- Skills and tools come from a technology list kept beside `mentions`. It has about 400 entries, each with its
  category, its spellings and a flag for names that are also common English words. Languages are seeded from
  GitHub Linguist's language list (MIT licence). Frameworks, databases, clouds, tools, certifications and job-title
  words are written by hand. The file states the source and the licence.
- A capitalised term that is not on the list (such as "GSAP") becomes a tool node when two or more facts name it
  and at least three stored postings name it too, by `mentions`. Postings are the check that employers ask for it.
- A project is a `github` document. Each one is a repository. Its facts are that document's chunks, joined by document, since `import_github` facts name only the short repository name. Its name is the short repository name, and the full `owner/repo` is a spelling made by rule, the one exception to spellings coming only from the list. A generic repository name (such as `site` or `app`) is handled like a common word.
- A role is a phrase ending in a job-title word from the list, followed by "at" and a capitalised name, in a
  `resume` fact. A certification is a list entry marked as one.
- A personal detail is a `profile` fact that states work eligibility, a spoken language or a number of years.
- Edges join nodes named in the same fact and are typed by their kinds. A project and a tool make "uses".

**Fast tier.** A named call, `map-nodes`, on the fast tier with a 60-second timeout. Its output schema has nodes
(name, kind, the labels of the facts it came from) and edges (from, to, kind). Facts go in batches of 20, labelled
F1 to F20. A node whose name is not `stated` in one of its cited facts is dropped. Spellings, gists and summaries
come from the same code as the no-model build.

**The optional model layer.** A named call, `map-summary`, on the middle tier with a 90-second timeout, rewrites the
top summary and the cluster lines from the counts and gists. Every sentence goes through `ungrounded` against the
facts of the nodes it names, and a sentence that fails is dropped. This layer is what #86's "this is expensive,
confirm" warning covers, so the prototype records its cost and time.

**Rebuild, not update.** #86 rebuilds the whole map when facts change. Wiring that to fact changes is #86's job.
The prototype measures how long a rebuild takes and whether two rebuilds agree.

## How the map is used

Nothing here is trained, since Provenfit calls models it cannot train. Every technique runs on this machine and
makes no model call when it is used, so routing works with no budget set.

| #   | Technique                     | What it does                                                                                                                                                                                                                                                                                                                                                                                            | Tried in                          |
| --- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| 1   | Routing                       | Match the message or requirement against node names and spellings with `mentions`. Measured in two shapes. **Fill**: the matched nodes' facts first, then today's `retrieve` results, cut at a fact cap (measured at each cap in step 3's sweep). **Replace**: only the matched nodes' facts, up to a character cap. In `review_job` and the writers, add the facts of direct neighbours within the cap | Chat, `review_job`, writers       |
| 2   | Fallback                      | When nothing matches, run today's `retrieve` with its limit                                                                                                                                                                                                                                                                                                                                             | Chat, `review_job`                |
| 3   | Gists past the cap            | A matched node whose facts do not fit under the cap sends its gist instead                                                                                                                                                                                                                                                                                                                              | Chat                              |
| 4   | Summary for broad questions   | A message that matches a cluster name but no node gets that cluster's line and the top summary                                                                                                                                                                                                                                                                                                          | Chat                              |
| 5   | Skipping facts                | A message that matches no node and is on a fixed list of control messages ("stop", "thanks", a budget question) gets no facts and a line saying to call `retrieve` if the user is asked about                                                                                                                                                                                                           | Chat, on the existing labels only |
| 6   | Follow-ups keep their subject | Nodes matched in the user's previous two messages stay matched, after the new ones                                                                                                                                                                                                                                                                                                                      | Chat, on the existing labels only |
| 7   | Outline and `recall`          | The node names by kind go with the facts, and a `recall` tool that opens one node replaces `retrieve`                                                                                                                                                                                                                                                                                                   | Chat, one optional variant        |

Rules that apply to all of them:

- **Common words.** A name flagged as a common word (Go, Rust, Swift, Spring, Express, React) matches only when
  written with the capital the list gives and not as a sentence's first word, or through a spelling that is not a
  word ("golang"). "Go ahead" and "react to this" route nowhere. "Upgrade" never matches "pg", because `mentions`
  compares whole words. The labelled turns include such messages, and the report gives the share routed wrongly.
- **Gists and summaries are not facts.** They go under a heading that tells the model they are not evidence. Only
  facts prove a requirement or a written line.
- **The character cap** is fit on one half of the labels and reported on the other.
- **The outline variant fits the prompt cap.** `recall` takes `retrieve`'s place in `chatTools`, so the count stays
  at the 22 callables `test/prompt-size.test.ts` allows. The outline goes with the facts, not in the instructions,
  so the instructions stay the same on every turn as `lib/threads/reply.ts` requires. Its characters are counted on
  every turn and capped at 1,500. Past the cap only cluster names go.

Choosing an embedding model and a reranker, retrieval that improves with use, and using the map in `pick_jobs` and
`ats_check` are follow-ups, drafted in [followups/85.md](followups/85.md).

## Work and answers from other chats

[#82](82-hold-several-conversations-each-named-from-what-it.md) placed these in #85. They are measured last, and
only if the spend cap leaves room.

- **Work reused across chats.** Only `fetch_page` is reused, for one day, keyed by its input. Retrieval is not
  reused. It makes no provider call, so reuse would save only local time, and every map rebuild would make it
  stale. Reusing a page saves the fetch, not tokens, since the model still reads the page. Before building anything,
  the prototype counts how often the same `fetch_page` input recurs across threads in the copied `messages`, and
  sums the time those steps took from the task traces. If repeats are under 10% of `fetch_page` calls, the report
  says so and nothing is built. A frozen copy cannot go stale, so staleness is not measured. The one-day limit is
  the only guard.
- **An earlier answer to the same question.** Each scripted user message is embedded with the local model and held
  in memory, at no model cost. When a new question's similarity to one from an earlier conversation passes a value
  fit on the labelled repeats, the earlier answer and its date go with the facts under a heading saying it is not
  evidence. The model is still called. A real build would offer an earlier answer only if no fact changed since it
  was written. The copy is frozen, so the prototype cannot test that rule.

## How the prototype runs

It follows pstack's Prototype playbook, which settles a design question by building a throwaway version and
observing it. The code lives on the branch `prototype/85-profile-map`, which is kept and never merged. Only the
report lands on master, at `docs/designs/85-report.md`.

### Where it runs

- **A copy of the database.** At the start, the live database `provenfit` is copied into `provenfit_prototype` on
  the same server, by piping `pg_dump` into `psql` inside the `db` container, while the app keeps running.
  `retrieve` is SQL over `chunks` and `documents`, so today's code runs unchanged against the copy. Every run uses
  the same frozen copy.
- **A guard.** The branch adds a `prototype` mode to `vitest.config.ts`. It points `DATABASE_URL` at
  `provenfit_prototype`, the way test mode derives `provenfit_test`, and its setup refuses any other database name.
- **Seams with no side effects.** Nothing calls a skill's `run`, which would save reviews, documents and questions.
  Chat runs through `converse` with `chatCall(facts, transcript)` and stub callables, as `evals/chat.eval.ts` does.
  `retrieve` and `recall` are real and read the copy, and every other callable returns a fixed answer.
  `review_job` runs through `reviewPosting`, with a `lookup` that supplies each configuration's facts. The resume
  runs through `writeDocument`, which calls `checkClaims`.
- **Spend.** Every model call is still recorded in `model_calls`, but in the copy. The prototype's spend is summed
  there and never counts against today's budget. The copy holds the user's settings, so calls go to the user's own
  provider, today a gateway.
- **Which rows count.** Facts are `chunks` with `retired_at is null`, counted per collection. Jobs are all rows in
  `jobs`. The queries, their counts and the date are written to `.prototype/snapshot.json` when the copy is made.
  When this plan was written the counts were 111 facts (87 from GitHub, 24 from the resume) and 881 jobs.
- **Personal data stays on this machine.** Labels, the scripted conversations, results and anything else holding
  the user's data sit in `.prototype/`, which the branch git-ignores. Committed files hold code and numbers only.
  The copy is dropped once the report lands.

### Labels and grading

Labels are written before any map code exists on the branch. A fresh coding-agent session writes them, given only
the copied facts, the scripted conversations, the chosen postings and those postings' requirement texts. The user then checks
a sample without seeing any map output: 10 chat turns, 10 requirements and 10 nodes. If the user corrects more than
2 of any one kind, that kind is relabelled and a new sample is checked.

Each label kind has a zod schema on the branch (`evals/profile-map/labels.ts`). Fact ids stay valid because the
copy is frozen.

| Label       | Holds                                                                                                                       |
| ----------- | --------------------------------------------------------------------------------------------------------------------------- |
| Turn        | Conversation, turn number, whether it needs facts, the ids of the facts a good answer uses                                  |
| Requirement | Posting id, the requirement as read once, the expected status (proven, open or missing), the ids of the facts that prove it |
| Node        | A node a person would draw from the facts, with its name, kind and fact ids                                                 |
| Repeat      | A turn that asks again what a turn in an earlier conversation asked                                                         |

**Fixed requirements.** `reviewPosting` reads a posting's requirements with a model on every run, so labels keyed to
requirement text would drift. The fixed list is taken from each chosen posting's stored review, its
`requirements[]`, so no model is called to make it and it exists before the labels are written. The branch splits
`reviewPosting` into `readRequirements(posting)` and `judgeRequirements(posting, requirements, lookup, context)`,
and every configuration judges that same stored list.

How each result is graded:

| Result                                                 | Graded by                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Facts sent, characters sent, needed facts that arrived | Code, against the turn and requirement labels. A needed fact arrived if it was sent up front or returned by `retrieve` or `recall` in that turn                                                                                                                                                                                                                                                                                                 |
| Turns routed wrongly                                   | Code. Routing matched a node in a turn labelled as needing no facts, or matched only nodes whose facts the label does not use                                                                                                                                                                                                                                                                                                                   |
| Wrong answers in chat                                  | A named call, `grade-answer`, on the smart tier with a 60-second timeout. It gets the turn, the answer, every fact sent and the labelled facts, and returns `right`, `unsupported` (a claim about the user no sent fact supports) or `contradicts` (a claim a labelled fact contradicts). The user checks 10 of its verdicts without knowing the configuration. More than 2 disagreements mean the rubric is fixed and the grading is run again |
| Requirements proven, wrong proofs                      | Code. A wrong proof is a requirement marked proven whose label says open or missing, or whose cited facts include none of its labelled proofs                                                                                                                                                                                                                                                                                                   |
| Written lines                                          | Code. Lines kept and lines the claim check removed                                                                                                                                                                                                                                                                                                                                                                                              |
| Map nodes                                              | Code. The share of labelled nodes each build found, and the share of its nodes no label has                                                                                                                                                                                                                                                                                                                                                     |

### The eval set

- **Scripted conversations.** 12 conversations with about 50 user turns in all. Each turn is answered once from a
  fixed transcript of the turns before it, written in the script, so every configuration sees the same history.
  They cover a question about one skill, a broad question ("what am I strongest at?"), a follow-up ("and the second
  one?"), a request for evidence ("can I prove Kubernetes?"), something the user never did, messages that need no
  facts ("stop", "thanks", a budget question), common words that name a technology ("go ahead", "react to this"),
  and five questions asked again in a later conversation.
- **Postings.** 8 of the user's stored jobs that already have a review, so the stored review helps write the
  requirement labels. At up to 8 requirements each, that is at most 64 requirements.
- **Writers.** The resume for 4 of those postings. Cover letters and CVs choose facts the same way, so the resume
  stands for them.
- **The split.** Conversations and postings are split in half by id order. Every limit, cap and threshold is fit on
  the first half, and every number in the report comes from the second.
- **Runs.** Measures graded in code are deterministic and run once. A configuration that calls a model runs 3 times,
  and the report gives the median and the range. A difference smaller than the range, or of one fact per turn or
  requirement, is a tie.
- **Per-round records.** `converse` adds every round's usage into one `model_calls` row, so rounds cannot be told
  apart. The branch adds an optional `onRound` callback to `converse`, called from its `finish-step` branch with
  that round's usage. The harness keeps each round's usage with the tool calls made in it and writes them to
  `.prototype/results/`. Nothing new goes to `model_calls`.

### Steps

1. **Set up.** Copy the database, record the counts, add the guard, write the labels and have the user check the
   sample. Nothing in this step calls a model.
2. **Baseline.** Today's code runs chat, `review_job` and the resume on the eval set. After the first of its three
   runs, the user sees that run's cost multiplied by the planned runs and sets the spend cap before anything else
   runs.
3. **Cheap fixes, no map.** Each is measured on its own against the baseline.
   - Each fact sent once in `review_job`, labelled once, with every requirement listing the labels it was offered.
   - Each fact sent once in `check_claims`, the same way.
   - Tuned fixed limits for chat's 6 facts, `retrieve`'s 8, `review_job`'s 4 per requirement and the writers' 40, 40
     and 80. Code computes needed facts against count for each value on the fit half, with no model call. Only the
     chosen values then run with the model.
   - One smaller history setting, chosen before the run, for `remembered` and `rememberedChars` in
     `lib/threads/reply.ts` as they stand after #82. Paging long chats is #82's follow-up, not this.
   - The cache mark on skill instructions, added in `generate()` behind `!queued` as in `converse`. Through the
     user's gateway the mark is never sent, so it saves nothing there by design, and that zero is not counted as a
     reason for the map. Code lists which skill instructions are longer than the provider's minimum cacheable
     prompt, taken from the provider's documentation when the run starts. The mark is measured only if the user
     also has a direct provider key, and only on those instructions.

   A cheap fix meets the bar when it cuts median input tokens on its part of the eval set by 10% or more, while
   needed facts and graded answers are no worse than a tie.

4. **Gate.** With the cheap fixes that met the bar in place, the prototype computes two numbers. S is the share of
   input characters that are facts, counting facts sent up front, returned by `retrieve`, offered in `review_job`
   and to the resume, and listed by `check_claims`. C is the share of needed facts that arrived. The map goes on to
   paid runs if S is 15% or more, or C is under 90%. Otherwise the paid map runs stop, and the report says routing does not
   pay for itself on this profile. The map's no-model work in step 5 runs either way, since #86 builds the map for
   the Memory page in both cases.
5. **The map.**
   - Build it both ways, with and without the model layer. Record node recall and precision against the node
     labels, build time, and the cost of the fast-tier build and of the model layer.
   - Rebuild the no-model map twice and check the output is identical. Then apply five changes to the facts in
     memory, not in the database, and rebuild. One fact is edited to rename a tool (a new id with `replaces`), one
     that is a node's only fact is retired, one added fact names a new tool, one names an existing tool, and one
     edit drops a tool. Record the rebuild time and which nodes changed. Only nodes those facts touch should change.
     Repeat the rebuild on the facts copied five times over, to show what #86 faces as the profile grows.
   - Route every labelled turn and requirement in code, on both builds, adding the techniques one at a time in the
     table's order. Each technique is credited only with what it adds.
   - If the gate passed, run up to three shortlisted configurations with the model on chat, `review_job` and the
     resume.
6. **Other chats.** Cross-chat reuse and earlier answers, as described above, if the spend cap leaves room.
7. **Report.** Written to `docs/designs/85-report.md` on master.

## What the report decides for #86

#86 is built the way this report recommends. The report answers each item below with the numbers behind it.

1. **Routing, go or no-go, and its shape.** Whether routing replaces the six facts in `reply()` and the `retrieve` in
   `review_job` and the writers, or #86 builds the map for the Memory page only. If it ships, which shape: fill at
   a named fact cap, or replace at a named character cap. #86's `route` is built as that shape, so what #86 builds
   is what was measured.
2. **Which techniques ship.** Each one with its main risk and the number that would show it going wrong.
3. **Routing settings.** The cap for the chosen shape, in its unit (facts for fill, characters for replace), where
   neighbours are added, the fallback limit and the common-word list.
4. **The no-model build.** The node and edge kinds; the technology list's source, size, licence and file; the rules
   for projects, roles, certifications and personal details; and the key the user's map edits attach to (the
   lowercased name, if rebuilds keep it stable). It also says that the four title spellings in
   `lib/jobs/titles.ts` move into the same list, so the app has one spelling list.
5. **The gap to the fast-tier build.** Node recall and needed facts for each build. If the fast-tier build is 10
   points or more ahead on either, the report puts that to the user as a question, since #86 builds with no model.
6. **The optional model layer.** Its cost and time per rebuild, how many sentences `ungrounded` dropped, and whether
   broad questions were graded better with it. If it earns a place, its measured cost is what #86's warning shows.
7. **Rebuild time** on the snapshot and on five times its facts. From that, whether a rebuild runs inline where
   ranking runs (`rankAllSearches()` today, `rankJobs()` after #83) or only in the worker.
8. **The chat baseline** that #86's Done when compares against. That is input tokens per turn for the configuration
   that ships, with the command that reproduces it on the branch.
9. **The tool list.** Whether `recall` replaces `retrieve` or neither changes, so the 22-callable cap holds.
10. **Earlier answers and cross-chat reuse.** Built in #86, given their own issue, or dropped. If the cap ran out
    before step 6, the report says they were not measured.
11. **Cheap fixes.** The ones that met the bar, written as the text of one small issue for the user to file. They do
    not wait for #86.

## Done when

- `docs/designs/85-report.md` is on master and answers every item in "What the report decides for #86" with numbers
  from the held-out half, each with its run count and range.
- The report states the gate's two numbers and its outcome.
- No tracked file on the branch or on master holds the user's data, and the live database holds nothing the
  prototype wrote.
- The branch `prototype/85-profile-map` is kept and not merged.

## Implementation plan

All code goes on the branch `prototype/85-profile-map`. Only the report goes to master.

### Files

| File                                        | Change                                                                                                                                        |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `.gitignore`                                | `/.prototype/`, for labels, scripts, results and snapshot counts                                                                              |
| `vitest.config.ts`                          | A `prototype` mode that points `DATABASE_URL` at `provenfit_prototype`, includes `evals/profile-map/**/*.run.ts` and runs files one at a time |
| `evals/profile-map/guard.ts`                | The mode's setup. It refuses any database but `provenfit_prototype`                                                                           |
| `evals/profile-map/copy-database.ts`        | Copies `provenfit` into `provenfit_prototype` and writes `.prototype/snapshot.json`                                                           |
| `evals/profile-map/labels.ts`               | The zod schemas for the four label kinds, and a check that every fact id exists in the copy                                                   |
| `lib/ai/generate.ts`                        | `onRound` on `converse`. The cache mark in `generate()` behind `!queued`                                                                      |
| `lib/skills/review-job.ts`                  | `readRequirements` and `judgeRequirements` split out of `reviewPosting`. Each fact sent once                                                  |
| `lib/skills/check-claims.ts`                | Each fact sent once                                                                                                                           |
| `lib/threads/reply.ts`                      | `messageLine` exported for the harness. The fact limit and history settings taken as parameters                                               |
| `lib/jobs/terms.ts`                         | The spelling and technology list beside `mentions`                                                                                            |
| `evals/profile-map/map.ts`                  | Both builds, gists, summaries, routing and the techniques                                                                                     |
| `evals/profile-map/harness.ts`              | Chat, review and resume runs through the seams, with per-round records                                                                        |
| `evals/profile-map/grade.ts`                | The `grade-answer` call                                                                                                                       |
| `evals/profile-map/offline.run.ts`          | Every configuration graded in code, with no model call                                                                                        |
| `evals/profile-map/online.run.ts`           | The baseline, cheap fixes and shortlisted map runs with the model                                                                             |
| `evals/profile-map/no-personal-data.run.ts` | Fails if any tracked file contains the first 40 characters of any fact in the copy                                                            |
| `test/profile-map.test.ts`                  | Unit tests for routing and the builds, on made-up facts                                                                                       |
| `docs/designs/85-report.md`                 | The report, on master                                                                                                                         |

### Commit order

Each commit ends in a check, and the next starts only when it passes.

1. Ignore `.prototype/`, add the `prototype` mode and its guard. The check is that the guard throws for a
   URL naming `provenfit`.
2. The copy script. The check is that the snapshot counts equal the same queries run on `provenfit` at that
   moment.
3. Label schemas and the label check, before any map code. The labels are then written into `.prototype/` and the
   user checks the sample. The check is that the label check passes.
4. Split `reviewPosting`, add `onRound` and the harness, then run the baseline. The check is that `pnpm test`
   passes with the split, and the per-round input tokens of a run add up to the `model_calls` rows the copy recorded for it.
5. One commit per cheap fix, each with its numbers in the commit message. Its runs against the baseline are the
   check.
6. The gate's numbers, in `.prototype/results/gate.json`. The check is that `offline.run.ts` reproduces them.
7. The technology list, then the no-model build, then the fast-tier build and model layer, then routing and the
   techniques. `test/profile-map.test.ts` is the check.
8. The shortlisted model runs, if the gate passed.
9. Other chats, if the spend cap allows.
10. The report, on master. The check is that `no-personal-data.run.ts` passes on the branch and on master.

### Checks for Done when

| Done when                                     | Check                                                                                                                                           |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| The report answers every item                 | A checklist of the eleven items at the top of the report, each linking to its section                                                           |
| The gate's numbers                            | `gate.json`, reproduced by `offline.run.ts`                                                                                                     |
| No user data tracked, live database untouched | `no-personal-data.run.ts`. The guard's test from commit 1. The live `model_calls` has no row named `grade-answer`, `map-nodes` or `map-summary` |
| The branch is kept                            | `git branch --list prototype/85-profile-map`                                                                                                    |

### Unit tests

In `test/profile-map.test.ts`, on made-up facts:

- "Postgres" and "pg" route to the PostgreSQL node, and "upgrade" does not.
- "Go ahead" and "react to this" route nowhere, and "I wrote it in Go" routes to Go.
- Building the same facts twice gives identical maps.
- A node whose only fact is retired is gone after a rebuild.
- The fast-tier build, with a stubbed call, drops a node whose name its facts do not state.
- Every gist is one of its node's facts, word for word.

### Edge cases

- A fact that names no node is reachable only through the fallback. The report counts such facts.
- An empty profile gives an empty map, and chat says "none stored yet" as today.
- A posting with no requirements is skipped, as `reviewPosting` skips it today.
- A common-word name inside a company name ("Rust Belt Labs") passes the capital rule and routes wrongly. Such
  cases are counted with the routing errors.
- A location equal to the contact address gets no node.
- A provider failure or a gateway notice discards that run, and it is repeated. Results are written per
  configuration, so a rerun skips the ones already finished.
- A message longer than 2,000 characters is routed on all of it, while `retrieve` reads only the first 2,000.

## Not doing

- Choosing an embedding model and a reranker, retrieval that improves with use, and using the map in `pick_jobs` and
  `ats_check`. These are follow-ups in [followups/85.md](followups/85.md).
- Tables, hooks on fact changes and the Memory page. These are #86.
- Telling the model that nothing relevant was found. That needs a real relevance score, which comes with the
  reranker follow-up. Today's `retrieve` score, the sum of 1 / (60 + rank), depends only on rank.
- Retrieving in several rounds within a turn. That is #87.
- Significance tests. With 111 facts, a fact or two either way is a tie.
- Filing issues. The report drafts the cheap-fix issue, and the user files it.

## Risks

- **Labels written by an agent shape every number.** The user's blind sample and the relabelling rule limit this.
- **The sample is small.** The held-out half has about 25 turns and 32 requirements. Ties are reported as ties.
- **Model runs vary.** Each paid configuration runs 3 times, and every median comes with its range.
- **Spend.** The user sets the cap after seeing the baseline's cost. Step 6 is the first thing cut.
- **The no-model build misses names.** Node recall and needed facts measure it, against the fast-tier build.
- **Personal data reaching a commit.** `no-personal-data.run.ts` runs before the report is committed.

## Before building

This plan went through two Elephant-Goldfish review rounds, the last one by agreement. Round 2's blockers are fixed in this text. Its majors are not: before the first commit, work through the majors in `docs/designs/reviews/85/round2/consolidated_review_report.md` and settle each in this doc or in the code.

## Follow-ups

Split out during the Elephant-Goldfish review, each its own issue:

- s0vers/provenfit#99: Pick an embedding model and a reranker on the user's labels
- s0vers/provenfit#100: Retrieval that improves with use, under the approval rule
- s0vers/provenfit#101: Use the map in pick_jobs and ats_check
