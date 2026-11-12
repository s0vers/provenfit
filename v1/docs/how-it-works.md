# How Provenfit works

This is the technical side of Provenfit: how a search runs, how your facts are stored, and how it checks what it writes. You do not need any of it to use Provenfit. The [README](../README.md) covers setup, [configuration.md](configuration.md) lists every setting, and [architecture.md](architecture.md) is the short map of processes and folders.

## Overview

```
                 ┌──────────────── Postgres 17 + pgvector ────────────────┐
resume, notes, chat ─► facts (vector + full-text, status, source) + history │ jobs (vector, requirements, keywords)
                 │ runs │ applications │ tasks + events │ stored reviews and verdicts │ llm_calls
                 └─────────────────────────────────────────────────────────┘

search:  sources ─► filter ─► embed (cached) ─► hide seen ─► hybrid rank ─► link check ─► fast rerank
         ─► review 12 (stored reviews free a slot) ─► every eligible posting, listed
write:   you click Write ─► evidence per requirement + ATS keywords ─► draft ─► claim check ─► revise once ─► PDF ─► ATS score
```

Every long operation runs as a background task. A search, a pasted job, a write, a review, an upload, Improve, Undo, a recheck and a score each start a task and return at once. The task keeps running if you leave the page.

## Tasks

`lib/tasks/` runs each task as a promise owned by the server process, not by the request. A task has a kind, a subject, stages and a deadline:

- **One at a time per subject.** The subject is what the task works on: `search`, `knowledge`, `posting:<jobId>`, `application:<id>`, `review:<jobId>`, `paste:<hash>`. Starting a second task on a busy subject answers `409` with the running task's id, and the page follows that one instead. So a double click on **Write** writes once.
- **Progress is stored.** Each stage change, retry, warning and model call is an event in `task_events`. The page follows `GET /api/tasks/:id/events`, so a reload picks up where it was. The sidebar lists every running task, with a link to its page.
- **Cancel** stops a task between steps and aborts its model calls.
- **Deadlines.** A search may run 15 minutes, a paste, write, upload or Improve 6, and a review, score, check or undo 3. A task past its deadline is cancelled with a message naming the stage it reached.
- **Restarts.** A running task writes a heartbeat every 15 seconds. One whose heartbeat is 45 seconds old has lost its process, and the app or the worker marks it failed with "Provenfit restarted during this run".
- **Warnings.** When a side step fails, such as the claim check or the ATS score, the task finishes with less and the page shows a chip naming what is missing, with a Retry.

Writes and reviews share 4 model slots per process (`lib/match/slots.ts`), so a search, a pasted job and a click on **Write** at the same time do not hit the provider's rate limits or drain the database pool.

## Models

