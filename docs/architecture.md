# Architecture at a glance

A five-minute map for contributors. [How it works](how-it-works.md) has the detail behind each part.

## Processes

```mermaid
flowchart LR
  browser[Browser] --> web
  subgraph docker [docker compose]
    web["app: Next.js on :7586"]
    worker["worker: npm run worker"]
    db[("db: Postgres 17 + pgvector on :7587")]
    lp["lightpanda (profile render)"]
  end
  web --> db
  worker --> db
  web -. pasted links .-> lp
  web --> providers[Model provider]
  worker --> providers
  web --> boards[Job boards]
  worker --> boards
```

- **app** is the Next.js server. It serves the pages and API routes, and runs every task you start: searches, pasted jobs, writes, reviews, uploads, Improve, rechecks.
- **worker** runs the two scheduled jobs: the company board refresh every 6 hours and the daily search. It uses the app's image and code. `SCHEDULER=worker` tells the app to leave both jobs to it. Without a worker, the app runs them itself.
- **db** holds everything: facts, postings, runs, applications, tasks and their events, the model call trace. The schema in `lib/db.ts` applies itself on first use and only ever adds.
- **lightpanda** is optional. It renders career pages that build their posting in JavaScript, when you paste such a link. It starts only with `docker compose --profile render up -d`.

Embeddings run inside the app and the worker, on a local model. Only model calls and job board requests leave the machine.

## Folders

| Path                                   | Its one job                                                                                  |
| -------------------------------------- | -------------------------------------------------------------------------------------------- |
| `app/`                                 | Pages and API routes. Routes parse input with zod, start a task, and answer with its id.     |
| `components/`                          | The interface. `components/ui/` is shadcn; the rest is Provenfit's own.                      |
| `lib/tasks/`                           | The task runner: start, stages, events, cancel, deadlines, heartbeats, orphan cleanup.       |
| `lib/pipeline/`                        | A search from fetch to review, a pasted job, and writing an application.                     |
| `lib/jobs/`                            | Job sources, company boards, link checks, and reading a pasted link.                         |
| `lib/rag/`                             | Chunking, BM25, and hybrid ranking of postings.                                              |
| `lib/match/`                           | Evidence per requirement, the fit review, the writer, the claim revision, grounding checks.   |
| `lib/ats/`                             | ATS keyword support, the score from the printed PDF, and Improve.                            |
| `lib/knowledge/`                       | The knowledge base: uploads, resume merging, fact changes, conflicts, history.               |
| `lib/chat/`                            | The knowledge chat: the model with fact tools, streamed to the browser.                      |
| `lib/store/`                           | Every SQL query, one file per area. Code outside `lib/store` and `lib/db.ts` writes no SQL.  |
| `lib/domain/`                          | Shared types and zod schemas.                                                                |
| `lib/ai.ts`, `lib/llm.ts`              | Which model each step runs on, and every structured model call with its timeout and trace.   |
| `lib/pdf/`                             | The resume and cover letter PDFs, and fitting the resume on one page.                        |
| `scripts/`                             | The worker, seeds, evals, `verify`, and the TypeScript loader that lets Node run `lib/`.      |
| `test/`                                | `node:test` tests. Database tests use their own `provenfit_test` database.                  |
| `data/ats-boards/`                     | The list of about 12,000 company boards, one CSV per applicant tracking system.              |

`lib/pipeline.ts`, `lib/match.ts`, `lib/ats.ts`, `lib/knowledge.ts`, `lib/chat.ts`, `lib/store.ts` and `lib/domain.ts` re-export their folders, so imports use the short path.

## How a search flows

1. `POST /api/search` calls `startSearch` in `lib/pipeline/search.ts`, which calls `startTask("search", …)`. The route answers `202 { taskId }` at once, or `409 { taskId }` when a search is already running.
2. The task runs in the app's process, not in the request. Leaving the page does not stop it.
3. `runSearch` fetches every source, drops what you cannot take, embeds, hides what you have seen, ranks, checks links, reranks, and reviews 12 postings. Each step emits stage and progress events into `task_events`.
4. The page follows `GET /api/tasks/:id/events` with `useTask`, and `<TaskProgress>` draws the stages. The sidebar lists every running task.
5. The run is saved to `runs`. It holds every eligible posting, reviewed ones with their scores.

## How a write flows

1. **Write** on a match calls `POST /api/applications`, which starts a `write` task on the subject `posting:<jobId>`, so a double click writes once.
2. `createApplication` in `lib/pipeline/write.ts` gathers evidence per requirement, reads the posting's ATS keywords, drafts, checks claims, revises once if needed, lays out the PDF, and scores it.
3. The application page follows the task the same way. Later work on that application (Improve, Undo, Recheck, a new score) is one task at a time on the subject `application:<id>`.

The daily search is the same search task, started by the worker. A pasted job is a `paste` task that reads the posting, reviews it, and writes.
