<h1 align="center">Provenfit</h1>

<p align="center">
  A private job-search agent that runs on your own computer.<br />
  It finds the jobs you fit, proves each fit from your own background, and writes the application.
</p>

<p align="center">
  <a href="https://github.com/s0vers/provenfit/actions/workflows/ci.yml"><img src="https://github.com/s0vers/provenfit/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license" /></a>
  <img src="https://img.shields.io/badge/status-alpha-orange.svg" alt="Status: alpha" />
  <img src="https://img.shields.io/badge/node-%E2%89%A5%2024-brightgreen.svg" alt="Node 24 or newer" />
</p>

<p align="center">
  <a href="https://provenfit.s0vers.com">Website</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="ARCHITECTURE.md">Architecture</a> ·
  <a href="#contributing">Contributing</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/job-dark.png" />
  <img src=".github/readme/job-light.png" alt="A job reviewed requirement by requirement: three proven by facts from the resume, one open, one missing, with buttons to write a resume, cover letter or CV" />
</picture>

## Contents

- [Why Provenfit](#why-provenfit)
- [Features](#features)
- [Quick start](#quick-start)
- [Connecting a model](#connecting-a-model)
- [Your data](#your-data)
- [Updating, backing up and removing](#updating-backing-up-and-removing)
- [How it works](#how-it-works)
- [Development](#development)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [Security](#security)
- [License](#license)

## Why Provenfit

Job boards show you thousands of postings and leave the reading to you. Tools that write applications with AI will happily invent experience you do not have.

Provenfit does neither. It keeps what it knows about you as a list of facts you can read and edit. When it reviews a job, it goes through the posting requirement by requirement and marks each one **proven** (and shows the fact that proves it), **open** (no evidence yet) or **missing**. When it writes a resume or cover letter, every line has to trace back to one of those facts, and a line that does not is taken out and asked about.

It runs entirely on your machine. There is no account and no hosted service.

## Features

- **Facts you control.** Your background is read from a resume, your own words or your GitHub repositories, and stored as individual statements with their source. A statement is saved only if every number and name in it appears in that source.
- **A daily search within a budget.** Each morning it searches the boards you chose, ranks everything it found, and reviews the top few until the day's budget is spent. Nothing runs unattended until you set one.
- **Reviews that show their evidence.** One posting, checked requirement by requirement, with the fact and document behind every "proven".
- **Applications that stay honest.** Resume, CV and cover letter as PDFs, each line checked against your facts, followed by an ATS check against the posting.
- **Tracking through to the interview.** Applications move through reviewed, written, applied, interview, offer and rejected, and interview prep pairs likely questions with the evidence to answer them.
- **Learning you approve.** Tell it why a job is not a fit and it proposes a rule such as "avoid on-call roles". Nothing is used until you approve it, and every rule can be switched off, edited or deleted.
- **A conversation first.** Everything is done by talking to the agent or clicking a button in its reply. The pages (Profile, Searches, Applications, Memory, Settings) are a second way in, never the only one.
- **Phone notifications**, if you want them, through [ntfy](https://ntfy.sh).

Job sources: [Remotive](https://remotive.com), [Himalayas](https://himalayas.app), [Jobicy](https://jobicy.com), [Remote OK](https://remoteok.com) and [Arbeitnow](https://www.arbeitnow.com), plus company boards on Greenhouse, Lever and Ashby. Give it any address of a company (its website, its careers page or one posting) and it finds the board. You can also paste a link or the text of any posting.

Provenfit works in English, and is built for tech workers first.

## Quick start

You need [Docker](https://docs.docker.com/get-docker/) with Compose, and either an API key from an AI provider or a model running on your computer.

```bash
git clone https://github.com/s0vers/provenfit.git
```

```bash
cd provenfit
```

```bash
docker compose up -d
```

Open <http://localhost:7586>. The agent asks for a model, then for your background, a first search and a daily budget, all in the conversation. There is no `.env` file and nothing to configure by hand.

The first build takes a few minutes. The first reply downloads the embedding model (about 130 MB) into a Docker volume, so it is slower than the ones after it.

## Connecting a model

Paste one of these into the conversation and Provenfit works out the rest. It tries the model with one real call and saves it only if that call is answered.

| You have                              | Send                                                                                      |
| ------------------------------------- | ----------------------------------------------------------------------------------------- |
| An Anthropic, OpenAI or Google key    | The key                                                                                   |
| A model on your computer, e.g. Ollama | Its address and the model's name, such as `http://host.docker.internal:11434/v1 llama3.3` |
| A gateway in front of a provider      | The gateway's address and your key                                                        |

A pasted key is stored in the settings and shortened in the conversation, so it is never part of what a model is sent.

### Private GitHub repositories

Public repositories are read from your username alone. For private ones, say "connect GitHub" or use the button in Settings: Provenfit shows a code, you enter it on GitHub's own site and pick the repositories it may read. There is no token to create. Access is read-only and limited to the repositories you picked, and you can change them or disconnect at any time.

Some skills are reduced on a small local model, and say so where they run.

## Your data

- Everything is stored in a Postgres database in a Docker volume on your machine.
- The app listens on `127.0.0.1` only. It has no accounts, so it is not meant to be exposed to a network.
- The only outbound calls are to the AI provider you connected, the job sources you chose, GitHub if you connect it, and ntfy if you set up notifications.
- Your name, email, phone, address and links are replaced with placeholders before every model call and put back when a document is rendered.
- Every model call is recorded with its cost. The Today panel shows what was spent today, per model.

## Updating, backing up and removing

Update to the latest version:

```bash
git pull && docker compose up -d --build
```

An update can move your data into a new shape as it starts, as the one that gave each job one review, one
application and one chat did. Back up first, as below, so you can go back.

Back up the database to a file:

```bash
docker compose exec -T db pg_dump -U provenfit provenfit > provenfit-backup.sql
```

Stop the app and keep your data:

```bash
docker compose down
```

Remove the app and delete all of its data:

```bash
docker compose down -v
```

## How it works

Four containers, started by one Compose file:

| Service    | What it is                                                                                                             |
| ---------- | ---------------------------------------------------------------------------------------------------------------------- |
| `app`      | The Next.js app, on port 7586                                                                                          |
| `worker`   | The same image, running the daily search and the company-board reads on a schedule                                     |
| `db`       | Postgres with pgvector: relational data, vectors and full-text search in one database                                  |
| `renderer` | [Lightpanda](https://github.com/lightpanda-io/browser), a headless browser for pages that a plain download cannot read |

Inside the app, capabilities are **tools** (fetch a page, search the job sources, retrieve facts, make a PDF) and workflows are **skills** (review a job, build a resume, check claims). The conversation, the worker and the tests all reach them through one registry. Embeddings are computed locally, so no provider needs an embeddings API and switching provider never forces a re-embed.

[ARCHITECTURE.md](ARCHITECTURE.md) is the full design: the rules, the data model, every tool and skill, and the build order. [DESIGN.md](DESIGN.md) describes the interface.

## Development

You need Node 24 or newer and pnpm (`corepack enable` installs the pinned version). The app and the tests use the database from Compose, published on port 7587.

```bash
docker compose up -d db
```

```bash
pnpm install
```

```bash
pnpm dev
```

`pnpm dev` serves the app on port 7586, the same port as the `app` container, so stop that container first if it is running.

### Checks

| Command          | What it runs                                                                    |
| ---------------- | ------------------------------------------------------------------------------- |
| `pnpm check`     | Types, lint, formatting and the unit tests. Run this before every commit.       |
| `pnpm test`      | The unit tests alone. They create and use their own `provenfit_test` database.  |
| `pnpm e2e`       | Every screen in a real browser, in light and in dark, with accessibility checks |
| `pnpm eval`      | Each skill against the real provider saved in your settings. This costs money.  |
| `pnpm build`     | The production build                                                            |
| `docker build .` | The image. CI fails if it grows past 400 MB.                                    |

The browser checks need an app that holds the rows in `e2e/seed.sql`. Those rows must never go into a database with real data, so give them one of their own:

```bash
docker compose exec db createdb -U provenfit provenfit_e2e
```

```bash
DATABASE_URL=postgres://provenfit:provenfit@localhost:7587/provenfit_e2e pnpm exec next dev --port 7590
```

In a second terminal, once the app has started and created its tables:

```bash
docker compose exec -T db psql -U provenfit -d provenfit_e2e < e2e/seed.sql
```

```bash
E2E_URL=http://localhost:7590 pnpm e2e
```

The seeded provider is a server that does not exist, so nothing in these checks leaves your machine or costs anything. Screenshots of every screen are saved to `e2e/shots/`.

### Project layout

```
app/            routes and route handlers, no logic
components/     UI, including the one renderer per skill result
lib/
  ai/           provider, model tiers, budget, contact-detail placeholders
  knowledge/    facts: ingest, chunk, embed, retrieve
  jobs/         sources, postings, searches, matches
  applications/ documents, claim checks, ATS results, stages
  learning/     feedback, learnings, questions
  threads/      the conversation
  tools/        one file per tool, plus the registry
  skills/       one file per skill, plus the registry
  worker/       scheduler and task runner
test/           unit tests, mirroring lib/
e2e/            browser checks and their seed data
evals/          one file per skill, run against the real provider
site/           the public homepage, a separate Next.js project
```

### Built with

[Next.js](https://nextjs.org) and React, [Postgres](https://www.postgresql.org) with [pgvector](https://github.com/pgvector/pgvector), the [AI SDK](https://ai-sdk.dev), [assistant-ui](https://www.assistant-ui.com), [shadcn/ui](https://ui.shadcn.com) with Tailwind CSS, [Transformers.js](https://huggingface.co/docs/transformers.js) for local embeddings, [React-pdf](https://react-pdf.org), and [Vitest](https://vitest.dev) and [Playwright](https://playwright.dev) for tests.

## Roadmap

Provenfit is in alpha. The core loop works end to end: import, search, rank, review, write, check, track and learn. Planned next, in no fixed order:

- A browser extension that sends the posting on screen to Provenfit
- A report of the requirements you miss most often across reviewed jobs
- Answers for application form questions, and company research
- A sample profile to try the app with, and export and import of all data
- A published Docker image, so there is nothing to build
- The tool registry exposed over MCP
- Languages other than English

## Contributing

Issues and pull requests are welcome. For anything larger than a bug fix, open an issue first so the approach can be agreed before you write it.

[AGENTS.md](AGENTS.md) holds the rules for changes, for people and coding agents alike. The short version:

- [ARCHITECTURE.md](ARCHITECTURE.md) binds every change. If a change needs something the design lacks, change the design in the same commit.
- Fix a bug with a test that fails before the fix.
- One change per commit, with a short imperative subject in sentence case.
- `pnpm check` and `pnpm e2e` pass before you open the pull request.

## Security

Provenfit holds your API keys and your work history, so reports are taken seriously. Please do not open a public issue for a vulnerability. Contact the maintainer privately through [their GitHub profile](https://github.com/s0vers) with what you found and how to reproduce it.

## License

[MIT](LICENSE). Provenfit runs beside software under other licences, notably Lightpanda (AGPL-3.0), which runs unmodified in its own container. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
