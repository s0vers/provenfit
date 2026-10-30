# Background tasks: table, events, cancel

Design for Step 3 of the rebuild plan (#53), issues #21 to #27. Nothing here is built yet. Line references are as of `d0f6055` on master.

## The gate answer

**Runs and applications can move off their JSON documents without the stored-data model changing everywhere. Step 3 goes ahead in this repo, and the fresh-repo option in #53 is not needed.**

The evidence:

1. **Only two tables hold a whole-record document.** `lib/db.ts` creates 14 tables. `runs.doc` and `applications.doc` are the only ones that store an entire record as one `jsonb`. The other `jsonb` columns each hold one value or one bounded part of a row:
   - `profile.profile` and `profile.preferences`
   - `jobs.posting`, `jobs.requirements`, `jobs.ats_terms` and `jobs.posting_check`
   - `chunk_events.before` and `chunk_events.after`
   - `sources.extracted`, `search_plan.plan`, `daily_search.criteria` and `chat_messages.content`

   Facts, fact history, postings, embeddings, model calls, boards and chat are already one row per thing.
2. **Nothing else reads those two documents.** The links to them are `jobs.last_run_id`, `jobs.application_id` and `llm_calls.run_id`. Each is a plain text id with no foreign key, and nothing joins through it into `doc`. The knowledge store, RAG, posting memory and the trace never open a run or an application document.
3. **All app code goes through `store`.** Every query on `runs` and `applications` is in `lib/store.ts`: `run`, `saveRun`, `runs`, `lastScheduledRun`, `scheduledRunsSince`, `markOpened`, `application`, `saveApplication`, `updateApplication` and `applications`. About 40 call sites use them, across `pipeline.ts`, `daily-search.ts`, `knowledge.ts`, 9 API routes and 4 pages. Each caller receives the TypeScript types `Run` and `Application` and never sees SQL. If `store` builds the same types from columns, those callers do not change.
4. **The only raw SQL outside `store` is in 5 eval scripts.** `eval-judge.mjs`, `eval-writer.mjs` (3 lines), `search-eval/run.mjs`, `search-eval/gold-ranks.mjs` (id only) and `verify.mjs` each run `select doc from runs|applications`. Each one can switch to a small read helper.
5. **The task model needs little from the documents.** It moves only the lifecycle out of them: the run's `status` and `error`, and the application's `resumeEdit` mark. `runs.status` is already a column. Warnings (#24) add one field. The run's content (`ranked`, `judged`, `applications`) and the application's content (`docs`, `claimCheck`, `ats`, `resumeVersions`) stay where they are during Step 3.

So the task model is additive. If a later step wants these records in columns, the work is limited to the run and application sections of `store.ts` and the 5 scripts. That step would be Step 4, where the writer changes what an application stores, or Step 5, where the funnel changes what a run keeps. The target shape is in [Later: runs and applications as rows](#later-runs-and-applications-as-rows). Step 3 does not need it.

## Name: `tasks`, not `jobs`

The issues say `jobs`, `job_events`, `/api/jobs/:id/events` and `<JobProgress>`. In this app, "job" already means a posting:

- A `jobs` table exists (`lib/db.ts:91`) and holds postings, embeddings and verdicts.
- `app/api/jobs/[id]/verdict` already exists.
- `jobId` means a posting id throughout `lib/` and the UI.

So this design uses **task**: `tasks`, `task_events`, `/api/tasks/:id/events`, `<TaskProgress>` and `useTask`. Everything else in the issues applies unchanged.

## Where it runs today

| Operation | Route | How it runs now | Limit |
| --- | --- | --- | --- |
| Search run | `POST /api/search` | An NDJSON stream pulled from the `runSearch` generator. The stream's `cancel()` calls `events.return()`. | `maxDuration = 300` |
| Daily search | `lib/daily-search.ts` | The same generator, run to the end inside the `instrumentation.ts` scheduler | none |
| Paste a job | `POST /api/applications/paste` | An NDJSON stream from `tailorPastedJob` | 300 |
| Write application | `POST /api/applications` | One blocking request | 120 |
| Improve / revise | `POST /api/applications/[id]/revise` | One blocking request, plus a `resumeEdit` mark that pages poll | 300 |
| Undo an edit | `DELETE /api/applications/[id]/revise` | One blocking request that rescores | default |
| ATS score | `POST /api/applications/[id]/ats` | One blocking request | 120 |
| Claim recheck | `POST /api/applications/[id]/check` | One blocking request | 120 |
| Resume upload | `POST /api/profile` | One blocking request | 180 |
| Document upload | `POST /api/knowledge/documents` | One blocking request | 300 |

What goes wrong:

- **Leaving the page kills the run.** `components/search/search-workspace.tsx:75` aborts the fetch. `ReadableStream.cancel()` then returns the generator, and its `finally` (`lib/pipeline.ts:404-412`) marks the run failed with "The browser left before the run finished." Paste fails the same way.
- **Model calls have no signal and no timeout.** `generateJson` (`lib/llm.ts:98`, the call at `:106`, `maxRetries: 3` at `:119`) has neither. `lib/jobs/web-search.ts:162` and `lib/chat.ts:576` set the same `maxRetries: 3`.
- **Progress is not stored.** Events exist only in the open response. A reload rebuilds state from the run document with `stateFromRun`, which shows a run still marked running as running with every stage done.
- **The resume edit lock is a timestamp.** `resumeEdit.startedAt` plus `EDIT_LIMIT_MS` (6 min) stands in for a lock. A failed edit clears it in a `finally` that swallows its own error (`revise/route.ts:120-128`), and `components/application-view.tsx:625` polls for it.

### What this Next.js version gives us

From `node_modules/next/dist/docs` for 16.4.2:

- **`after()`** (`04-functions/after.md`) runs a callback after the response, "for the platform's default or configured max duration of your route." The self-hosting guide says the server finishes `after()` callbacks on `SIGTERM` before it exits, with a recommended drain of 10 to 30 s. A 5-minute search inside `after()` would hold shutdown open, and its lifetime would be tied to the request.
- **`maxDuration`** is a value that deployment platforms read from the build output. Nothing enforces it under `next start`, which is how Provenfit ships (`Dockerfile`). The 120 to 300 s limits in the table above are not real limits.
- **Instrumentation `register()`** runs once at startup. The daily-search scheduler already runs a full search there with no request, so detached work already works in this deployment.

**Decision.** A task runs as a promise owned by a process-wide runner, not by the request. The `POST` handler starts it and returns `202` at once, the same way the daily scheduler works. `after()` is not used.

Everything the runner keeps in memory lives on `globalThis`, as `lib/db.ts` already does for its pool. That covers the registry of running tasks, each task's `AbortController`, and the `AsyncLocalStorage` instance. Route handlers, instrumentation and hot reloads can each load their own copy of a module. With per-module state, a hot reload would make `currentTask()` return `undefined` in the middle of a task.

## Tables

```sql
create table if not exists tasks (
  id text primary key,                         -- newId()
  kind text not null,                          -- 'search' | 'paste' | 'write' | 'revise' | 'undo' | 'ats' | 'check' | 'resume' | 'document'; TypeScript checks it
  -- What the task works on, and what it locks: 'search', 'knowledge', 'application:<id>', 'posting:<jobId>', 'paste:<hash>'.
  subject text not null,
  status text not null default 'running' check (status in ('running', 'done', 'failed', 'cancelled')),
  input jsonb not null default '{}',           -- what the POST asked for, without file bytes
  result jsonb,                                -- { runId } | { applicationId } | { summary } ...
  error text,                                  -- the message the page shows when status = 'failed'
  created_at timestamptz not null default now(),
  heartbeat_at timestamptz not null default now(),
  finished_at timestamptz,
  deadline_at timestamptz not null,            -- created_at + the kind's budget
  cancel_requested_at timestamptz
);
-- One live task per subject. A second Improve on the same application, or a second search, is refused with
-- the live task's id, and the page follows that task instead.
create unique index if not exists tasks_one_live_per_subject on tasks (subject) where status = 'running';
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

`kind` has no check constraint. The TypeScript union is the list, so adding a kind needs no migration, and a test can use its own kind.

There is no `queued` status. Only the process that created a task holds its `work` closure and any uploaded bytes, so another process could never pick up a waiting task from the database. A task starts running when its row is inserted. For one user, the per-subject index is enough of a concurrency bound.

**Appending an event.** The runner keeps one promise chain per task and sends that task's appends through it in order. Parallel review calls emit `usage` events at the same moment, and the chain keeps them from racing for the same `seq`. The insert also refuses anything after the terminal event:

```sql
insert into task_events (task_id, seq, type, payload)
select $1, coalesce((select max(seq) from task_events where task_id = $1), 0) + 1, $2, $3
where exists (select 1 from tasks where id = $1 and status = 'running')
returning seq;
```

**Ending a task.** One transaction does two things through the same chain. It appends the terminal event, then runs `update tasks set status = $2, result = $3, error = $4, finished_at = now() where id = $1 and status = 'running'`. A reader that sees `status = 'done'` will therefore always find the `done` event. Once the status has changed, the guard above drops any late append.

**Retention.** Rows in `tasks` stay. A cleanup that runs at startup deletes events of tasks that finished more than 30 days ago. A search writes about 40 to 60 events. The largest is `ranked`, which holds the shortlisted postings.

## Events

Every event is `{ seq, type, at, ...payload }`. The generic types are the same for every kind, and `<TaskProgress>` reads them:

| `type` | Payload | Meaning |
| --- | --- | --- |
| `started` | `{ kind }` | The runner began the task. `kind` picks the stage strip in `<TaskProgress>`. |
| `stage` | `{ stage, status: 'running' \| 'done' \| 'skipped' \| 'failed', detail }` | A named step moved. `stage` depends on the kind: search uses `StageId`, paste uses `read`, `review` and `write`. |
| `progress` | `{ done, total, unit }` | An optional count inside a stage, such as "3 of 6 reviewed". |
| `usage` | `{ purpose, model, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, webSearches, costUsd, latencyMs, ok }` | One model call finished. `traceAttempt` emits it, so the running cost needs no polling (#27). |
| `retry` | `{ purpose, attempt, message }` | A model call failed and is being tried once more (#23). |
| `warning` | `{ code, message, step }` | A step failed and the task went on with less (#24). |
| `done` | `{ result }` | Terminal. The same value as `tasks.result`. |
| `failed` | `{ message, step }` | Terminal. `step` names the stage or model purpose that failed. |
| `cancelled` | `{ by: 'user' \| 'deadline' }` | Terminal. |

The search's own events keep their current shape and are stored under their own `type`. These are the existing `PipelineEvent` members: `sources`, `memory`, `eligibility`, `closed`, `ranked`, `reranked`, `judging`, `judged`, `judge-failed` and, until a search stopped writing applications, `application` and `write-failed`. The existing `runReducer` consumes them unchanged. `run`, which carries the `runId` and the `criteria`, becomes the search task's first event of its own, so a page that replays the task knows the threshold without the run document. The search's `stage` events go through `task.stage`, so the fold keeps them in `stages`, and `runFromTask` (`lib/run-state.ts`) lays those over what `runReducer` built. The old `done` and `error` become the generic terminal events.

Exactly one terminal event ends every task.

## The runner

`lib/tasks/` holds the runtime. It exposes:

```ts
startTask(kind, { subject, input }, work: (task: TaskContext) => Promise<Result>): Promise<
  { taskId: string } | { conflict: string /* live task id on the same subject */ }
>
shared<T>(work: () => T): T   // runs work outside any task: no signal, no events
```

`TaskContext` is `{ id, signal, emit(type, payload), warn(code, message, step), stage(stage, status, detail) }`.

1. **Claim.** `startTask` inserts the row with `status = 'running'`. If the partial unique index refuses the insert, it returns the live task's id. The route answers `409 { taskId }`, and the page follows that task.
2. **Run detached.** The handler calls `work(ctx)` and does not await it. The promise and its `AbortController` go into the `globalThis` registry. A 15 s interval updates `heartbeat_at`, reads `cancel_requested_at`, and checks `deadline_at`.
3. **Context.** `work` runs inside an `AsyncLocalStorage` scope that holds the `TaskContext`. Code deep in the call tree reads `currentTask()` instead of taking a new parameter. That includes `generateJson`, `traceAttempt`, the fetch helpers and `fallible()`, and it keeps the change out of the ~15 files that already pass `runId` along. Outside a task, in evals, scripts and chat, `currentTask()` returns `undefined` and code behaves as it does today.
4. **End.** A task that returns writes `done`. A task that throws writes `failed` with `errorMessage(error)` and the stage or purpose that failed. A task whose signal aborted writes `cancelled`.

### Shared work runs outside the task

Some work is started by one task but shared by the whole process, through a promise stored on `globalThis` or in a module-level map. If that work picked up the starting task's signal, cancelling one search would break it for every caller:

| Shared work | Started from | What a task signal would break |
| --- | --- | --- |
| `refreshBoards` (`lib/jobs/ats.ts:336`), via `companyPostings` (`:483`) | A search's `companies` source | `getJson` aborts, and `failBoard` (`:308`, called at `:362`) records each board as failed. A failed board is not read again for 7 days. |
| `seedBoards` (`lib/jobs/ats.ts:251`) | The same | The seeding stops halfway for every caller. |
| `supportCache` (`lib/ats.ts:107-148`) | ATS scoring in any task | A rejected promise is cached for every other task until it is deleted. |
| The embedder load (`lib/embeddings.ts:30`) | Any task that embeds | The model download, about 130 MB, is aborted for everyone. |

Each of these runs inside `shared(() => ...)`, which is `AsyncLocalStorage.exit`. Its fetches and model calls get no task signal and add no `usage` events. Its model calls still go to `llm_calls`, without a `task_id`. The task that is waiting on the shared work can still stop early. Its own `await` races the shared promise against its signal, as `companyPostings` already races `refreshBoards` against a delay.

Code review enforces the rule in PR 1 and later: any promise stored beyond one task's lifetime is created inside `shared()`.

### Route handlers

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

`maxDuration` comes off every task route, since the request now lasts milliseconds.

### Concurrency

| Limit | Value | Why |
| --- | --- | --- |
| Live tasks per subject | 1 | See the subjects list below. |
| Inside a search | `JUDGE_CONCURRENCY = 4`, unchanged | Already tuned. The first review still runs alone, so it writes the cache the others read. |
| Writes and reviews in one process | `MODEL_SLOTS = 4` | See the model slots below. |

The per-subject lock covers each long operation:

- **Search** (`search`): one at a time. The daily scheduler skips its turn when one is live.
- **Resume changes** (`application:<id>`): Improve, Undo, ATS score and claim recheck. Today they race through `StaleApplication` and `EditRunning`.
- **Knowledge writes** (`knowledge`): resume and document upload.
- **Writing an application** (`posting:<jobId>`): a double click cannot write two applications for one posting.
- **Paste** (`paste:<hash>`): the hash is of the link, the text or the file bytes. A double click on one posting starts one task.

**Model slots.** Writes and reviews share one semaphore, `withModelSlot` in `lib/match/slots.ts`. A search's reviews, a review started from the list, Write, paste and the application page's fit review each take a slot, so at most four run at once in a process. Searches no longer write, and Write starts one task per posting, so before this nothing stopped ten Write clicks from running ten writes in parallel.

- **Why 4.** It is the review concurrency searches were tuned at against provider rate limits, so a search on its own runs as before. It also protects the database pool's 10 connections. Each write or review searches the facts once per requirement, and the runner's heartbeats and events need connections too. JobNavigator drained its pool with 80 concurrent scorings.
- **Taken before the database.** Write and paste take the slot before their first query, so a task waiting for a slot holds no connection. `judge` and `writeApplication` take one too, so evals and other callers are bounded the same way.
- **Nesting.** Work that already holds a slot runs straight away. A paste's review and write run inside the paste's slot, and a write inside a search or paste cannot wait on itself.
- **Order and cancel.** A freed slot goes to the longest waiter. A cancel ends the wait at once. A cancel also frees a held slot at once, even when the work ignores its signal.
- **Not bounded.** Improve, resume edits and the claim check are not writes or reviews, so they take no slot. The slots are per process, so Docker and `npm run dev` on one database each get four.

### Task deadlines

Each kind's budget is stored as `deadline_at` when the task starts, and replaces `maxDuration`. When the deadline passes, the task aborts with `cancelled { by: 'deadline' }` and the message "Stopped after N minutes at <stage>".

| Kind | Budget | Basis |
| --- | --- | --- |
| `search` | 15 min | Nothing enforces the 300 s route limit today, and runs with 6 reviews plus writing take longer than 5 min. |
| `paste`, `write` | 6 min | One application took 74 to 145 s, measured (`writer-eval.jsonl`). |
| `revise` | 6 min | Matches today's `EDIT_LIMIT_MS`. |
| `undo`, `ats`, `check` | 3 min | |
| `resume`, `document` | 6 min | |

## Cancel (#23)

- **The cancel request.** `POST /api/tasks/:id/cancel` sets `cancel_requested_at`. If this process runs the task, it also calls `controller.abort(new TaskCancelled())` at once. Otherwise the owning process sees the column on its next heartbeat, within 15 s. Docker and `npm run dev` can share one database, so the other process can be the owner.
- **The task's signal reaches every model call.** `generateJson`, `web-search.ts` and `chat.ts` (when it runs in a task) pass this to the SDK:

  ```ts
  abortSignal: AbortSignal.any([currentTask()?.signal, AbortSignal.timeout(routes[purpose].timeoutMs)].filter(Boolean))
  ```

  `timeoutMs` joins `Route` in `lib/ai.ts`, next to `maxOutputTokens`.
- **Retries happen in our code.** The SDK gets `maxRetries: 0`, and `generateJson` retries once itself. It retries only after a timeout, a 429 or a 5xx, and never after the task's own abort. It emits `retry` before trying again. After a 429 or 5xx it first waits as `retry-after` asks, up to 10 s, or about 2 s when the header is missing; a cancel ends the wait at once. A timeout retries without waiting. A call that still fails throws a message that names the step, such as "Writing the letter timed out after 90 s."
- **Fetches inside a task** in `lib/jobs/http.ts`, `liveness.ts` and `link-ladder.ts` (where the paste's fetches now live) combine their existing `AbortSignal.timeout` with the task signal through `withTask()`. Shared work, as described above, has no task, so it keeps the timeout alone.
- **Chat** passes its request's signal too. Its timeout is an idle timeout: each streamed part restarts it, so only a silent provider stops a long answer. A round that already streamed text is not tried again, since the text is on screen.
- **What a cancel keeps.** Work already saved stays saved. A cancelled search keeps its ranked and reviewed postings, and its run gets `status = 'cancelled'`, a new value next to `running`, `done` and `failed`. A cancelled Improve leaves the resume as it was.

The initial per-purpose timeouts start from the measurements in #53: `write` had a 77 s max, `check-claims` a 55 s max, and `edit-resume` averaged 29 s. The PR that adds them takes each value from this query and records the numbers in `lib/ai.ts`. The rule is p99 × 1.5, rounded up to 15 s, with a 30 s floor. That gives `write` about 90 s, as #23 suggests.

```sql
select purpose, count(*), percentile_cont(0.99) within group (order by latency_ms) as p99
from llm_calls where ok group by purpose order by purpose;
```

## Following a task: `GET /api/tasks/:id/events?after=<seq>`

The response is NDJSON (`application/x-ndjson`), the format `readNdjson` already parses.

1. The server reads `select * from task_events where task_id = $1 and seq > $after order by seq` and writes each row as a line.
2. If the last line it sent is a terminal event, it closes the stream.
3. Otherwise it reads again every 750 ms, starting after the last seq it sent. One user with a few open tabs makes at most a few small indexed queries a second, so no `LISTEN` connection is needed.
4. On each read it also checks the task row. A `running` task whose `heartbeat_at` is more than 45 s old has lost its process. The server fails it, as described in [Orphaned tasks](#orphaned-tasks-25), and streams the `failed` event.
5. After 15 s with nothing to send, it writes `{"type":"ping"}` so proxies keep the connection open. A ping has no `seq`.
6. `request.signal` closes only the reader. It never touches the task.
7. If the row has ended but its events were pruned (30 days after it finished), the stream sends one terminal event built from the row, and closes.

The client loop in `useTask`:

```
after = 0
loop:
  GET /api/tasks/:id/events?after=<after>
  for each line with a seq: apply it, after = seq
  terminal event arrived: stop
  stream ended without one (restart, proxy cut): wait 1 s, then 2, 4, up to 10 s; loop
  404: show "This task no longer exists"
```

This is the client half of #25. A stream that ends without `done` no longer leaves the page "running". The loop reconnects and either keeps following the task or sees its terminal event.

Other endpoints:

| Endpoint | Returns |
| --- | --- |
| `GET /api/tasks/:id` | The task row: status, result, error and timestamps. It runs the same stale-heartbeat check. |
| `GET /api/tasks?live=1` | Live tasks with id, kind, subject, the latest stage and its detail, start time, and `runId` and `applicationId` for the entry's link, for the sidebar indicator. It fails orphans first, so a dead process's task is not listed. Without `live=1` it answers 400. |
| `POST /api/tasks/:id/cancel` | `202 { status }`. The `cancelled` event follows on the stream. |

A missing task answers 404 on all three task routes and on the stream.

**Pages.** A server-rendered page reads the live task for its subject, so the first paint already shows it running: `/search` reads `search`, and `/applications/[id]` reads `application:<id>`. `liveTask(subject)` in `lib/tasks` applies the orphan rule first, so a dead process's task is failed, with its run, before the page reads anything else. The page passes the task id to the client, which follows from `after=0`. `/search` follows the live search unless `?run=` names a different run. Replaying a whole search is about 30 to 60 small rows, and `runReducer` rebuilds the exact live state from them instead of guessing it from the run document. `stateFromRun` then serves only finished runs. The `router.refresh()` freeze noted at `search-workspace.tsx:101` is gone, because a refresh no longer owns the stream. A refresh during a search can remount the workspace, and the new one follows the task again from the start. Verdicts and written applications the page adds itself are kept as actions folded over the run's state. The "Application written" toast is gone: a replay would raise it again for every application already written.

## Each operation as a task

| Operation | `kind` | `subject` | What the task does | `result` |
| --- | --- | --- | --- | --- |
| Search run | `search` | `search` | Iterates `runSearch(criteria, trigger)`, appends each yielded event, and saves the run with `task_id`. | `{ runId }` |
| Daily search | `search` | `search` | The same, started by the scheduler through `startTask`. The scheduler waits for the terminal status, then notifies as it does now. When a search is already live, it skips its turn. | `{ runId }` |
| Paste a job | `paste` | `paste:<hash>` | Runs `tailorPastedJob(input)`. The request reads the file bytes and passes them in the closure; they are not stored. | `{ applicationId }` |
| Write application | `write` | `posting:<jobId>` | Runs `createApplication` (`startWrite` in `lib/pipeline.ts`), then adds the application to the run. Stages: `evidence`, `draft`, `check`, `fix` when the check flagged claims, and `score` with `fit`. | `{ applicationId }` |
| Improve / revise | `revise` | `application:<id>` | Runs `improveForAts` or `editResume`. Improve has `score` and `fit` for the baseline, then `round-1` to `round-3`, each with its own `check`, `fix` and `score`; a rejected round ends `failed` with the reason, and the task goes on. A plain revise has `edit`, `check` and `score`. "Nothing to change" ends `done` with `{ changed: false, note }`, and the page shows the note. | `{ changed, note }` |
| Undo an edit | `undo` | `application:<id>` | Restores the last version, then rescores it. With no version left it fails with "There is no edit to undo." | `{}` |
| ATS score | `ats` | `application:<id>` | Runs `scoreResume`, then `updateApplication`. Stages: `score` and `fit`. | `{}` |
| Claim recheck | `check` | `application:<id>` | Runs `checkClaims`, then `updateApplication`. Stage: `check`. | `{}` |
| Resume upload | `resume` | `knowledge` | Runs `ingestResume`, with a stage per step: read, extract, facts, embed, conflicts. The facts are embedded as they are saved, before the conflict check. A file read before skips extract. | `{ summary }` |
| Document upload | `document` | `knowledge` | Runs `ingestDocument`, with a stage per step: read, extract, embed, facts, conflicts. Each fact is embedded first, to find the near-duplicates it skips. | `{ summary }` |

The application tasks start in `lib/application-tasks.ts`, and their stages are emitted where the work happens, through `currentTask()`: `fit` in `renderFitted`, `score` in `lib/ats.ts`, `evidence`, `draft`, `check` and `fix` in `lib/match.ts`. So a paste or a Write on a match shows the same lines (a search no longer writes applications); the search's stage strip keeps only its own `StageId`s. The write's model stage is `draft`, not `write`, because paste already names its own outer stage `write`.

The routes check only that the application or posting exists, then start the task. A missing resume, or an Undo with nothing to undo, fails as the task. That way an Undo during an edit always answers 409 with the edit's id instead of a reason of its own. A 409 carries only `taskId`, so a page that follows another tab's task does not know its kind; it disables every action on the application and shows the task's own stage line.

What each move deletes:

- **Search:** the NDJSON response in `api/search`, the browser-left `finally`, and the unmount abort at `search-workspace.tsx:71-75`.
- **Daily search:** the `for await` in `runDailySearch`.
- **Paste:** the NDJSON response in `api/applications/paste`.
- **Improve and Undo:** `resumeEdit`, `EDIT_LIMIT_MS`, `editRunning`, `EditRunning`, the cleanup `finally`, and the polling at `application-view.tsx:625` (#26). Undo now takes the same lock as Improve, ATS and recheck, so it can no longer run in the middle of an edit.

**Writing an application during a search stays refused through Step 3.** `store.saveRun` (`lib/store.ts:493-498`) overwrites the whole document from the pipeline's copy in memory. The write route reads the run, adds its entry and saves it again (`app/api/applications/route.ts:42-44`). If the write were allowed while the search runs, the pipeline's next save would erase the new entry. Nothing copies `jobs.application_id` back into `run.applications`. So the 409 at `app/api/applications/route.ts:31` stays. It now answers with the live search task's id, so the page can say when to try again. Lifting it belongs with `run_postings` in [Later](#later-runs-and-applications-as-rows), where each posting is its own row.

Chat (`/api/chat`) stays a stream bound to its request. It is a conversation: closing the tab should stop it, and its answer is not a stored result.

## Warnings replace silent catches (#24)

A helper `fallible(step, code, work, into?)` in `lib/tasks` runs `work`. On a throw it emits `warning { code, message, step }` through `currentTask()`, logs the failure when there is no task, and returns `undefined`. A cancel still throws. With `into`, a warnings record, it also keeps the message there under `code`, and deletes the code when `work` succeeds. The sites:

| Site | Code | Stored as | UI |
| --- | --- | --- | --- |
| `checkedClaims` in `lib/match.ts` (writing and an instruction edit) | `claims-unchecked` | `application.warnings['claims-unchecked']` | "Not claim-checked", with Retry (a `check` task) |
| The recheck in `fixClaims` | `claims-unchecked` | The task event only: the check before the fix stands. | The fix stage says "The recheck could not run". |
| `createApplication` in `lib/pipeline.ts`, `rescore` in `lib/application-tasks.ts` (revise and undo) | `ats-missing` | `application.warnings['ats-missing']` | "No ATS score", with Retry (an `ats` task) |
| The requirement prefetch in `reviewShortlist` and `tailorPastedJob` | `requirements-missing` | The task event | The task's warnings |
| `gatherEvidence` in `lib/match.ts`, where a review or a draft goes on without the list | `requirements-missing` | `judgement.warnings` and `application.warnings`. The posting's `requirements` stays null. | "Reviewed without the requirement list" in the match sheet and on the application, with no Retry |
| A paste's review in `tailorPastedJob` (the score becomes 0) | `score-missing` | `application.warnings['score-missing']` | "Not scored", with Retry (a `score` task) |
| `revise/route.ts:128` (edit cleanup) | none | none | The site went away with `resumeEdit`. |

`Application` and `Judgement` gain `warnings?: Partial<Record<WarningCode, string>>`, where each value is the error message. When the same step later succeeds, it deletes its key: `ats` clears `ats-missing`, `check` clears `claims-unchecked`, and `score` clears `score-missing`. Revise and Undo clear `claims-unchecked` when they keep a check, and `ats-missing` when they keep a score. A retry that fails leaves the warning. The `score` task kind is new: it runs `judge` again on the application's posting and saves its score.

`<TaskProgress>` shows a running task's warnings as chips, each code once. The application page shows its stored warnings as chips with Retry above the tabs. The ATS card still scores an unscored resume when the Tailored resume tab opens, which also clears `ats-missing`.

The other `.catch(() => undefined)` sites stay: the body cancels in `lib/jobs/liveness.ts` and `lib/jobs/link-ladder.ts` run after the data was read, and the browser cleanup in `lib/jobs/render.ts` runs after the page was, so nothing degrades when they fail. One degrades quietly and stays for now. `fixClaims` keeps the unfixed documents when the correction call fails, and its stage already says so.

## Orphaned tasks (#25)

A running task updates `heartbeat_at` every 15 s. A task whose heartbeat is more than 45 s old has lost its process. Docker and `npm run dev` can share one database, so a live heartbeat from another process must never count as an orphan.

- **At startup**, `register()` in `instrumentation.ts` fails every `running` task with a stale heartbeat, using the reason "Provenfit restarted during this run". It runs again once, 60 s later. A task the dying process last heartbeated less than 45 s before the restart becomes stale by then. Both checks run before the daily scheduler's first check, which comes at 60 s.
- **On read**, `GET /api/tasks/:id` and the events stream apply the same rule to the task they serve. An open page sees the failure within 45 s even without a restart, for example after a wedged event loop.
- **In the worker** (#49), the same check runs over the whole table every 30 s, so a task whose process died fails even when no page is open.
- **Each failure** writes the `failed` event and the row update in one transaction, so an open page sees it through the normal stream.
- **Linked records follow.** A failed `search` task sets its run to `failed` with the same error, and a cancelled one sets it to `cancelled`. The task's end does it in the same transaction, for any run whose `task_id` is the task and whose status is still `running`. A run saved inside a task records that task's id. Once the task has ended, `saveRun` refuses that task's late saves, so work that ignored a cancel cannot set the run back to `running`; a save from outside the task, such as writing an application later, still lands. The repair of legacy `runs` rows still marked `running` with no task runs at startup next to the orphan check: they are marked failed with "Provenfit restarted during this run". It is idempotent. The search eval runs `runSearch` outside a task, and its next save puts its own status back.

## The worker (#49)

The board refresh and the daily search run in a separate Node process, `scripts/worker.mjs` (`npm run worker`). It is a script, not a `worker/` package, because it imports the app's own `lib/` through `scripts/ts-register.mjs`, as the evals and tests do: no second build, no second copy of the code. Docker runs it as the `worker` service from the app's image, with its own healthcheck and restart policy.

- **One owner per job.** `scheduleOwned` (`lib/schedule.ts`) holds a session-level Postgres advisory lock per job, `pg_try_advisory_lock(LOCK_SPACE, hashtext(name))`, on a connection of its own outside the pool. Only the holder runs the job's timers. Every other process asks again each minute. When the owner exits or loses its connection, Postgres frees the lock, and the next ask takes the job over and runs it after its usual first delay (30 s for the refresh, 60 s for the daily search). Two web processes, or Docker next to `npm run dev` on one database, never run a job twice.
- **Who schedules.** `startSchedules(role)` starts both jobs. The worker always does. The web app does unless `SCHEDULER=worker`, which compose sets on the `app` service. Without it, a plain `npm run dev` runs both jobs in-process as before. The lock is what keeps one owner; the variable only keeps the web app from asking.
- **Tasks across processes.** Nothing new was needed. A daily search the worker starts is a `tasks` row like any other: the sidebar's `liveTasks()` lists it, Find jobs and `/api/tasks/:id/events` follow it from the stored events, and Cancel sets `cancel_requested_at`, which the worker's heartbeat reads within 15 s. If the worker dies mid-search, its heartbeat stops and the orphan rule fails the task within 45 s.
- **What stays in the web app.** Manual searches, pastes, writes, revisions and uploads. A search's `companies` source still reads boards itself when fewer than 500 have been read, so the first search is not empty.
- **Language.** Node, as #49 decided: the work is network- and model-bound.

## `<TaskProgress>` and `useTask` (#27)

```ts
const task = useTask(taskId, { reduce?: (state, event) => state, initial? })
// task: { status, kind, stage, stages, startedAt, endedAt, elapsedMs, tokens, costUsd, warnings, error, result, seq, state, cancel() }
```

`state` is what `reduce` built from `initial`. `taskId` may be null, for a page with nothing running yet, and then `status` is `idle`. A 404 sets `status` to `missing` with the error "This task no longer exists." The fold (`foldTask`) and the reconnect loop (`followTask`) are plain functions in `lib/task-state.ts`, so node tests cover them without a DOM; the hook in `hooks/use-task.ts` only wires them to React. The fold skips any event at or before `seq`, so a repeat changes nothing. `elapsedMs` runs from `startedAt` to `endedAt`, the terminal event's time; while the task runs, the hook ticks it once a second against the clock (`elapsed()` in `lib/task-state.ts`).

- **`useTask`** runs the reconnect loop above. It folds the generic events into `status`, the current `stage` and its detail, `stages` in order, summed `usage` as `tokens` and `costUsd`, `warnings`, `error` and `result`. It hands the kind's own events to `reduce`. Search passes `runReducer`.
- **`<TaskProgress task={task} />`** renders the same pieces for every kind:
  - the current stage line, and a stage strip when the kind has more than one stage
  - elapsed time
  - the running cost
  - warnings
  - the error, if the task failed
  - Cancel, while the task runs

  One line while the task runs: the stage's detail, then elapsed time as `m:ss` and the cost in dollars, then Cancel. The full token count is on hover. A failed task's error wraps instead of truncating. The strip shows the stages in `stagePlans` (`lib/task-view.ts`) for the task's `kind`, which the `started` event carries, so no page passes it: search, paste, write and both uploads have one; Improve, Undo, ATS, the claim check and the score show the line alone, since their steps are one or depend on the input. A planned stage still marked running once a later one moved is shown done, as uploads mark only the step they start, and one never reached is shown skipped. Stages outside the plan, such as the writer's inside a paste, show on the line only. A finished task's component disappears; the page shows the result.

  The search page uses it as every other page does. `PipelineProgress` lost its stage strip and keeps only the source counts, below `<TaskProgress>` while the search runs and alone, with "Finished.", once it is done. One stage display, not two.
- **The sidebar indicator.** The root layout renders `liveTasks()` on the server, inside its own `<Suspense>` after `connection()`, so no page waits on it and a missing database leaves the list empty instead of breaking the shell. The client (`components/live-task-list.tsx`) reads `GET /api/tasks?live=1` again on each navigation, and every 3 s while the list is non-empty. The entries sit at the foot of the sidebar, a spinner and the kind's name each, with the current stage as the tooltip. `taskHref` (`lib/task-view.ts`) picks each link: `search` goes to `/search?run=<runId>`, `application:<id>` to `/applications/<id>`, `knowledge` to `/profile`, and `paste:<hash>` to `/applications`, which follows the newest live paste. A write on `posting:<jobId>` goes to its application once one exists, and to the search run in its input until then.
- **Cost after the fact.** `/api/runs/[id]/trace` gains a sibling, `/api/tasks/[id]/trace`, which groups `llm_calls` by `task_id` in the same shape (`trace()` in `lib/trace.ts`). It answers 404 for a missing task. The search page keeps the run trace: a run's calls include the applications written from it later, and runs from before tasks have no `task_id`. No page shows a task trace yet; the running cost in `<TaskProgress>` covers a task while it runs.

## Implementation PRs

These go in order, one change each. Each PR builds the new path, moves one feature onto it, and deletes the old path in the same PR.

1. **Task runtime.** The `tasks` and `task_events` tables, and `lib/tasks`: `startTask`, `currentTask`, `shared`, the per-task append chain, heartbeat, deadline, cancel, and the `globalThis` registry with the `AsyncLocalStorage` instance on it. Adds the startup orphan check, and wraps `refreshBoards`, `seedBoards`, `supportCache` and the embedder load in `shared()`. No feature uses tasks yet.
   *Check:* `test/tasks.test.mjs`. It runs against its own database (`provenfit_test`, created if missing, with `DATABASE_URL` set before `lib/db` loads), so the orphan check never touches real tasks. It uses its own `test` kind and covers:
   - start → events in order with no gaps → `done`
   - an append after the terminal event is dropped
   - cancel aborts the signal and ends `cancelled`
   - a second start on the same subject returns the live id
   - work inside `shared()` sees no signal and survives the cancel
   - a `running` row with a 2-minute-old heartbeat is failed by the startup check with "Provenfit restarted during this run", while a fresh one is left alone
2. **Model calls get a signal, a timeout and one retry (#23).** Adds `timeoutMs` per purpose in `lib/ai.ts`, set from the p99 query. `generateJson`, `web-search.ts` and `chat.ts` take `AbortSignal.any`, use `maxRetries: 0` and retry once themselves. They emit `retry` and `usage`, and `llm_calls` gets `task_id`.
   *Check:* point the provider's base URL at a local socket that accepts connections and never answers. A `write` call fails within its budget plus one retry, the message names the step, and the `llm_calls` row has `ok = false`.
3. **Following a task.** `GET /api/tasks/:id/events`, `GET /api/tasks/:id`, `GET /api/tasks?live=1`, `POST /api/tasks/:id/cancel`, `useTask`, and a first `<TaskProgress>` with stage, error and Cancel.
   *Check:* extend `test/tasks.test.mjs`. Read the stream with `after=0` and with `after=<n>` while a test task emits, and get every event once, in order, ending at the terminal event. A stream on a task with a stale heartbeat ends with `failed`. A hook test for `useTask` reconnects after the stream closes early and resumes at the right seq.
4. **Search runs as a task (#21, #25).** `POST /api/search` returns 202. The daily scheduler goes through `startTask`. `search-workspace.tsx` moves onto `useTask` and `<TaskProgress>`. The legacy-run repair runs. Deleted: the NDJSON response, the browser-left `finally` and the unmount abort. The write-during-search 409 now carries the task id.
   *Check:* the #21 done-when. Start a search, go to Applications, come back, and the same run is still progressing and finishes. A second tab shows the same run live. Killing the server mid-run and restarting it shows the run failed with "Provenfit restarted during this run".
5. **Paste a job runs as a task.** `api/applications/paste` and `paste-job.tsx` move to `useTask` and `<TaskProgress>`, with subject `paste:<hash>`.
   The hash is the first 32 hex characters of the SHA-256 of the link, the trimmed text or the file bytes. The row's `input` keeps the link, the file's name, or only `{ kind: 'text' }`. A second start answers `409 { taskId }`, as search does. `/applications` follows the newest live `paste` task from `liveTasks()`, since the page cannot know the hash. Deleted: the NDJSON response, the `error` paste event, and the unmount abort in `paste-job.tsx`.
   *Check:* paste a link, navigate away and back, and the paste finishes and opens the application. A double click starts one task.
6. **Improve, revise and undo run as tasks (#26).** Removes `resumeEdit`, `EDIT_LIMIT_MS`, `editRunning`, `EditRunning` and the polling. Adds a stage per round and per fit rung.
   *Check:* force `editResume` to throw, and the application page shows the error. Reloading during an Improve shows it still running. A second Improve, or an Undo, during the edit follows the same task.
7. **Write application, ATS score and claim recheck run as tasks (#22).**
   *Check:* each shows its current stage within 5 s of starting. Writing during a running search still answers 409 with the search task's id.
8. **Resume and document upload run as tasks (#22).**
   *Check:* upload a resume, leave the page, and the facts appear when the upload ends. Every operation in #22 now shows a stage.
9. **Warnings (#24).** `fallible()` at the sites above, `Application.warnings` and `Judgement.warnings`, the `score` task, and warning chips with Retry.
   *Check:* force each failure in turn (claim check, ATS, requirements, paste score). Each leaves its visible warning, and Retry clears it.
10. **One progress component everywhere (#27).** Elapsed time and running cost in `<TaskProgress>`, the sidebar list of live tasks, and `/api/tasks/[id]/trace`.
   *Check:* the #27 done-when. The same component renders for search, paste, write, Improve, ATS and upload, and the sidebar lists a running search after you navigate away.

PR 1 blocks the rest. PR 2 can land at any point after PR 1. PR 3 blocks PRs 4 to 8, which can then be reviewed in any order. PR 9 needs PRs 6 and 7. PR 10 needs all of them.

## Later: runs and applications as rows

Step 3 does not build this. It is the shape the gate answer refers to, for Step 4 or 5 to take if they want it:

- **Runs:**
  - `runs (id, created_at, task_id, trigger, status, error, criteria jsonb, titles text[], hidden_* int, opened_at)`
  - `run_postings (run_id, job_id, position, ranked jsonb, eligibility text, judgement jsonb, failure text, application_id)`

  This ends the whole-document rewrite after every review batch (`lib/pipeline.ts:503`). It also lets an application be written during a search, because the write updates one `run_postings` row instead of the document.
- **Applications:**
  - `applications (id, run_id, job_id, task_id, status, status_changed_at, archived_at, edited_at, created_at, revision, score, model, docs jsonb, evidence text[], claim_check jsonb, ats jsonb, warnings jsonb)`
  - `application_versions (application_id, n, resume jsonb, claim_check jsonb, instruction, note, edited_at)`

`store.run`, `store.application` and the rest keep returning `Run` and `Application`, so only `lib/store.ts` and the 5 eval scripts change.
