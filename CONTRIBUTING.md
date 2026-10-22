# Contributing to Provenfit

Thanks for helping. Provenfit is a single-user app that people run on their own machine, so every change should keep that setup simple and keep their data on their machine.

## Set up

You need Node.js 22.19 or newer (`.nvmrc` names the version CI uses), Docker, and a key for one AI provider (see `.env.example`).

```bash
cp .env.example .env
docker compose up -d db
npm install
npm run dev
```

Open http://localhost:7586. The dev server reads the database at `postgres://provenfit:provenfit@localhost:7587/provenfit` unless `DATABASE_URL` says otherwise. The database schema applies itself on first use. The app uses port 7586 and the database 7587, so they do not clash with other development servers. [docs/configuration.md](docs/configuration.md) lists every setting.

To test with fictional data instead of your own, upload `scripts/fixtures/sample-resume.md` on the **User information** page, or run `node scripts/seed-sample.mjs` with the dev server running.

## Before you open a pull request

```bash
npm run typecheck
npm run lint
npm run format:check
npm test
npm run check:providers
```

`npm run format` fixes what `format:check` reports. CI runs the same checks plus a production build, and builds and starts the Docker image. The tests in `test/` run on plain Node with no server or database. Put a regression test there for every bug you fix in `lib/`.

For changes to search, review, or writing, also run `npm run verify` with the dev server up. It runs the fixture resume through the whole product against live job boards and restores every table afterwards. It makes real model calls, so it costs a few cents.

## How the code is laid out

[docs/how-it-works.md](docs/how-it-works.md) explains the architecture and has a table of where each part lives. A few rules hold everywhere:

- **Every model call goes through `generateJson` in `lib/llm.ts`** or the chat in `lib/chat.ts`, so it is traced in `llm_calls` and shows up in the run trace.
- **Every query lives in `lib/store.ts`.** The schema is in `lib/db.ts` and only ever adds: `create ... if not exists` and `add column if not exists`, so an existing database upgrades itself.
- **Parse input at the edge.** API routes validate request bodies with zod and trust the types after that.
- **Comments explain why, never what.** If a line needs a comment to say what it does, rename things instead.

## Changing a model, prompt, or retrieval setting

These are quality and cost decisions. Measure before and after with the scripts in `scripts/eval-*.mjs` and say what you measured in the pull request.

## Reporting bugs and security issues

Open an issue for bugs. Report security issues privately, as `SECURITY.md` describes.

By contributing you agree to follow the [code of conduct](CODE_OF_CONDUCT.md) and that your contribution is licensed under the MIT license.
