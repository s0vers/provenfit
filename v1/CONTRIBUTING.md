# Contributing to Provenfit

Thanks for helping. Provenfit is a single-user app that people run on their own machine, so every change should keep that setup simple and keep their data on their machine.

[docs/architecture.md](docs/architecture.md) is a five-minute map of the processes and folders. [docs/how-it-works.md](docs/how-it-works.md) has the detail.

## Set up

You need Node.js 22.19 or newer (`.nvmrc` names 24, which CI uses), Docker, and for most work a key for one AI provider (see `.env.example`). Interface work can do without a key; see [Fictional data for interface work](#fictional-data-for-interface-work).

```bash
cp .env.example .env
docker compose up -d db
npm ci
npm run dev
```

`npm ci` warns that it skipped the install scripts of `onnxruntime-node`, `protobufjs` and `unrs-resolver`, and prints `ERESOLVE overriding peer dependency` warnings. Both are expected, and the app, the tests and the local embeddings work without them.

Open http://localhost:7586. The dev server reads the database at `postgres://provenfit:provenfit@localhost:7587/provenfit` unless `DATABASE_URL` says otherwise, and the schema applies itself on first use. The app uses port 7586 and the database 7587, so they do not clash with other development servers. `npm run dev` reads `PROVENFIT_PORT` from `.env` like Docker does. If you change `DB_PORT`, set `DATABASE_URL` to the same port, since the dev server does not build its address from `DB_PORT`. [docs/configuration.md](docs/configuration.md) lists every setting.

`npm run dev` runs the board refresh and the daily search itself. To run them in the worker, as Docker does, set `SCHEDULER=worker` in `.env` and start the worker in a second terminal:

```bash
npm run worker -- --boards=50
```

`--boards=50` reads at most 50 company boards per refresh, for a quick trial. Leave it out to read them all.

## Before you open a pull request

```bash
npm run typecheck
npm run lint
npm run format:check
npm test
npm run check:providers
```

`npm run format` fixes what `format:check` reports. CI runs the same checks plus a production build, and builds and starts the Docker image. `check:providers` needs no key and no network: it checks the request each provider would be sent.

## Tests

`npm test` runs every `test/*.test.mjs` file on plain Node with `node:test`. Most tests need nothing else. The database tests need Postgres with pgvector, and the database from `docker compose up -d db` is enough.

Database tests never touch your data. `test/test-db.mjs` points them at a database named `provenfit_test` on the same server as `DATABASE_URL`, and creates it if it is missing. A test that saves a profile uses its own database, such as `provenfit_test_upload`. When Postgres is not reachable, the database tests are skipped locally and fail in CI.

To run the tests against a different Postgres, such as a throwaway container, set `DATABASE_URL` to any database on it:

```bash
docker run -d --name provenfit-test-db -e POSTGRES_USER=provenfit -e POSTGRES_PASSWORD=provenfit -p 127.0.0.1:7600:5432 pgvector/pgvector:pg17
DATABASE_URL=postgres://provenfit:provenfit@localhost:7600/provenfit npm test
docker rm -f provenfit-test-db
```

Put a regression test in `test/` for every bug you fix in `lib/`. Files ending in `.live.mjs` read real sites and are not part of `npm test`.

## Fictional data for interface work

`scripts/seed-fixture-db.mjs` fills a scratch database with Jordan Rivera, a fictional candidate: a profile and facts, two finished searches with reviewed and unreviewed postings, a few marks, and three applications, one of them with warnings. Nothing calls a model, so it needs no key. It drops and recreates the database `DATABASE_URL` names, and refuses the default `provenfit` database, so your own data is safe.

```bash
DATABASE_URL=postgres://provenfit:provenfit@localhost:7587/provenfit_review node --no-warnings --import ./scripts/ts-register.mjs scripts/seed-fixture-db.mjs
DATABASE_URL=postgres://provenfit:provenfit@localhost:7587/provenfit_review npm run dev
```

Pass `profile` to seed only the profile and facts, so Find jobs shows its first-search state, or `empty` for the schema alone, so every page shows its empty state. `--running` also stages a search that is still running. `--drop` drops the database and stops.

On PowerShell, set the variable first with `$env:DATABASE_URL = "postgres://provenfit:provenfit@localhost:7587/provenfit_review"`.

## Evals

Changing a model, a prompt, a retrieval setting or the funnel is a quality and cost decision. Measure before and after, and say what you measured in the pull request.

Most evals make real model calls on your key and cost real money. Each one writes its results under `.audit/`, which git ignores, and traces its calls in `llm_calls`. The scripts run the app's own TypeScript through the loader:

```bash
node --env-file=.env --import ./scripts/ts-register.mjs scripts/<eval>.mjs <label> [options]
```

| Script                                  | What it measures                                                                                                                                | Cost                                                            |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `scripts/search-eval/run.mjs`           | Search recall and precision against hand-checked postings, with cost and time. `--fixture` uses the fictional profile and frozen board answers. | Paid: the reviews of each trial.                                |
| `scripts/search-eval/fetch.mjs`         | How many gold postings the sources fetch. No model.                                                                                             | Free.                                                           |
| `scripts/search-eval/hybrid-recall.mjs` | How many gold postings reach the rerank window and the top 25 on local embeddings. No model.                                                    | Free.                                                           |
| `scripts/eval-writer.mjs`               | Writer cost, latency, ATS score and flagged claims, checked by a frozen reference checker on Claude Opus.                                       | Paid. The reference check alone is about $0.18 per application. |
| `scripts/eval-judge.mjs`                | Cost of the fit review and agreement with a baseline label, per posting.                                                                        | Paid.                                                           |
| `scripts/eval-extract.mjs`              | Resume and document extraction against saved references.                                                                                        | Paid, small.                                                    |
| `scripts/eval-conflicts.mjs`            | Accuracy of the knowledge-base conflict check on labeled cases.                                                                                 | Paid, small.                                                    |
| `scripts/eval-websearch.mjs`            | Postings found and cost of the web search source.                                                                                               | Paid, about $0.06 a search on Anthropic.                        |
| `scripts/eval-retrieval.mjs`            | Hit@1, MRR and recall@3 of fact retrieval on the fixture resume, against a running server.                                                      | Free, after one paid upload of the fixture resume.              |
| `scripts/eval-reuse.mjs`                | How alike your past applications are. Read-only, no model.                                                                                      | Free.                                                           |

The two free search evals need a gold set in `.audit/search-eval/`: `snapshot.dump`, `gold.json` and `http-cache.json`. Each maintainer builds their own from their own profile, as the comment at the top of `scripts/search-eval/run.mjs` describes, because it holds a real person's data, so it is not in the repository. They also restore that snapshot into a scratch Postgres container you name with `--db` (hybrid recall) or `--container` (fetch), plus `--port`, so they never touch the database that holds your own data. `eval-writer` and `eval-judge` read postings from a search run of your own; pass its id with `--run`.

To keep a paid eval small:

- run one trial, or one posting (`eval-writer --postings 1`), before you run more;
- pass `--no-reference` to `eval-writer` to skip the reference checker, and run it later on the same drafts with `--recheck <label>`;
- run the free evals first, and pay only for the stage you changed;
- use the fixture search eval (`run.mjs <label> 1 --fixture`), which reads no live board and has no web search.

`npm run verify` runs the fixture resume through the whole product against live job boards with the dev server up, then restores every table. It runs two searches and writes one application, so on Anthropic it costs about a dollar. Run it for changes to search, review, or writing. [How it works](docs/how-it-works.md#verify-it) lists what it checks.

## How the code is laid out

[docs/architecture.md](docs/architecture.md) has the folders and how a search and a write flow through tasks. A few rules hold everywhere:

- **Long work runs as a task.** A route starts it with `startTask` from `lib/tasks` and answers `202` with the task id, or `409` with the id of the task already running on that subject. Work inside a task reports stages with `currentTask()?.stage(...)`.
- **Every model call has a purpose.** Add it to `lib/llm-types.ts` and to `routes` in `lib/ai.ts` with a tier, an effort and a timeout, and call it through `generateJson` in `lib/llm.ts`. That gives it the timeout, the one retry, cancel, and a row in `llm_calls`.
- **The schema only adds.** It lives in `lib/db.ts` as `create ... if not exists` and `add column if not exists`, so an existing database upgrades itself. Queries on facts, postings, runs and applications go in `lib/store/`.
- **Big modules are folders.** `lib/pipeline.ts`, `lib/match.ts`, `lib/ats.ts`, `lib/knowledge.ts`, `lib/chat.ts`, `lib/store.ts` and `lib/domain.ts` re-export their folders. Import the short path, and put new code in the file that does that job.
- **Parse input at the edge.** API routes validate request bodies with zod and trust the types after that.
- **Comments explain why, never what.** If a line needs a comment to say what it does, rename things instead.

## Add a source

A source is one file in `lib/jobs/` that turns a search into postings. Check the board's terms and robots.txt first, and prefer its official API.

A regional board, one that lists jobs in a few countries, also exports a `RegionalBoard` from `lib/jobs/regional.ts`: the ISO 3166 codes of the countries it hires in, the pattern of its posting links, how to check one posting, and how to read one through its API when the API can look one up. `lib/jobs/adzuna.ts` is an official API that cannot, so a pasted Adzuna link is read from its page. In its search, skip the request when `criteria.onlyEligible` is on and `hiresIn(board, home)` is false, and pass a location that names only a city through `inCountry`. `lib/jobs/bdjobs.ts` is the example.

Then register it in three lines: its id and label in `sourceIds` and `sourceInfo` in `lib/domain/jobs.ts` (with `optIn: true` for a regional board, so it stays off until ticked), its search in `jobSources` in `lib/jobs/sources.ts`, and, for a regional board, the board in `lib/jobs/regional-boards.ts`. Record a few of its answers under `test/fixtures/` and test the source against them, as `test/bdjobs.test.mjs` does.

## Product rule

Cut taglines, helper text and secondary labels. If a screen needs them to make sense, fix the layout. This holds for every page, card and dialog.

## Commits

One change per commit. The subject is a short imperative sentence in sentence case, with no prefix and no full stop, and names the issue when there is one:

```
Share four model slots between writes and reviews (#32)
```

Add a body when the reason is not obvious from the diff.

## Reporting bugs and security issues

Open an issue for bugs. Report security issues privately, as [SECURITY.md](SECURITY.md) describes.

By contributing you agree to follow the [code of conduct](CODE_OF_CONDUCT.md) and that your contribution is licensed under the MIT license.
