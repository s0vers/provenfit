<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Provenfit

[ARCHITECTURE.md](ARCHITECTURE.md) is the design: its rules, layout, tables, tools and skills bind every change. When a change needs something the design lacks, change ARCHITECTURE.md in the same commit.

How work is run, from an issue to the user's running app (orchestrator and workers, waves, evals with or without a
key, rolling out, closing issues), is in [docs/WORKFLOW.md](docs/WORKFLOW.md).

Before building or changing any screen or component, read [DESIGN.md](DESIGN.md) and open `design/mockup-chat-first.html`. Build from `components/ui/` and the tokens it lists. After a change, run `pnpm e2e` against the running app and look at the pictures it saves in `e2e/shots/`, in light and in dark.

## Code rules

- **Earn every addition.** A new file, export, column, setting or dependency states its one purpose in the commit that adds it, and has a caller in that same commit.
- **Settings come from the database.** Read configuration through `lib/settings/` at call time. `process.env` is read only for what Compose sets: the database address in `lib/db/`, the renderer address in `lib/web/render.ts`, and `ROLE` in `instrumentation.ts`.
- **Parse at the edge.** Route handlers and tools validate input with zod, and everything inside trusts the types.
- **Long work runs as a task**, so it survives leaving the page and can be cancelled.
- **Every model call is named**, with a tier and a timeout, and is recorded with its cost.
- **No comments in code.** Names say what a line does, and the reason for anything that is not obvious goes in
  ARCHITECTURE.md, or DESIGN.md for the interface. The vendored `components/ui/` and `components/assistant-ui/`
  keep theirs, and so do `next-env.d.ts`, which Next writes, the user's `.capture.mjs` and `.measure.mjs`, and
  the SQL of shipped migrations in `lib/db/migrations/`. Directives stay: a shebang, `"use client"`,
  `"use server"`, `@ts-…`, `oxlint-disable…`, `oxlint-enable…`, `@vitest-environment` and the Dockerfile's
  `# syntax=`, `# escape=` and `# check=`.
- **Fix a bug with a test** that fails before the fix.

## Product rules

- Make the decision that lifts all three: the user experience, the developer experience and the agent experience.
- Their data stays on their machine. The only outbound calls are to the AI provider, the job sources and company
  sites they chose, the pages they ask to have read, GitHub when they connect it, ntfy when they set up
  notifications, and Hugging Face once for the embedding model.

## Commits

One change per commit. The subject is a short imperative sentence in sentence case, with no prefix and no full stop.
