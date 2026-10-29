# How Provenfit works

This is the technical side of Provenfit: how a search runs, how your facts are stored, and how it checks what it writes. You do not need any of it to use Provenfit. The [README](../README.md) covers setup, and [configuration.md](configuration.md) lists every setting.

## Architecture

```
                 ┌──────────── Postgres 17 + pgvector (Docker) ────────────┐
resume, notes, chat ─► facts (vector + full-text, status, source) + fact history │ jobs (vector, memory, cache)
                 │ runs │ applications │ chat │ llm_calls
                 └──────────────────────────────────────────────────────────┘

search: boards + model web search ─► filter ─► embed (cached) ─► drop seen jobs ─► hybrid rank ─► LLM rerank
        ─► per posting: extract requirements ─► one hybrid search per requirement ─► cited review
        ─► the whole list, reviewed postings first
write, when you ask on a match: grounded writer ─► validator ─► PDF
```

**Models.** Every model call goes through one table, `routes` in `lib/ai.ts`, which names the tier and effort each step runs on. `providers` in the same file says what each tier means on each provider, and what that provider adds: prompt caching, effort, web search, and reading PDFs. The default model for each tier on each provider is in [configuration.md](configuration.md#providers).

| Step                           | Tier and effort |
| ------------------------------ | --------------- |
| Resume to profile              | fast, low       |
| Document to facts              | mid, low        |
| Knowledge-base conflict check  | fast, low       |
| Requirement extraction, rerank | fast, low       |
| Pasted posting to fields       | fast, low       |
| ATS keywords from a posting    | fast, low       |
| Fit review                     | smart, low      |
| Writing, revision, claim check | mid, low        |
| Resume edits you ask for       | mid, low        |
| Web search                     | fast, high      |
| Chat                           | smart, low      |

Reviews stay on the smart tier because, on Claude, Sonnet and Haiku scored postings too generously and let weak matches cross the threshold. There is no second provider at run time. If the configured provider fails, the step fails and says so, rather than quietly answering with a different model. On Anthropic, Opus and Sonnet calls use the server-side refusal fallback, which stays within Claude, and system prompts carry cache marks. OpenAI requests are sent with storage off. Embeddings run on your machine with `nomic-embed-text-v1.5` (768 dimensions, 8-bit weights), so no provider needs an embeddings endpoint. The model downloads once, about 130 MB, into `.cache/models`.

**Storage.** Everything lives in Postgres with pgvector:

- `chunks` holds your facts: one row per role, project, skill group, search rule, past application, or note. Each has a status, a source, a 768-dimension vector (HNSW index), and a weighted full-text vector (GIN index).
- `chunk_events` records every change to a fact, with its text before and after. `sources` remembers each file read, by a hash of its bytes, together with what was extracted from it. `chat_messages` holds the conversation exactly as the model saw it.
- `jobs` holds every posting fetched, with its vector. The same table is the embedding cache (keyed by a hash of the posting text and the embedding model), the requirement cache, and job memory.
- `runs`, `applications`, and `llm_calls` hold search runs, written documents, and a trace of every model call with tokens and latency. `daily_search` holds the one search repeated each day.

## A living knowledge base

Uploading a new resume does not rebuild everything. Every input becomes a set of changes to facts, and one function applies them. It skips a fact whose text has not changed. A changed fact is written together with a history entry. Only a fact whose embedded text changed is embedded again.

| Input                                                            | What changes                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A newer resume                                                   | Merged into the profile. Roles, projects, and skill groups are matched by what they are. The newer wording wins, and bullets only the older resume had are kept. A bullet the new resume merely rewords is not kept twice. Nothing a resume leaves out is removed, because a resume tailored to one job omits things that are still true. |
| The same file again                                              | Nothing. Each file is read once and remembered by its bytes.                                                                                                                                                                                                                                                                              |
| Notes or an exported knowledge base                              | Split by the model into single facts, each marked confirmed, inferred, stale, or conflict. A fact that is nearly identical to a known one is skipped.                                                                                                                                                                                     |
| The preferences form                                             | Only the preferences and about-me facts.                                                                                                                                                                                                                                                                                                  |
| The chat                                                         | The model searches first, then adds, updates, or retires single facts with tools. Each edit appears in the reply as a change card with the text before and after and an Undo.                                                                                                                                                             |
| The review queue and the facts list                              | One click confirms or retires a fact. **Correct it** puts the fact into the chat input.                                                                                                                                                                                                                                                   |
| Marking an application applied, interviewing, offer, or rejected | Adds an application-history fact, so later reviews know where you already applied.                                                                                                                                                                                                                                                        |

Undo works on a fact's latest change. An addition is retired, and an update or a retirement puts the earlier version back. Undoing an older change is refused, because it would silently discard the newer one. Edits to the summary, a role, a project, or a skill group also update the structured profile the tailored resume prints.

Guidance facts are rules the reviewer and writer see on every posting. A confidentiality guidance fact, for example, keeps client work described only by the technologies used and what was built.

After any update, a model compares each new or changed fact with its nearest older facts. When the new fact contradicts an older one, for example a different start date for the same role, the older fact is marked as a conflict with a note naming both versions. Nothing is deleted. A retired fact leaves search but stays in the history.

Status decides what the model may say. The reviewer and the writer treat inferred, stale, and conflicting facts as unverified, never assert them, and never count them alone as meeting a requirement. The claim check accepts only confirmed career facts as support. Search rules and preferences are shown to the reviewer on every posting.

## How retrieval works

1. **Chunking.** The resume is split by structure, not by fixed windows. Each chunk carries a header ("Jordan's work experience: Senior Frontend Engineer at Ledgerly, Mar 2022 to Present") that is embedded with it, so a bare bullet keeps its role and dates.
2. **Hybrid search in one SQL query.** pgvector ranks a candidate pool by cosine distance, Postgres full-text search ranks another by `ts_rank_cd` over title (weight A), header (B), and body (C), and reciprocal rank fusion (k = 60) merges the two.
3. **Requirement-level multi-query retrieval.** A posting is first broken into its 4 to 8 hiring requirements, extracted once and cached. Each requirement runs its own hybrid search, so a narrow requirement such as "WCAG 2.1" finds its chunk instead of being drowned out by the posting's overall theme. Hits are pooled by fused score.
4. **Rerank and review.** Every eligible posting is ranked. Before the expensive per-posting review, fast-model calls read the top of the list the way a recruiter would and reorder it, and the smart tier reviews the top 12. A posting reviewed before against the same facts is served from the store and takes no review slot. The window sizes are in `lib/funnel.ts`. Nothing below the review is hidden. A search never writes applications; you ask for each one with **Write** on a match.
5. **Grounded review and writing.** The reviewer sees only the pooled evidence and the requirement list, and must cite chunk ids. A validator then removes citation tags from prose, drops skills that are not in your profile, and keeps your original bullets for any role the writer never saw.

## Only jobs open to you

Your home country and city come from your resume location and preferences. Boards that can filter by where they hire are asked to (Himalayas by country, Jobicy by APAC). Every posting is then checked before any model reads it. One that names your country or city, says worldwide, or names a region that includes your country is kept. One on-site elsewhere or limited to other countries, regions, or time zones is left out and counted. A posting that only says "Remote" goes to the reranker, which reads its text and leaves it out if it restricts where it hires. Kept postings that certainly hire where you live fill the shortlist first. **Only jobs open to me** in search settings turns the check off. `node scripts/eligibility-report.mjs` shows how the rules classify every stored posting.

## Only postings still open

Boards keep listing some jobs after they close, and web search reads an index that lags behind the boards, so every shortlisted posting's link is checked before any model reads it. A 404 or 410, a redirect to a shorter path on the same site (Himalayas sends a closed job to `/jobs`), or a page that says the job is no longer available counts as closed, and the posting is left out and counted. A site that blocks the check or times out counts as unknown, and the posting stays. Requests go out two at a time per site, HEAD first, because Himalayas refuses a scripted GET but answers HEAD honestly. The result is kept on the job, and it is checked again when you open a posting from a past run or an application. So a job that closed after Provenfit found it shows as closed there, and the Overview stops featuring it.

## Web search

Besides the five boards, the model searches the web for postings, centered on your country and city, when your provider has a search tool (Anthropic, OpenAI, and Google do). It searches, opens promising listing pages, and returns individual postings, including boards the APIs do not cover. It returns the employer's own posting, following an aggregator's listing to the employer's link. Aggregators that make you sign up or pay to apply, such as DailyRemote and FlexJobs, are dropped in code (`GATED_HOSTS` in `lib/jobs/web-search.ts`). A posting is kept only if its link appears in a page the model searched or opened, so it cannot invent one, and a posting the boards also returned is kept once, in the board's fuller copy. On Anthropic it runs on Haiku. Over four test runs it found 1 to 5 postings per search, at about $0.06 a search, most of it the flat fee per web search request. Opus found 3 or 4 a search at about $0.25. Turn the source off in search settings to skip it. With a provider that has no search tool, the source is switched off and says why.

**Embeddings are local.** Each new posting is embedded on this machine, so there is no daily quota. Loading the model takes a few seconds on the first search after the server starts.

## Job memory

Every job a search shows you is marked as seen. Later searches leave it out when its company and title match a seen job, or when its vector is at least 0.95 similar to one (a nearest-neighbor query on the HNSW index), which catches reposts under reworded titles. **Show jobs I have seen** includes them again. **Forget seen** clears the memory.

## Daily search

Turn on **Repeat daily** in search settings, and Provenfit runs that search once a day for as long as it is running. Under Docker that means whenever Docker is running, since the container restarts on its own. Each search you run with it on becomes the one repeated. A daily run always hides jobs you have seen, so it brings only new postings. The **Find jobs** page shows the last daily run, marked **New** until you open it, and when the next one is due.

The server checks once a minute after it starts and then every five minutes. After a finished run, the next one is due the next day at the same clock time, rounded down to five minutes, so the run neither creeps earlier nor drifts later. A failed run retries after an hour, and a failure that repeats sends one notification, not one an hour. So a computer that was off at the usual time runs the search within five minutes of starting, and a run never happens twice in a day. Each run writes one line to the server log (`docker compose logs app`). Times are shown in `TZ`.

Two optional notifiers tell you about a daily run. `NOTIFY_URL` makes Provenfit post to an ntfy topic when the daily search finds matches or fails. On Windows, `scripts/windows-notifications.ps1` installs a hidden scheduled task that checks Provenfit at sign-in and every hour, and shows a Windows notification when the daily search found new matches or failed. [configuration.md](configuration.md#notifications) has the setup for both.

## Retrieval eval

`node scripts/eval-retrieval.mjs` scores retrieval on the fictional fixture resume with 30 questions: 20 that reuse the resume's own words, and 10 paraphrases that share almost none, so keyword overlap cannot carry them. Results from the last run (`.audit/eval-retrieval.json`), with local `nomic-embed-text-v1.5`:

| Retriever            | Keyword set hit@1 / MRR | Paraphrase set hit@1 / MRR | MRR, all 30 | Recall@3, keyword / paraphrase |
| -------------------- | ----------------------- | -------------------------- | ----------- | ------------------------------ |
| Vectors only         | 0.60 / 0.747            | 0.50 / 0.662               | 0.719       | 0.83 / 0.75                    |
| Keywords only        | 0.95 / 0.963            | 0.40 / 0.533               | 0.820       | 0.88 / 0.65                    |
| **Hybrid (default)** | **0.85 / 0.912**        | **0.60 / 0.733**           | **0.852**   | **0.91 / 0.75**                |

What the numbers decided:

- **Local embeddings cost some ranking, little recall.** With Gemini's `gemini-embedding-001`, hybrid MRR was 0.950 and recall@3 was 0.98 and 0.80. Locally the right fact still lands in the top three about as often, but less often first. The fit reviewer reads several facts per requirement, so recall is what it feels. In exchange there is no daily quota and nothing leaves your machine.
- **nomic-embed-text-v1.5 won a bakeoff of local models** on the same 30 questions, scored with this script's fusion. EmbeddingGemma 300M tied it on hybrid (0.88 against 0.89) at twice the size, and bge-base, Snowflake Arctic M, and mxbai-large scored 0.84 to 0.87. 8-bit weights scored the same as full precision, so they stay.
- **Texts are embedded one at a time.** The 8-bit model scales its activations over the whole padded batch, so a batched vector depended on what else was in the batch. The same fact alone and inside a batch of 15 differed down to cosine 0.979. A fact re-embedded alone after an undo then ranked differently from its original. One text per call gives the same vector every time, and is faster, because no work goes to padding. Vectors stored before this change are re-embedded on next use.
- **Hybrid stays the default.** Keywords carry exact terms, and job requirements are mostly exact terms (tools, standards, acronyms). Vectors carry the paraphrases.
- **Model-written chunk context was removed** earlier. This is Anthropic's contextual-retrieval technique. It lowered MRR here, because the generated sentences made chunks read more alike. It also needs the whole resume to describe each chunk, which does not fit a knowledge base that changes one fact at a time.

One question moves hit@1 by 0.05 to 0.10, so treat differences that small as noise. Rerun the eval on your own resume after uploading it to tune for you.

## What "grounded" does and does not mean

Two layers stand between the writer and your PDF.

1. **Mechanical checks.** These are deterministic and always run. Every cited chunk exists, no skill is invented, no role is dropped or invented, and roles the writer never saw keep their original bullets. Your facts are stored in the third person, so the resume summary or a bullet that says he, his, she, her, or your name is flagged too, and a first draft is rewritten in implied first person, the way resumes are written.
2. **Claim check.** This is model-based. After the first draft, a model splits every letter paragraph, the summary, and each rewritten bullet into individual claims. It judges each claim against your whole resume and must name the chunk that supports it. A claim with no real supporting chunk counts as unsupported. If anything is unsupported, a revision pass rewrites only the flagged passages, with the specific claims and reasons, and the result is checked again. Anything still unsupported shows on the application page with the reason. **Recheck** reruns it after you edit.

The claim check is only as good as the model behind it. In earlier testing with a weaker fallback model, it caught the worst invented claim ("routinely author and drive technical design initiatives") but missed a softer one ("address systemic technical debt"). Read each letter before you send it.

## After the draft

Each application has a status (draft, applied, interviewing, offer, closed), set from the Applications page or the application itself. The cover letter is editable in place. The PDF prints your version, and the claim check marks itself stale until you rerun it. **Copy** puts the whole letter, greeting through your signature, on the clipboard as paragraphs for email or Docs and as plain text for forms.

Two edits to one application never overwrite each other. Each save carries a revision, and each change is applied to the latest saved copy and touches only what it owns. An AI resume edit owns the resume, its versions, the claim check, and the score. A letter edit owns the letter, and the status select owns the status. So a letter you save while an Improve is running survives it. Two resume edits at once is the one conflict, refused with a message to reload.

## A job you found somewhere else

The **Tailor for a job you found** card on the Applications page takes a link, the posting's text, or a saved PDF, Markdown, or text file. One fast-tier call reads it into a posting, and from there it goes through the same requirement extraction, fit review, grounded writer, claim check, and ATS score as a search match.

Links to Ashby, Lever, and Greenhouse postings are read through those boards' public posting APIs, because Ashby builds its pages with JavaScript and a script sees no posting there. Any other link is read as a page, at most 2 MB, in the charset the page declares. LinkedIn and some boards hide postings from scripts, and Provenfit then says to paste the text instead. A link that points at this computer or the local network is refused, since the server fetches it.

## Changing the tailored resume

**Ask AI to change it**, on the Tailored resume tab, takes an instruction such as "lead with what this posting asks for most". The edit sees your whole knowledge base, goes through the same grounding as the first draft, and is claim-checked again. The card keeps the conversation: each instruction with the AI's reply, including what it left out because your facts do not support it. Undo steps back through the last ten versions, each restored with its own claim check. An instruction you type but do not send survives a reload.

An instruction changes one resume. A rule you want on every future document, such as "never show my portfolio site as a project", belongs in the knowledge chat as a guidance fact.

## ATS match

There is no standard ATS score, because real systems differ. Provenfit counts what a keyword-matching ATS would, the way tools like Jobscan do, and shows every part of the count.

- **It reads the PDF you download.** The one-page fit can drop bullets and skills the draft had, so the score comes from the text extracted from the printed PDF with `unpdf`, not from the draft.
- **Keywords come from what the posting asks of you.** One fast-tier call lists them once per posting, cached on the job. It sees the posting's stated requirements, so a term is a must-have only when a must requirement names it. A tool from the company's stack is a nice-to-have, and the company's own industry, product, and customers are never keywords. Each keyword carries the posting's words it came from, shown on the card, and one whose quote is not in the posting is dropped.
- **The score.** Keyword coverage is worth 85 points, must-haves counting twice. Five parse checks are worth 15: readable text, your email and phone, the posting's title, standard section headings, and one page.
- **Your ceiling.** Missing keywords are split into ones your career facts state, which an honest edit could add, and gaps. A fact that names a skill to deny it ("has never used Python") is a gap. The ceiling is the score with every stated keyword on the page.
- **Improve.** One click tells the editor every keyword to keep and every one to add, puts keyword skills first so the one-page cut cannot drop them, rescores, and repeats up to three rounds, keeping the best. A round that adds unsupported claims, or whose claim check failed, never wins. The result is one version with one undo.

`npm test` runs the unit tests in `test/` with no server. They cover the keyword matcher and the third-person detector, among others: "C" must not match "C++", "Go" must not match "go-to-market", a broader alias is dropped, and so on.

## Verify it

With Docker and the dev server running (see [CONTRIBUTING.md](../CONTRIBUTING.md)):

```bash
npm run verify
```

`verify` snapshots every table, runs the fictional fixture resume through the whole product against live job boards, and restores every table afterwards. It checks:

- extraction into Postgres;
- that uploading the same resume again changes and embeds nothing;
- that a chat message adds a fact, records it in the history, and returns a change card;
- that undo restores the earlier version and refuses an out-of-date undo;
- that a performance question retrieves the right role;
- the location filter;
- that every ranked posting had its link checked and none of them is closed;
- that the rerank stage scored the shortlist;
- that each review searched per requirement and cites evidence;
- that a trace row exists for each model step;
- that a second identical search shows none of the first search's jobs and reuses cached embeddings;
- the grounding rules on the written application;
- that marking the application applied adds a history fact;
- that both PDFs render.

## Security model

Provenfit has no accounts. Anyone who can reach it can read your data and spend your provider credit. So:

- Docker publishes the app and the database on `127.0.0.1` only, and `npm run dev` listens there too.
- Requests that name a host other than localhost are refused, which stops DNS rebinding, and so are state-changing requests from another site.
- Links you paste and links from job boards are fetched only when they resolve to a public address, checked when the connection opens.

If you want it on a network, put it behind your own login, such as a reverse proxy with authentication, and add its host name to `PROVENFIT_ALLOWED_HOSTS` ([configuration.md](configuration.md#running-behind-a-reverse-proxy)). [SECURITY.md](../SECURITY.md) says how to report a vulnerability.

## Limits worth knowing

- **Speed.** A search spends most of its time in model calls. The page streams each stage as it lands, and the run trace shows where the time went.
- **The chat runs on the smart tier with tools.** Its system prompt stays the same for the whole conversation, and earlier turns are never trimmed or edited, because some providers' reasoning is bound to everything that came before it. **Clear conversation** starts fresh. Clearing the chat does not touch your facts.
- **Job boards.** All five are free public APIs. Four list only remote jobs, and Arbeitnow skews toward Germany. Each posting links back to its board, as the boards ask.
- **Single user.** There are no accounts. See [Security model](#security-model).

## Where things live

| Path                                                                                                    | What it owns                                                                                                          |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `docker-compose.yml`, `Dockerfile`                                                                      | The app and Postgres 17 with pgvector                                                                                 |
| `proxy.ts`                                                                                              | The host and cross-site checks in front of every request                                                              |
| `instrumentation.ts`                                                                                    | Starts the daily search scheduler and loads the embedding model when the server starts                                |
| `lib/db.ts`                                                                                             | Connection pool and the schema, applied on first use                                                                  |
| `lib/store.ts`                                                                                          | Every query: hybrid search, memory, embedding cache, runs, applications, traces                                       |
| `lib/ai.ts`, `lib/llm.ts`                                                                               | The provider table, the model each step runs on, and every structured call with its tracing                           |
| `lib/embeddings.ts`                                                                                     | Local embeddings with `nomic-embed-text-v1.5`                                                                         |
| `lib/jobs/web-search.ts`                                                                                | The web search job source                                                                                             |
| `lib/jobs/public-fetch.ts`                                                                              | Fetching links that must resolve to a public address                                                                  |
| `lib/knowledge.ts`                                                                                      | The living knowledge base: incremental changes, resume merging, document import, conflict checks, history facts       |
| `lib/chat.ts`                                                                                           | The chat: the model with knowledge-base tools, streamed to the browser as NDJSON                                      |
| `lib/rag/`                                                                                              | Chunking, resume extraction, BM25 and posting ranking                                                                 |
| `components/ai-elements/`                                                                               | Chat components from the AI Elements shadcn registry, trimmed to what the chat uses                                   |
| `lib/requirements.ts`, `lib/rerank.ts`, `lib/match.ts`                                                  | Requirement extraction, the reranker, requirement-level evidence, review, writing, and the grounding validator        |
| `lib/pipeline.ts`                                                                                       | The search run as an async generator of events, streamed to the browser as NDJSON, and the same flow for a pasted job |
| `lib/jobs/pasted.ts`                                                                                    | Reading a pasted link, text, or file into a posting, including the board APIs                                         |
| `lib/ats.ts`                                                                                            | ATS keywords, the score from the printed PDF, and one-click Improve                                                   |
| `lib/daily-search.ts`                                                                                   | When the daily search is due, and the hourly check that runs it                                                       |
| `scripts/windows-notifications.ps1`                                                                     | The optional Windows notifier for the daily search                                                                    |
| `test/`                                                                                                 | Unit tests for the pure parts of `lib/`, run by `npm test` on plain Node                                              |
| `scripts/verify.mjs`, `scripts/eval-*.mjs`, `scripts/check-providers.mjs`                               | End-to-end verification, the evals, and the request each provider would be sent                                       |
| `site/`                                                                                                 | The public homepage, a separate Next.js project deployed on Vercel                                                    |
| `docs/samples/`                                                                                         | The sample resume and cover letter the README links to, written by `npm run verify`                                   |
