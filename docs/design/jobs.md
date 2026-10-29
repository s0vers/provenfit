# Background tasks: table, events, cancel

Design for Step 3 of the rebuild plan (#53), issues #21 to #27. Nothing here is built yet. Evidence is as of `29d5ad2`.

## The gate answer

**Runs and applications can move off their JSON documents without the stored-data model changing everywhere. Step 3 goes ahead in this repo, and the fresh-repo option in #53 is not needed.**

The evidence:

1. **Only two tables hold a whole-record document.** `lib/db.ts` creates 14 tables. `runs.doc` and `applications.doc` are the only ones that store an entire record as one `jsonb`. The other `jsonb` columns hold one value each: `profile.profile`, `jobs.posting`, `jobs.requirements`, `jobs.ats_terms`, `sources.extracted`, `search_plan.plan`, `daily_search.criteria`, and `chat_messages.content`. Facts, fact history, postings, embeddings, model calls, boards, and chat are already one row per thing.
2. **Nothing else reads those two documents.** Three tables point at runs or applications: `jobs.last_run_id`, `jobs.application_id`, and `llm_calls.run_id`. Each is a plain text id with no foreign key, and nothing joins through it into `doc`. The knowledge store, RAG, posting memory, and the trace never open a run or an application document.
3. **All app code goes through `store`.** Every query on `runs` and `applications` is in `lib/store.ts`: `run`, `saveRun`, `runs`, `lastScheduledRun`, `scheduledRunsSince`, `markOpened`, `application`, `saveApplication`, `updateApplication`, and `applications`. Callers get the TypeScript types `Run` and `Application` and never see SQL. That holds for about 40 call sites across `pipeline.ts`, `daily-search.ts`, `knowledge.ts`, 9 API routes, and 4 pages. If `store` builds the same types from columns, those callers do not change.
4. **The only raw SQL outside `store` is in 5 eval scripts.** `eval-judge.mjs`, `eval-writer.mjs` (3 lines), `search-eval/run.mjs`, `search-eval/gold-ranks.mjs` (id only), and `verify.mjs` each run `select doc from runs|applications`. Each becomes a call to a small read helper.
5. **The task model needs little from the documents.** It moves only the lifecycle out of them: run `status` and `error`, and the application's `resumeEdit` mark. `runs.status` is already a column. Warnings (#24) add one field. The run's content (`ranked`, `judged`, `applications`) and the application's content (`docs`, `claimCheck`, `ats`, `resumeVersions`) stay where they are in Step 3.

So the task model is additive. If a later step wants runs and applications in columns, that work is limited to the run and application sections of `store.ts` and those 5 scripts. That later step would be Step 4, where the writer changes what an application stores, or Step 5, where the funnel changes what a run keeps. The target shape is in [Later: runs and applications as rows](#later-runs-and-applications-as-rows). Step 3 does not need it.

## Name: `tasks`, not `jobs`

The issues say `jobs`, `job_events`, `/api/jobs/:id/events`, and `<JobProgress>`. In this app, "job" already means a job posting:

- A `jobs` table exists (`lib/db.ts:91`) and holds the postings, their embeddings, and verdicts.
- `app/api/jobs/[id]/verdict` already exists, so `/api/jobs/:id/events` would share a path with a posting id.
- `jobId` means a posting id throughout `lib/` and the UI.

So this design uses **task**: `tasks`, `task_events`, `/api/tasks/:id/events`, `<TaskProgress>`, and `useTask`. Everything else in the issues applies unchanged.

## Where it runs today

| Operation | Route | How it runs now | Limit |
| --- | --- | --- | --- |
| Search run | `POST /api/search` | NDJSON stream pulled from the `runSearch` generator. The stream's `cancel()` calls `events.return()`. | `maxDuration = 300` |
| Daily search | `lib/daily-search.ts` | The same generator, run to the end inside the `instrumentation.ts` scheduler | none |
| Paste a job | `POST /api/applications/paste` | NDJSON stream from `tailorPastedJob` | 300 |
| Write application | `POST /api/applications` | One blocking request | 120 |
| Improve / revise | `POST /api/applications/[id]/revise` | One blocking request, plus a `resumeEdit` mark that pages poll | 300 |
| ATS score | `POST /api/applications/[id]/ats` | One blocking request | 120 |
| Claim recheck | `POST /api/applications/[id]/check` | One blocking request | 120 |
| Resume upload | `POST /api/profile` | One blocking request | 180 |
| Document upload | `POST /api/knowledge/documents` | One blocking request | 300 |

What goes wrong:

- **Leaving the page cancels the work.** `search-workspace.tsx:75` aborts the fetch. `ReadableStream.cancel()` then returns the generator, and its `finally` (`pipeline.ts:398-405`) marks the run failed with "The browser left before the run finished." Paste fails the same way.
- **Model calls have no signal and no timeout.** `generateJson` (`lib/llm.ts:381`) and `web-search.ts:162` both set `maxRetries: 3`.
- **Progress is not stored.** Events exist only in the open response. A reload rebuilds state from the run document with `stateFromRun`, which shows a run still marked running as running with every stage done.
- **The resume edit lock is a timestamp.** `resumeEdit.startedAt` plus `EDIT_LIMIT_MS` (6 min) stands in for a lock, and a failed edit clears it in a `finally` that swallows its own error (`revise/route.ts:128`).

### What this Next.js version gives us

From `node_modules/next/dist/docs` for 16.4.2:

- **`after()`** (`04-functions/after.md`) runs a callback after the response, "for the platform's default or configured max duration of your route." Its examples are logging and analytics. The self-hosting guide says that on `SIGTERM` the server finishes `after()` callbacks before it exits, with a 10 to 30 s drain recommended. If a search ran inside `after()`, a 5-minute search would hold shutdown open. Its lifetime would also be tied to the request's `maxDuration`. Neither fits.
- **`maxDuration`** is a value that deployment platforms read from the build output. Under `next start` nothing enforces it. Provenfit ships as `next start` in Docker (`Dockerfile`), so the current 120 to 300 s limits are not real limits. Each task gets its own deadline instead.
- **Instrumentation `register()`** runs once at startup. The daily-search scheduler already runs a full search there, with no request involved, so detached work already works in this deployment.

**Decision.** A task runs as a promise owned by a process-wide runner, not as part of the request. The `POST` handler starts it and returns `202` at once. This is the same pattern the daily scheduler uses. `after()` is not used.

The runner keeps its registry on `globalThis`, as `lib/db.ts` already does for the pool. Route handlers, instrumentation, and hot reloads can each load their own copy of a module, and they must all see the same set of running tasks.

## Tables

```sql
create table if not exists tasks (
  id text primary key,                         -- newId()
  kind text not null check (kind in
    ('search', 'paste', 'write', 'revise', 'ats', 'check', 'resume', 'document')),
  -- What the task works on, and what it locks: 'search', 'knowledge', 'application:<id>', 'posting:<jobId>'.
  -- Null when tasks of this kind may run side by side (paste).
  subject text,
  status text not null default 'queued' check (status in
    ('queued', 'running', 'done', 'failed', 'cancelled')),
  input jsonb not null default '{}',           -- what the POST asked for, without file bytes
  result jsonb,                                -- { runId } | { applicationId } | { summary } ...
  error text,                                  -- the message the page shows when status = 'failed'
  owner text,                                  -- boot id of the process running it
  created_at timestamptz not null default now(),
  started_at timestamptz,
  heartbeat_at timestamptz,
  finished_at timestamptz,
  deadline_at timestamptz,                     -- set at start: started_at + the kind's budget
  cancel_requested_at timestamptz,
  last_seq int not null default 0              -- seq of the newest event, so a reader knows if it is behind
);
-- One live task per subject: a second Improve on the same application, or a second search, is refused with
-- the running task's id, and the page follows that task instead of starting another.
create unique index if not exists tasks_one_live_per_subject on tasks (subject)
  where status in ('queued', 'running') and subject is not null;
create index if not exists tasks_live on tasks (created_at) where status in ('queued', 'running');
create index if not exists tasks_subject on tasks (subject, created_at desc);

create table if not exists task_events (
  task_id text not null references tasks (id) on delete cascade,
  seq int not null,                            -- 1, 2, 3 ... per task, no gaps
  type text not null,
  payload jsonb not null default '{}',
  at timestamptz not null default now(),
  primary key (task_id, seq)
);

alter table llm_calls add column if not exists task_id text;
create index if not exists llm_calls_task on llm_calls (task_id);
alter table runs add column if not exists task_id text;
```

**Appending an event** is one statement that also bumps `last_seq` and wakes readers:

```sql
with next as (
  update tasks set last_seq = last_seq + 1 where id = $1 returning last_seq
)
insert into task_events (task_id, seq, type, payload)
select $1, last_seq, $2, $3 from next
returning seq;
-- then, same transaction:
select pg_notify('task_events', $1);
```

Each task writes its own events one at a time, so the row lock on `tasks` is never contended. A terminal event is written in the same transaction as the `status`, `result` or `error`, and `finished_at` update. A reader that sees `status = 'done'` will therefore always find the `done` event.

**Retention.** Rows in `tasks` stay. A daily cleanup deletes events of tasks that finished more than 30 days ago. A search writes about 40 to 60 events, and the largest is `ranked`, which holds 25 postings.

## Events

Every event is `{ seq, type, at, ...payload }`. The generic types are the same for every kind, and `<TaskProgress>` reads them:

| `type` | Payload | Meaning |
| --- | --- | --- |
| `started` | `{}` | The runner began the task. |
| `stage` | `{ stage, status: 'running' \| 'done' \| 'skipped' \| 'failed', detail }` | A named step moved. `stage` is kind-specific (search uses `StageId`, paste uses `read`, `review`, `write`). |
| `progress` | `{ done, total, unit }` | Optional count inside a stage, such as "3 of 6 reviewed". |
| `usage` | `{ purpose, model, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, webSearches, costUsd, latencyMs, ok }` | One model call finished. Emitted by `traceAttempt`, so running cost needs no polling (#27). |
| `retry` | `{ purpose, attempt, message }` | A model call failed and is being tried once more (#23). |
| `warning` | `{ code, message, step }` | A step failed, and the task went on with less (#24). See [Warnings](#warnings-replace-silent-catches). |
| `done` | `{ result }` | Terminal. Same value as `tasks.result`. |
| `failed` | `{ message, step }` | Terminal. `step` names the stage or model purpose that failed. |
| `cancelled` | `{ by: 'user' \| 'deadline' }` | Terminal. |

The domain events stay as they are and are stored under their own `type`. A search stores the current `PipelineEvent` members: `sources`, `memory`, `eligibility`, `closed`, `ranked`, `reranked`, `judging`, `judged`, `judge-failed`, `application`, and `write-failed`. The existing `runReducer` consumes them unchanged. `run` becomes the search task's first domain event, which carries the `runId`. The old `done` and `error` events become the generic terminal events.

Exactly one terminal event ends every task. Nothing is appended after it.

## The runner

`lib/tasks/` holds the whole runtime. It exposes one function to callers:

```ts
startTask(kind, { subject, input }, work: (task: TaskContext) => Promise<Result>): Promise<
  { taskId: string } | { conflict: string /* live task id on the same subject */ }
>
```

`TaskContext` is `{ id, signal, emit(type, payload), warn(code, message, step), stage(stage, status, detail) }`.

1. **Claim.** Insert the row as `queued`. If the partial unique index refuses it, return the id of the live task on that subject. The route answers `409 { taskId }`, and the page follows that task.
2. **Admit.** If fewer than `TASK_CONCURRENCY` tasks are `running` in this process (default 3), mark the task `running`, set `owner`, `started_at`, and `deadline_at`, and start it. Otherwise it waits as `queued`. When a task ends, the runner takes the oldest queued one with `for update skip locked`. That query already works with more than one worker, which #49 will need.
3. **Run detached.** `work(ctx)` is called without `await` in the request. The promise lives in the `globalThis` registry with its `AbortController`, and a 15 s interval updates `heartbeat_at`. The heartbeat also reads `cancel_requested_at` and checks the deadline.
4. **Context.** The runner runs `work` inside an `AsyncLocalStorage` scope that holds the `TaskContext`. Code deep in the call tree, such as `generateJson`, `traceAttempt`, the fetch helpers, and `fallible()`, reads `currentTask()` instead of taking a new parameter. That keeps the change out of the ~15 files that already pass `runId` along. Outside a task (evals, scripts, chat), `currentTask()` returns `undefined`, and behavior is as it is today.
5. **End.** On success, write `done` with the result. On a throw, write `failed` with `errorMessage(error)` and the stage or purpose it came from. If the signal aborted, write `cancelled`. Each terminal write is one transaction.

Plain `startTask` is all a route handler calls:

```ts
// app/api/search/route.ts after the change
export async function POST(request: Request) {
  const criteria = SearchCriteriaSchema.safeParse(await request.json().catch(() => null))
  if (!criteria.success) return Response.json({ error: "Check the search fields." }, { status: 400 })
  const started = await startSearch(criteria.data, "manual")
  return "conflict" in started
    ? Response.json({ taskId: started.conflict }, { status: 409 })
    : Response.json({ taskId: started.taskId }, { status: 202 })
}
```

`maxDuration` leaves every task route, since the request now lasts milliseconds.

### Concurrency limits

| Limit | Value | Why |
| --- | --- | --- |
| Live tasks per subject | 1 | One search at a time (subject `search`). The daily scheduler skips its turn when one is live. One resume-touching task per application (`application:<id>`) covers Improve, ATS, and recheck, which today race through `StaleApplication` and `EditRunning`. One knowledge write at a time (`knowledge`) covers resume and document upload. One write per posting (`posting:<jobId>`) stops a double click from writing two applications. |
| Running tasks per process | `TASK_CONCURRENCY`, default 3 | A search plus a paste plus an Improve can run together. More would compete for the provider's rate limit and for the local embedding model, which is CPU-bound. |
| Inside a search | `JUDGE_CONCURRENCY = 4`, unchanged | Already tuned. The first review still runs alone so the cache is warm. |

### Task deadlines

Each kind's budget is set at start as `deadline_at`. It replaces `maxDuration`. A passed deadline aborts with `cancelled { by: 'deadline' }` and the message "Stopped after N minutes at <stage>".

| Kind | Budget | Basis |
| --- | --- | --- |
| `search` | 15 min | The 300 s route limit is not enforced today, and runs with 6 reviews and writes take longer than 5 min. |
| `paste`, `write` | 6 min | 74 to 145 s per application measured (`writer-eval.jsonl`), plus headroom. |
| `revise` | 6 min | Matches today's `EDIT_LIMIT_MS`. |
| `ats`, `check` | 3 min | |
| `resume`, `document` | 6 min | |

## Cancel (#23)

- `POST /api/tasks/:id/cancel` sets `cancel_requested_at`. If this process owns the task, it also calls `controller.abort(new TaskCancelled())` right away. A task owned by another process sees the request on its next heartbeat, within 15 s. That case only arises after #49.
- **The task's signal reaches every model call.** `generateJson`, `web-search.ts`, and `chat.ts` (when run in a task) pass:

  ```ts
  abortSignal: AbortSignal.any([currentTask()?.signal, AbortSignal.timeout(routes[purpose].timeoutMs)].filter(Boolean))
  ```

  `timeoutMs` joins `Route` in `lib/ai.ts`, next to `maxOutputTokens`.
- **Retries become ours.** `maxRetries: 0` goes to the SDK, and `generateJson` retries once itself, only on a timeout, a 429, or a 5xx. It never retries after an abort from the task. Before the retry it emits `retry`. A call that still fails throws an error naming the step: "Writing the letter timed out after 90 s."
- **Postings and pages fetched in a task** (`lib/jobs/http.ts`, `liveness.ts`, `pasted.ts`) combine their existing `AbortSignal.timeout` with the task signal in the same way.
- **What a cancel keeps.** Work already saved stays saved. A cancelled search keeps its ranked and reviewed postings, and its run gets `status = 'cancelled'`, a new value next to `running`, `done`, and `failed`. A cancelled Improve leaves the resume as it was.

Initial per-purpose timeouts come from the measurements in #53: `write` 77 s max, `check-claims` 55 s max, `edit-resume` 29 s average. The PR that adds them sets each from this query and records the numbers in `lib/ai.ts`:

```sql
select purpose, count(*), percentile_cont(0.99) within group (order by latency_ms) as p99
from llm_calls where ok group by purpose order by purpose;
```

The rule is p99 × 1.5, rounded up to 15 s, with a 30 s floor. For example, `write` gets about 90 s, as #23 suggests.

## Following a task: `GET /api/tasks/:id/events?after=<seq>`

The response is NDJSON (`application/x-ndjson`), the same format `readNdjson` already parses.

1. The server reads `select * from task_events where task_id = $1 and seq > $after order by seq` and writes each row as one line.
2. If the task has reached a terminal status and the last line was its terminal event, the server closes the stream.
3. Otherwise the server waits. One process-wide `LISTEN task_events` connection fans notifications out to open streams, and on each notification the stream reads again from the last seq it sent. A 5 s fallback read covers a missed notification.
4. Every 15 s with nothing to send, the server writes `{"type":"ping"}`, so proxies keep the connection open. Pings have no `seq`.
5. After 5 minutes the server ends the stream without a terminal event, and the client reconnects. No connection stays open forever.
6. `request.signal` closes only the reader. It never touches the task.

The client loop in `useTask` handles every way a stream can end:

```
after = 0
loop:
  GET /api/tasks/:id/events?after=<after>
  for each line: if it has a seq, apply it and set after = seq
  if a terminal event arrived: stop
  stream ended without one (restart, proxy cut, 5-min rotation): wait 1 s, then 2 s, 4 s, up to 10 s; loop
  404: the task does not exist, so show "This task no longer exists"
```

This fixes #25 on the client side. A stream that ends without `done` no longer leaves the page "running", because the loop reconnects and either sees the task's terminal event or keeps following it.

Other endpoints:

| Endpoint | Returns |
| --- | --- |
| `GET /api/tasks/:id` | The task row: status, stage, result, error, timestamps |
| `GET /api/tasks?live=1` | Live tasks with kind, subject, current stage, and started time, for the sidebar indicator |
| `POST /api/tasks/:id/cancel` | `202`. The terminal `cancelled` event follows on the stream. |

Server-rendered pages read the live task for their subject, so the first paint already shows it running: `/search` looks for subject `search`, and `/applications/[id]` looks for `application:<id>`. The page passes the task id to the client, which follows from `after=0`. Replaying a whole search is 60 small rows, so the client rebuilds exact live state with `runReducer` instead of guessing it from the run document. `stateFromRun` then serves only finished runs. The `router.refresh()` freeze noted at `search-workspace.tsx:101` goes away, because a refresh no longer owns the stream.

## Each operation as a task

| Operation | `kind` | `subject` | `work` | `result` | Removed |
| --- | --- | --- | --- | --- | --- |
| Search run | `search` | `search` | Iterates `runSearch(criteria, trigger)` and appends each yielded event. Saves the run with `task_id`. | `{ runId }` | The NDJSON stream in `api/search`, the `finally` that says the browser left, and the abort in `search-workspace.tsx:71-75` |
| Daily search | `search` | `search` | Same as a manual search, started by the scheduler through `startTask`. The scheduler waits for the terminal status, then notifies as it does now. | `{ runId }` | The `for await` in `runDailySearch` |
| Paste a job | `paste` | null | `tailorPastedJob(input)`. File bytes are read in the request and passed in the closure, not stored. | `{ applicationId }` | The NDJSON stream in `api/applications/paste` |
| Write application | `write` | `posting:<jobId>` | `createApplication`, with a stage for each of: evidence, write, claim check, ATS score | `{ applicationId }` | The 409 "search is still running". See the note below. |
| Improve / revise | `revise` | `application:<id>` | `improveForAts` or `editResume`, with a stage per round and per PDF fit rung (`lib/pdf/fit.ts:113`). "Nothing to change" ends `done` with `{ changed: false, note }`. | `{ changed, note }` | `resumeEdit`, `EDIT_LIMIT_MS`, `editRunning`, `EditRunning`, the cleanup `finally`, and the polling in `application-view.tsx:622-636` (#26) |
| ATS score | `ats` | `application:<id>` | `scoreResume`, then `updateApplication` | `{}` | |
| Claim recheck | `check` | `application:<id>` | `checkClaims`, then `updateApplication` | `{}` | |
| Resume upload | `resume` | `knowledge` | `ingestResume`, with a stage per step: read, extract, facts, conflicts, embed | `{ summary }` | |
| Document upload | `document` | `knowledge` | `ingestDocument` | `{ summary }` | |

`DELETE .../revise` (undo) stays a plain request. It makes no model call, and its ATS rescore is enqueued as an `ats` task after the undo saves.

**Write application during a search.** Today the route refuses to write while the run is running, because both read and rewrite the whole run document. With tasks, the write saves `jobs.application_id` (already done by `store.setApplication`) and appends `application` to the *search* task's stream only if that task is still live. The run document gets the link at the run's next save, from `jobs.application_id`. Any posting can then be written at any time.

Chat (`/api/chat`) stays a request-bound stream. It is a conversation: closing the tab should stop it, and its answer is not a stored result.

## Warnings replace silent catches (#24)

A new helper `fallible(step, code, work)` in `lib/tasks` runs `work`. On a throw it emits `warning { code, message, step }` through `currentTask()`, logs it outside a task, and returns `undefined`. The 7 sites:

| Site | Code | Stored as | UI |
| --- | --- | --- | --- |
| `match.ts:260`, `match.ts:329` | `claims-unchecked` | `application.warnings['claims-unchecked']` | "Not claim-checked", with Retry (starts a `check` task) |
| `pipeline.ts:588`, `revise/route.ts:21` | `ats-missing` | `application.warnings['ats-missing']` | "No ATS score", with Retry (starts an `ats` task) |
| `pipeline.ts:426`, `pipeline.ts:463` | `requirements-missing` | task event; the posting has `requirements` null | "Reviewed without the requirement list" on the posting |
| `pipeline.ts:433-436` (paste score becomes 0) | `score-missing` | `application.warnings['score-missing']` | "Not scored", with Retry |
| `revise/route.ts:128` (edit cleanup) | none | none | The site goes away with `resumeEdit` |

`Application` gains `warnings?: Partial<Record<WarningCode, string>>`. The value is the error message. A later success of the same step deletes its key: `ats` clears `ats-missing`, and `check` clears `claims-unchecked`. This is one additive field in the document.

The other 5 `.catch(() => undefined)` sites (`liveness.ts:57`, `:96`, `pasted.ts:42`, `:172`, `:177`) cancel response bodies after the data was read. Nothing degrades when they fail, so they stay.

## Startup and heartbeat sweep (#25)

- **At startup**, `register()` in `instrumentation.ts` runs before the schedulers. It marks every `queued` or `running` task failed with "Provenfit restarted during this run". A queued task gets "Provenfit restarted before this started". One process owns all work today, so any live task at boot is an orphan. Queued tasks are not resumed, because their inputs may have included file bytes that were never stored, and a silent re-run would spend money the user did not see start.
- **Every 30 s**, the sweep marks a `running` task failed with the same reason when its `heartbeat_at` is more than 60 s old. That covers a wedged event loop, and later a dead worker (#49). When #49 lands, the startup rule narrows to tasks whose `owner` is this host's earlier boot.
- **Each failure is written as a `failed` event** as well as a row update, so an open page sees it through the normal stream.
- **Linked records follow.** A failed `search` task sets its run to `failed` with the same error. A one-time step in the same PR marks every legacy `runs` row with `status = 'running'` and no live task as failed, with "Provenfit restarted during this run". That repairs runs left running in the database before tasks existed.

## `<TaskProgress>` and `useTask` (#27)

```ts
const task = useTask(taskId, { reduce?: (state, event) => state, initial? })
// task: { status, stage, stages, startedAt, elapsedMs, tokens, costUsd, warnings, error, result, cancel() }
```

- `useTask` runs the reconnect loop above. It folds the generic events into `status`, the current `stage` and its `detail`, `stages` in order, summed `usage` as `tokens` and `costUsd`, `warnings`, `error`, and `result`. Kind-specific events go to `reduce`; search passes `runReducer`.
- `<TaskProgress task={task} />` renders the same pieces for every kind: the current stage line, the stage strip when a kind has more than one stage, elapsed time ticking from `startedAt`, running cost, warnings, the error on failure, and Cancel while live. The search page keeps its result list beside it. The paste box and the application page use it as is.
- **Sidebar indicator.** The app shell server-renders `GET /api/tasks?live=1`. On the client it polls every 3 s while the list is non-empty, and again on each navigation. Each entry links back to its subject: `/search?run=<runId>`, `/applications/<id>`, or `/profile`.
- Cost comes from `usage` events as they arrive. The after-the-fact trace (`/api/runs/[id]/trace`) gains `/api/tasks/[id]/trace`, which groups `llm_calls` by `task_id`.

## Implementation PRs

In order, one change each. Every PR builds the new path, moves one feature onto it, and deletes the old path in the same PR.

1. **Task runtime and sweep.** Adds the `tasks` and `task_events` tables, `lib/tasks` (`startTask`, `currentTask`, the event append, heartbeat, the cancel registry on `globalThis`, the `LISTEN` fan-out), and the startup and 30 s sweeps in `instrumentation.ts`. No feature uses it yet.
   *Check:* `npm test` gains `test/tasks.test.mjs` against the dev Postgres, using a test-only kind. It covers: start → events in order with no gaps → `done`; cancel aborts the signal and ends `cancelled`; a second start on the same subject returns the live id; a task row left `running` with an old heartbeat is failed by the sweep with "Provenfit restarted during this run".
2. **Model calls get a signal, a timeout, and one retry (#23).** Adds `timeoutMs` per purpose in `lib/ai.ts`, set from the p99 query. `generateJson`, `web-search.ts`, and `chat.ts` take `AbortSignal.any`, use `maxRetries: 0` with one retry of their own, emit `retry` and `usage`, and add `llm_calls.task_id`.
   *Check:* point the provider base URL at a local socket that accepts and never answers. A `write` call fails within its budget plus one retry, and the message names the step. The `llm_calls` row has `ok = false`.
3. **Search runs as a task (#21, #25).** Covers `POST /api/search` → 202, the daily scheduler through `startTask`, `GET /api/tasks/:id/events`, `useTask`, the first `<TaskProgress>`, the cancel button, and the legacy-run repair. It deletes the NDJSON response, the browser-left `finally`, and the unmount abort.
   *Check:* the #21 done-when: start a search, go to Applications, come back, and the same run is still progressing and finishes. Also: a second tab shows the same run live, and killing the server mid-run then restarting shows it failed with "Provenfit restarted during this run".
4. **Paste a job runs as a task.** Moves `api/applications/paste` and `paste-job.tsx` onto `useTask` and `<TaskProgress>`.
   *Check:* paste a link, navigate away and back, and the paste finishes and opens the application.
5. **Improve and revise run as a task (#26).** Removes `resumeEdit`, `EDIT_LIMIT_MS`, `editRunning`, `EditRunning`, and the polling. Adds a stage per round and per fit rung.
   *Check:* force `editResume` to throw. The application page shows the error. A reload during an Improve shows it still running, and a second Improve click follows the same task.
6. **Write application, ATS score, and claim recheck run as tasks (#22).** Also lifts the "search still running" 409.
   *Check:* each shows its current stage within 5 s of starting. Writing a posting while its search still runs succeeds, and the run lists the application.
7. **Resume and document upload run as tasks (#22).**
   *Check:* upload a resume, leave the page, and the facts appear when it ends. Every operation in #22 now shows a stage.
8. **Warnings (#24).** Adds `fallible()` at the 6 remaining sites, `Application.warnings`, and the warning chips with Retry.
   *Check:* force each failure in turn (claim check, ATS, requirements, paste score). Each leaves its visible warning, and Retry clears it.
9. **One progress component everywhere (#27).** Adds elapsed time and running cost in `<TaskProgress>`, the sidebar list of live tasks, and `/api/tasks/[id]/trace`.
   *Check:* the #27 done-when: the same component renders for search, paste, write, Improve, ATS, and upload, and the sidebar lists a running search after navigating away.

PR 1 blocks the rest. PR 2 can land before or after PR 3. PRs 4 to 7 depend only on PR 3 and can be reviewed in any order. PR 8 needs PRs 5 and 6, and PR 9 needs all of them.

## Later: runs and applications as rows

This is not part of Step 3. It is the shape the gate answer refers to, for Step 4 or 5 to take if they want it:

- `runs (id, created_at, task_id, trigger, status, error, criteria jsonb, titles text[], hidden_* int, opened_at)`, plus `run_postings (run_id, job_id, position, ranked jsonb, eligibility text, judgement jsonb, failure text, application_id)`. This ends the whole-document rewrite after every review batch (`pipeline.ts:496`), and "postings reviewed in this run" becomes a query.
- `applications (id, run_id, job_id, task_id, status, status_changed_at, archived_at, edited_at, created_at, revision, score, model, docs jsonb, evidence text[], claim_check jsonb, ats jsonb, warnings jsonb)`, plus `application_versions (application_id, n, resume jsonb, claim_check jsonb, instruction, note, edited_at)`.

`store.run`, `store.application`, and the rest keep returning `Run` and `Application`, so only `lib/store.ts` and the 5 eval scripts change.