Every model call goes through one table, `routes` in `lib/ai.ts`, which names the tier, effort and timeout of each step. `providers` in the same file says what each tier means on each provider, and what that provider adds: prompt caching, effort, web search, and reading PDFs. The default model for each tier is in [configuration.md](configuration.md#providers).

| Step                                         | Tier and effort | Timeout |
| -------------------------------------------- | --------------- | ------- |
| Resume to profile                            | fast, low       | 30 s    |
| Document to facts                            | mid, low        | 45 s    |
| Knowledge-base conflict check                | fast, low       | 30 s    |
| Search plan (titles to search for)           | fast, low       | 30 s    |
| Reading a posting: requirements and keywords | fast, low       | 45 s    |
| Pasted text or page to a posting             | fast, low       | 30 s    |
| Rerank                                       | fast, low       | 30 s    |
| Fit review                                   | smart, low      | 60 s    |
| Keyword support in your facts                | mid, low        | 30 s    |
| Writing                                      | mid, low        | 90 s    |
| Revising flagged claims                      | mid, low        | 60 s    |
| Claim check                                  | mid, low        | 90 s    |
| Improve                                      | mid, low        | 60 s    |
| Resume edits you ask for                     | mid, low        | 90 s    |
| Web search                                   | fast, high      | 90 s    |
| Chat                                         | smart, low      | 30 s    |

Reviews stay on the smart tier because, on Claude, Sonnet and Haiku scored postings too generously and let weak matches cross the threshold. Writing runs on mid because, on Claude, Sonnet at low effort took 48 seconds at p90 against Haiku's 139, with the same rate of flagged claims.

**Timeouts and retries.** Each timeout is the p99 of successful calls in the trace, times 1.5. A call that times out, or gets a 429 or a 5xx, is tried once more; a 429 or 5xx first waits as long as the provider asks, up to 10 seconds. The task shows the retry. The SDK's own retries are off. For chat the timeout counts silence: each streamed part restarts it.

There is no second provider at run time. If the configured provider fails, the step fails and says so, rather than quietly answering with a different model. On Anthropic, Opus and Sonnet calls use the server-side refusal fallback, which stays within Claude. The parts of a prompt that repeat, such as your facts, carry cache marks, so the second write in a row reads most of its input from the provider's cache. OpenAI requests are sent with storage off.

Embeddings run on your machine with `nomic-embed-text-v1.5` (768 dimensions, 8-bit weights), so no provider needs an embeddings endpoint. The model downloads once, about 130 MB, into `.cache/models`.

## Storage

Everything lives in Postgres with pgvector:

- `chunks` holds your facts: one row per role, project, skill group, search rule, past application, or note. Each has a status, a source, a 768-dimension vector (HNSW index), and a weighted full-text vector (GIN index).
- `chunk_events` records every change to a fact, with its text before and after. `sources` remembers each file read, by a hash of its bytes, together with what was extracted from it. `chat_conversations` and `chat_messages` hold each conversation exactly as the model saw it.
- `jobs` holds every posting fetched, with its vector, its requirements, its ATS keywords and its last link check. It is also the embedding cache, keyed by a hash of the posting text and the embedding model, and the memory of what you have seen.
- `ats_boards` and `ats_postings` hold the company boards and their open jobs, refreshed every 6 hours.
- `judgements`, `claim_verdicts` and `ats_support` store fit reviews, passing claim verdicts, and keyword support. Each row is keyed by a hash of your facts, so any change to them sends the work back to the model.
- `runs`, `applications`, `tasks`, `task_events` and `llm_calls` hold search runs, written documents, tasks with their events, and a trace of every model call with tokens, cost and latency. `daily_search` holds the one search repeated each day.

## A living knowledge base

Uploading a new resume does not rebuild everything. Every input becomes a set of changes to facts, and one function applies them. It skips a fact whose text has not changed. A changed fact is written together with a history entry. Only a fact whose embedded text changed is embedded again.

| Input                                                            | What changes                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A newer resume                                                   | Merged into the profile. Roles, projects, and skill groups are matched by what they are. The newer wording wins, and bullets only the older resume had are kept. A bullet the new resume merely rewords is not kept twice. Nothing a resume leaves out is removed, because a resume tailored to one job omits things that are still true. |
| The same file again                                              | Nothing. Each file is read once and remembered by its bytes.                                                                                                                                                                                                                                                                              |
| Notes or an exported knowledge base                              | Split by the model into single facts, each marked confirmed, inferred, stale, or conflict. A fact that is nearly identical to a known one is skipped.                                                                                                                                                                                     |
| The preferences form                                             | Only the preferences and about-me facts.                                                                                                                                                                                                                                                                                                  |
| The chat                                                         | The model searches first, then adds, updates, or retires single facts with tools. Each edit appears in the reply as a change card with the text before and after and an Undo.                                                                                                                                                             |
| The review queue and the facts list                              | **It's right** confirms a fact and **Retire** retires it. **Correct it** opens the chat on that fact.                                                                                                                                                                                                                                     |
| Marking an application applied, interviewing, offer, or rejected | Adds an application-history fact, so later reviews know where you already applied.                                                                                                                                                                                                                                                        |

Uploads run as tasks with stages: read, extract, merge or add facts, embed, and check for conflicts. A file read before skips extraction.

Undo works on a fact's latest change. An addition is retired, and an update or a retirement puts the earlier version back. Undoing an older change is refused, because it would silently discard the newer one. Edits to the summary, a role, a project, or a skill group also update the structured profile the tailored resume prints.

Guidance facts are rules the reviewer and writer see on every posting. A confidentiality guidance fact, for example, keeps client work described only by the technologies used and what was built.

After any update, a model compares each new or changed fact with its nearest older facts. When the new fact contradicts an older one, for example a different start date for the same role, the older fact is marked as a conflict with a note naming both versions. Nothing is deleted. A retired fact leaves search but stays in the history.

Status decides what the model may say. The reviewer and the writer treat inferred, stale, and conflicting facts as unverified, never assert them, and never count them alone as meeting a requirement. The claim check accepts only confirmed career facts as support. Search rules and preferences are shown to the reviewer on every posting.

## Job sources

A search asks every source you tick at once. A source that fails is shown as a warning on the run, and the others carry on.

| Source             | What it reads                                                                                                                                                                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Company job boards | About 12,000 Greenhouse, Lever and Ashby boards, listed in `data/ats-boards/`. A refresh reads every board's open jobs every 6 hours. A search takes the title matches you can take, newest first, and fetches up to 150 descriptions.         |
| Remotive           | Its public list of remote jobs, read once per search and filtered to the searched titles.                                                                                                                                                      |
| Himalayas          | Up to 5 pages per title, filtered to your country.                                                                                                                                                                                             |
| Jobicy             | Up to 5 pages per tag, filtered to APAC when you live there.                                                                                                                                                                                   |
| Remote OK          | One tag per word of each title, keeping only postings whose title matches it.                                                                                                                                                                  |
| Arbeitnow          | Up to 3 pages. It skews toward Germany.                                                                                                                                                                                                        |
| BDJobs             | A regional board for Bangladesh, read through the unofficial search API its own site uses. Off until you tick it, because its site's robots.txt turns crawlers away.                                                                           |
| Adzuna             | Adzuna's official search API, in your own country only, with your own free key. Up to 2 pages of 50 per title from the last 30 days, within 30 km of the place the search names. Off until you tick it. See [Adzuna](configuration.md#adzuna). |
| Web search         | The provider's web search tool, when it has one. See [Web search](#web-search).                                                                                                                                                                |

The titles come from a search plan, made once from your profile and kept until it changes: your desired roles, your current title, the same work under other names, one step up, and an adjacent move. Text you type in the search bar replaces the plan for that search.

`scripts/harvest-boards.mjs` grows the board list from the Common Crawl index, and `scripts/import-ats-boards.mjs` refreshes it from a public list. Both write the CSV files, so a change to the list shows as a diff.

## How a search ranks

1. **Filter.** Reposts, postings that are not jobs (talent pools, "general application", "don't see a role?"), postings that fail remote or location, and postings that cannot hire where you live are dropped and counted. See [Only jobs open to you](#only-jobs-open-to-you). Up to 1,000 of the rest go on: postings known to hire where you live first, then those sharing the most words with the searched titles.
2. **Embed.** Each new posting is embedded locally. A posting seen before comes from the embedding cache.
3. **Hide what you have seen.** See [Job memory](#job-memory).
4. **Hybrid rank.** Every remaining posting is scored against your facts by vector similarity and by BM25, and the two rankings are fused. Spellings are unified first, so "Frontend Dev", "front-end developer" and "Front End Engineer" match.
5. **Check links.** The top of the list is checked for closed postings before any model reads it. See [Only postings still open](#only-postings-still-open).
6. **Rerank.** Fast-model calls read the top of the list the way a recruiter would and reorder it. The window is 35% of the pool, at least 60 and at most 120 postings, split into calls of 60. They also drop a "Remote" posting whose text says it hires only elsewhere.
7. **Review.** The smart tier reviews the top 12 against your facts. A posting reviewed before against the same facts is served from `judgements` and takes no slot, so a later search spends its 12 reviews further down the list.

The run lists every eligible posting, not only the reviewed ones. Reviewed postings show their score and reasons; the rest keep their ranked order and show a **Review** button that reviews that one posting. The sizes are in `lib/funnel.ts`. A search never writes applications. You ask for each one with **Write application** on a match.

## How a review works

1. **Read the posting.** One fast-model call per posting returns its 4 to 8 hiring requirements and its ATS keywords, and both are cached on the posting. A keyword the posting never names is dropped.
2. **Evidence per requirement.** Each requirement runs its own hybrid search over your facts, so a narrow requirement such as "WCAG 2.1" finds its fact instead of being drowned out by the posting's overall theme. Hits are pooled by fused score.
3. **Review.** The reviewer sees only the pooled evidence and the requirements, must cite fact ids, and gives a score with a verdict per requirement. Your past applications at the same company lower the score.

The facts are chunked by structure, not by fixed windows. Each chunk carries a header ("Jordan's work experience: Senior Frontend Engineer at Ledgerly, Mar 2022 to Present") that is embedded with it, so a bare bullet keeps its role and dates. Hybrid search is one SQL query: pgvector ranks one candidate pool by cosine distance, Postgres full-text search ranks another by `ts_rank_cd` over title (weight A), header (B), and body (C), and reciprocal rank fusion (k = 60) merges the two.

## Only jobs open to you

Your home country and city come from your resume location and preferences. Boards that can filter by where they hire are asked to (Himalayas by country, Jobicy by APAC). Every posting is then checked before any model reads it. One that names your country or city, says worldwide, or names a region that includes your country is kept. One on-site elsewhere or limited to other countries, regions, or time zones is left out and counted. A posting that only says "Remote" goes to the reranker, which reads its text and leaves it out if it restricts where it hires. **Only jobs open to me** in search settings turns the check off. `node --import ./scripts/ts-register.mjs scripts/eligibility-report.mjs` shows how the rules classify every stored posting.

## Only postings still open

Boards keep listing some jobs after they close, and web search reads an index that lags behind the boards, so the links at the top of the ranked list are checked before any model reads them, with 10 spares to replace the ones that turn out closed. A 404 or 410, a redirect to a shorter path on the same site (Himalayas sends a closed job to `/jobs`), or a page that says the job is no longer available counts as closed, and the posting is left out and counted. A site that blocks the check or times out counts as unknown, and the posting stays. Requests go out two at a time per site, HEAD first, because Himalayas refuses a scripted GET but answers HEAD honestly. A regional board's postings, such as BDJobs', are checked through the board's API instead of its pages. An Adzuna posting's link is Adzuna's redirect, which is asked once without being followed: a redirect onward to the employer counts as open, and a 404, a 410 or a redirect back to Adzuna's own listings counts as closed. The result is kept on the job, and it is checked again when you open a posting from a past run or an application. So a job that closed after Provenfit found it shows as closed there, and the Overview stops featuring it.

## Web search

When your provider has a search tool (Anthropic, OpenAI, and Google do), the model also searches the web for postings, centered on your country and city. It searches, opens promising listing pages, and returns individual postings, including boards the APIs do not cover. It returns the employer's own posting, following an aggregator's listing to the employer's link. Aggregators that make you sign up or pay to apply, such as DailyRemote and FlexJobs, are dropped in code (`GATED_HOSTS` in `lib/jobs/web-search.ts`). A posting is kept only if its link appears in a page the model searched or opened, so it cannot invent one, and a posting a board also returned is kept once, in the board's fuller copy. On Anthropic it runs on Haiku. Over four test runs it found 1 to 5 postings per search, at about $0.06 a search, most of it the flat fee per web search request. Turn the source off in search settings to skip it. With a provider that has no search tool, the source is switched off and says why.

## Job memory

A posting counts as seen once a search reviewed it, you wrote an application for it, or you opened it. Later searches hide it when its company and title match a seen posting, or when its vector is at least 0.95 similar to one at a different company, which catches reposts under reworded titles. A posting you marked applied, ignored, or not a fit stays hidden even with **Show jobs I have seen** on. **Forget them**, next to that switch, clears the memory.

## Daily search

Turn on **Repeat daily** in search settings, and Provenfit runs that search once a day for as long as it is running. Each search you run with it on becomes the one repeated. A daily run always hides jobs you have seen, so it brings only new postings. The **Find jobs** page shows the last daily run, marked **New** until you open it, and when the next one is due.

Under Docker the worker runs it, so restarting or updating the app does not cut it off. With `npm run dev` alone, the app runs it. Either way only one process does, held by a Postgres advisory lock, and another takes over within a minute when that process stops. [configuration.md](configuration.md#the-background-worker) has the details.

The scheduler checks a minute after it starts and then every five minutes. After a finished run, the next one is due the next day at the same clock time, rounded down to five minutes, so the run neither creeps earlier nor drifts later. A failed run retries after an hour, and a failure that repeats sends one notification, not one an hour. So a computer that was off at the usual time runs the search within five minutes of starting, and a run never happens twice in a day. Each run writes one line to the log (`docker compose logs worker`). Times are shown in `TZ`.

Two optional notifiers tell you about a daily run. `NOTIFY_URL` makes Provenfit post to an ntfy topic when the daily search finds matches or fails. On Windows, `scripts/windows-notifications.ps1` installs a hidden scheduled task that checks Provenfit at sign-in and every hour, and shows a Windows notification when the daily search found new matches or failed. [configuration.md](configuration.md#notifications) has the setup for both.

## Writing an application

**Write application** on a match starts a `write` task:

1. **Evidence.** The facts each requirement found, plus, for each ATS keyword, the fact that shows it, found once per term and cached in `ats_support`.
2. **Draft.** The writer gets the evidence, the requirements, the posting, and the keywords your facts show, and works those keywords into the letter and resume from the first draft.
3. **Mechanical checks.** These are deterministic and always run. Citation tags leave the prose, every cited fact exists, no skill is invented, no role is dropped or invented, and roles the writer never saw keep their original bullets. Your facts are stored in the third person, so a summary or bullet that says he, his, she, her, or your name is flagged too.
4. **Claim check.** See below. If a claim is unsupported, one revision pass rewrites only the flagged passages, with the specific claims and reasons, and the draft with fewer unsupported claims is kept.
5. **Layout and score.** The resume is fitted to one page and the printed PDF is scored. See [ATS match](#ats-match).

## The claim check

A model splits every letter paragraph, the summary, and each rewritten bullet into claims, judges each against your whole resume, and names the fact that supports it. A claim with no real supporting fact is unsupported. Only the unsupported claims are written out with a reason, which keeps the check's output small.

A passage that passed is stored in `claim_verdicts`, keyed by its text and a hash of your facts. The same bullet in the next application, or an unchanged passage in a recheck, is not sent again. A flagged passage is always asked about again, since the flag may be wrong. Anything still unsupported shows on the application page with the reason. **Recheck** runs it again after you edit.

The claim check is only as good as the model behind it. In earlier testing with a weaker model, it caught the worst invented claim ("routinely author and drive technical design initiatives") but missed a softer one ("address systemic technical debt"). Read each letter before you send it.

## After the draft

Each application has a status (draft, applied, interviewing, offer, closed), set from the Applications page or the application itself. The cover letter is editable in place. The PDF prints your version, and the claim check marks itself stale until you rerun it. **Copy** puts the whole letter, greeting through your signature, on the clipboard as paragraphs for email or Docs and as plain text for forms.

Two edits to one application never overwrite each other. Model work on an application (Improve, an edit you ask for, Undo, a recheck, a new score) runs one task at a time. A letter edit or a status change saves straight away and touches only what it owns, so a letter you save while Improve is running survives it.

## A job you found somewhere else

**Tailor for a job you found**, on the Applications page, takes a link, the posting's text, or a saved PDF, Markdown, or text file. It runs as a `paste` task: read the posting, review it, and write, through the same requirement reading, fit review, writer, claim check, and ATS score as a search match.

A link is read through a ladder of fallbacks, cheapest first (`lib/jobs/link-ladder.ts`):

1. **The board's public API**, for Ashby, Lever, Greenhouse (including a career page that embeds a Greenhouse board), SmartRecruiters, Workday, Workable and the regional boards. A short link that redirects to one of these boards gets that board's API too.
2. **The page's JSON-LD**, when it states the whole posting.
3. **The page's text**, read at most 2 MB, in the charset the page declares.
4. **A rendered page**, when the page loaded but showed no posting and the optional Lightpanda browser is set up. See [configuration.md](configuration.md#rendering-javascript-pages).

When the API or JSON-LD states the title, company, location and a full description, no model call is needed to read it. When every rung fails, the error names each rung and why it failed. LinkedIn and some boards hide postings from scripts, and Provenfit then says to paste the text instead. A link that points at this computer or the local network is refused, since the server fetches it.

## Changing the tailored resume

**Ask AI to change it**, on the Tailored resume tab, takes an instruction such as "lead with what this posting asks for most". The edit sees your whole knowledge base, goes through the same grounding as the first draft, and is claim-checked again. The card keeps the conversation: each instruction with the AI's reply, including what it left out because your facts do not support it. Undo steps back through the last ten versions, each restored with its own claim check. An instruction you type but do not send survives a reload.

An instruction changes one resume. A rule you want on every future document, such as "never show my portfolio site as a project", belongs in the knowledge chat as a guidance fact.

## ATS match

There is no standard ATS score, because real systems differ. Provenfit counts what a keyword-matching ATS would, the way tools like Jobscan do, and shows every part of the count.

- **It reads the PDF you download.** The one-page fit can drop bullets and skills the draft had, so the score comes from the text extracted from the printed PDF with `unpdf`, not from the draft.
- **Keywords come from what the posting asks of you.** The same call that reads the requirements lists them, once per posting. A term is a must-have only when a must requirement names it. A tool from the company's stack is a nice-to-have, and the company's own industry, product, and customers are never keywords. Each keyword carries the posting's words it came from, shown on the card.
- **The score.** Keyword coverage is worth 85 points, must-haves counting twice. Five parse checks are worth 15: readable text, your email and phone, the posting's title, standard section headings, and one page.
- **Your ceiling.** Missing keywords are split into ones your career facts show, which an honest edit could add, and gaps. A fact that names a skill to deny it ("has never used Python") is a gap. The ceiling is the score with every shown keyword on the page. Whether your facts show a keyword is asked once per term and stored in `ats_support` until your facts change.
- **Improve.** Offered only when the score is at least 10 points below the ceiling, since the writer already drafts with the keywords. It is one pass of small edits: the model returns exact text to replace, each edit is kept or dropped on its own, and an edit that removes a keyword, matches no text, touches contact details or role titles, or adds an unsupported claim is dropped with its reason. Only the resume is claim-checked again. The result is one version with one undo.

## Verify it

With Docker and the dev server running (see [CONTRIBUTING.md](../CONTRIBUTING.md)):

```bash
npm run verify
```

`verify` snapshots every table, runs the fictional fixture resume through the whole product against live job boards, and restores every table afterwards. It makes real model calls. It checks:

- extraction into Postgres, and that uploading the same resume again changes and embeds nothing;
- that a chat message adds a fact, records it in the history, and returns a change card, and that undo restores the earlier version and refuses an out-of-date undo;
- that a performance question retrieves the right role;
- the location filter, the link checks, the rerank, and the requirement-level review with cited evidence;
- that a trace row exists for each model step;
- that a second identical search hides the postings the first one reviewed and reuses cached embeddings;
- that the search wrote no application, and the grounding rules on the one it then writes;
- that marking the application applied adds a history fact, and that both PDFs render.

## Retrieval eval

`node scripts/eval-retrieval.mjs` scores retrieval on the fictional fixture resume with 30 questions: 20 that reuse the resume's own words, and 10 paraphrases that share almost none, so keyword overlap cannot carry them. Results from its last run, with local `nomic-embed-text-v1.5`:

| Retriever            | Keyword set hit@1 / MRR | Paraphrase set hit@1 / MRR | MRR, all 30 | Recall@3, keyword / paraphrase |
| -------------------- | ----------------------- | -------------------------- | ----------- | ------------------------------ |
| Vectors only         | 0.60 / 0.747            | 0.50 / 0.662               | 0.719       | 0.83 / 0.75                    |
| Keywords only        | 0.95 / 0.963            | 0.40 / 0.533               | 0.820       | 0.88 / 0.65                    |
| **Hybrid (default)** | **0.85 / 0.912**        | **0.60 / 0.733**           | **0.852**   | **0.91 / 0.75**                |

What the numbers decided:

- **Local embeddings cost some ranking, little recall.** With Gemini's `gemini-embedding-001`, hybrid MRR was 0.950 and recall@3 was 0.98 and 0.80. Locally the right fact still lands in the top three about as often, but less often first. The fit reviewer reads several facts per requirement, so recall is what it feels. In exchange there is no daily quota and nothing leaves your machine.
- **nomic-embed-text-v1.5 won a bakeoff of local models** on the same 30 questions. EmbeddingGemma 300M tied it on hybrid (0.88 against 0.89) at twice the size, and bge-base, Snowflake Arctic M, and mxbai-large scored 0.84 to 0.87. 8-bit weights scored the same as full precision, so they stay.
- **Texts are embedded one at a time.** The 8-bit model scales its activations over the whole padded batch, so a batched vector depended on what else was in the batch: the same fact alone and inside a batch of 15 differed down to cosine 0.979. One text per call gives the same vector every time, and is faster, because no work goes to padding.
- **Hybrid stays the default.** Keywords carry exact terms, and job requirements are mostly exact terms (tools, standards, acronyms). Vectors carry the paraphrases.
- **Model-written chunk context was removed.** This is Anthropic's contextual-retrieval technique. It lowered MRR here, because the generated sentences made chunks read more alike, and it needs the whole resume to describe each chunk, which does not fit a knowledge base that changes one fact at a time.

One question moves hit@1 by 0.05 to 0.10, so treat differences that small as noise.

## Security model

Provenfit has no accounts. Anyone who can reach it can read your data and spend your provider credit. So:

- Docker publishes the app and the database on `127.0.0.1` only, and `npm run dev` listens there too.
- Requests that name a host other than localhost are refused, which stops DNS rebinding, and so are state-changing requests from another site.
- Links you paste and links from job boards are fetched only when they resolve to a public address, checked when the connection opens, and on every redirect.
- Lightpanda, when used, is not published, and pages it renders cannot reach private addresses.

If you want it on a network, put it behind your own login, such as a reverse proxy with authentication, and add its host name to `PROVENFIT_ALLOWED_HOSTS` ([configuration.md](configuration.md#running-behind-a-reverse-proxy)). [SECURITY.md](../SECURITY.md) says how to report a vulnerability.

## Limits worth knowing

- **Speed.** A search spends most of its time in model calls. The page shows each stage as it lands, and the run trace shows where the time and money went.
- **Cost.** Each review costs about $0.05 on Anthropic, so the 12 a search reviews come to about $0.60. Stored reviews make a repeat search cheaper.
- **The chat runs on the smart tier with tools.** Its system prompt stays the same for the whole conversation, and earlier turns are never trimmed or edited, because some providers' reasoning is bound to everything that came before it. Start a new conversation for a fresh one; earlier ones stay in the list. A conversation never changes your facts except through its change cards.
- **Job boards.** Every source is free and needs no key. Remotive, Himalayas, Jobicy and Remote OK list only remote jobs, and Arbeitnow skews toward Germany. Each posting links back to its board, as the boards ask.
- **Single user.** There are no accounts. See [Security model](#security-model).
