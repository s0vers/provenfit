# Provenfit v2 architecture

v1 lives in `v1/` as a reference. Nothing in v2 imports from it. Code is ported by reading v1 and writing the v2
version in its place, with its tests.

## Rules

1. Every file, export, table, column, setting and dependency has one named purpose. If you cannot say what breaks when it is
   removed, remove it.
2. One way to do each thing: one database client, one AI client, one tool registry, one skill registry, one settings
   store.
3. Dependencies point one way: `app` → `skills` → `tools` → `knowledge`, `jobs`, `ai` → `db`, `settings`. Nothing
   imports upward.
4. The user never edits a file. Every input is collected in onboarding or settings and stored in the database.
5. Types and the schema are written before the logic that uses them.

## Stack

- Next.js, built with standalone output. Read `node_modules/next/dist/docs/` before writing Next code.
- Postgres with pgvector: relational data, vectors and full-text search in one database.
- A worker process from the same image for scheduled and long-running work.
- Local embedding model. Anthropic has no embeddings API and an OpenAI-compatible server may not serve one, so
  provider embeddings would break for some users, and switching provider would force a full re-embed. The Linux
  runtime is about 45 MB; the model weights download into a volume, not the image.
- Docker Compose, local only. Services: `db`, `app`, `worker`, and the optional page renderer.

## Layout

```
app/            routes and route handlers, no logic
components/     UI
lib/
  db/           client, schema, migrations
  settings/     typed read and write of everything the user configures
  ai/           provider and model tiers, built from settings at call time
  knowledge/    collections, ingest, chunk, embed, retrieve
  jobs/         job sources, one file per source, one shared posting type
  tools/        one file per tool, plus the registry
  skills/       one file per skill, plus the registry
  worker/       scheduler and task runner
test/           mirrors lib/
v1/             reference only
```

## Data

| Table          | Holds                                                                                |
| -------------- | ------------------------------------------------------------------------------------ |
| `settings`     | One row per key: provider, API keys, models, time zone, notification URL, source keys |
| `documents`    | Each thing the user gave us: its collection, origin, content hash, time added         |
| `chunks`       | Pieces of a document: collection, text, embedding, full-text vector                   |
| `jobs`         | Postings, one shape for every source, with embedding                                  |
| `matches`      | A job judged against the profile, with the evidence used                              |
| `applications` | A resume or CV written for a job, with its ATS result                                 |
| `tasks`        | Long-running work: kind, state, progress, trace                                       |

Collections are a fixed, typed list. Every chunk belongs to exactly one, and retrieval can filter by any set of them.

| Collection | Contents                                           |
| ---------- | -------------------------------------------------- |
| `profile`  | Who the user is: contact, preferences, eligibility |
| `resume`   | Uploaded resumes and CVs                           |
| `github`   | Repositories, READMEs, commit history              |
| `other`    | Anything else the user adds                        |

API keys are write-only from the browser: settings pages show whether a key is set, never its value.

## Tools

A tool is one typed function with a name, a description, an input schema and an output schema. It does one thing and
knows nothing about the task it serves. Chat, skills, the worker and tests all call tools through the registry.

| Tool          | Does                                               |
| ------------- | -------------------------------------------------- |
| `fetch_page`  | Fetch a URL and return its readable text           |
| `render_page` | Fetch a URL that needs JavaScript, through the renderer |
| `scrape`      | Extract structured fields from a page (job posting fields, JSON-LD) |
| `web_search`  | Search the web through the provider                |
| `search_jobs` | Query the job sources                              |
| `retrieve`    | Search the knowledge collections                   |
| `ingest`      | Store a document and its chunks in one collection  |
| `read_github` | Read a user's repositories, READMEs and commits through the GitHub API |
| `save_jobs`   | Store postings, skipping ones already seen         |
| `make_pdf`    | Render a document to PDF                           |

## Skills

A skill is a named workflow with typed input and output that calls tools and the model. It holds the prompts and the
steps for one user-facing job. Skills never touch the database or the network directly.

| Skill          | Does                                                   |
| -------------- | ------------------------------------------------------ |
| `import_document` | Turn an upload into facts in the right collection   |
| `import_github` | Turn the user's repositories into facts in `github`   |
| `find_jobs`    | Plan a search, run the sources, store new postings     |
| `read_posting` | Turn a pasted link into a structured posting           |
| `pick_jobs`    | Rank postings against the profile, cheaply, with no deep check |
| `review_job`   | Check one posting requirement by requirement, with the evidence for each |
| `build_resume` | Write a resume for one job from the knowledge base     |
| `build_cv`     | Write a full CV from the knowledge base                |
| `write_cover_letter` | Write a cover letter for one job                 |
| `check_claims` | Trace every line of a written document to a fact the user gave; every writing skill runs it |
| `ats_check`    | Score a document against a posting the way an ATS would |

## Onboarding

First run opens onboarding, which collects in order: AI provider and key (tested before saving), time zone, resume
upload, GitHub account, search preferences. Each step writes to `settings` or ingests into a collection. The app is
usable when the first step is done; the rest can be skipped and finished in settings.

## Docker

- `output: "standalone"`, so the final stage copies the traced server, not `node_modules`.
- No `.next/cache` in the final stage.
- Linux-only native binaries.
- The worker is compiled at build time, so TypeScript is not shipped.
- Compose needs no `.env`: every value has a default, and user settings come from the database.
- Target: under 400 MB for the app image. Measured in CI on every build.

## Build order

1. Scaffold: Next.js app, lint, typecheck, tests, CI, Dockerfile, Compose, image size check.
2. `db` and `settings`: schema, migrations, typed settings.
3. `ai`: provider built from settings.
4. `knowledge`: collections, ingest, retrieve.
5. `tools`, then `jobs`.
6. `skills`.
7. Onboarding, then the rest of the UI.
8. Worker and the daily search.

Each step lands with its tests before the next begins.

## Later

Not part of the build order. Each is added to the tables above when its turn comes.

- Skills: `gap_report` (requirements missed most often across reviewed jobs), `interview_prep`, `answer_questions`
  (application form answers), `research_company`.
- An eval beside every skill, a sample profile in onboarding, export and import of all data, cost shown per run.
- A published image, and the tool registry exposed over MCP.
