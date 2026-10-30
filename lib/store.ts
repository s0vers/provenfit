import "server-only"

import type {
  Application,
  AtsKeyword,
  ChunkKind,
  DailySearch,
  FactEvent,
  IndexedChunk,
  JobPosting,
  JobMark,
  JobVerdict,
  KnowledgeBase,
  PostingCheck,
  Preferences,
  Profile,
  RetrievalHit,
  Run,
  SearchCriteria,
  SearchPlan,
  VerdictFeedback,
} from "@/lib/domain"
import { fromVector, query, toVector } from "@/lib/db"
import { EMBEDDING_MODEL } from "@/lib/embedding-config"
import type { JobRequirements } from "@/lib/requirements"
import { tokenize } from "@/lib/rag/lexical"
import { currentTask } from "@/lib/tasks/context"

/** Reciprocal rank fusion constant from Cormack et al.; damps the dominance of any single top rank. */
const RRF_K = 60
/**
 * Weight of full-text ranks in the fusion. In the last retrieval eval (scripts/eval-retrieval.mjs), 0.5 beat 1.0
 * on paraphrases by one question in ten (hit@1 0.70 against 0.60) and tied on keywords (0.85). One question is
 * within noise for a 30-question set, so the weight stays at 1 until a larger eval shows a real gap.
 */
const LEXICAL_WEIGHT = 1
/** Reposts of one job across boards or weeks embed almost identically; distinct roles stay well below. */
const REPOST_SIMILARITY = 0.95

export const memoryKey = (job: Pick<JobPosting, "title" | "company">) =>
  `${job.company}|${job.title}`.toLowerCase().replace(/[^\p{L}\p{N}|]+/gu, "")

/**
 * An OR query over the meaningful words, so a long posting matches chunks that share any of them. Postgres indexes
 * "C++", "C#", and "C" all as "c", so a one-letter word is kept when it was written with + or #; a bare letter is noise.
 */
export function orQuery(text: string) {
  const words = [
    ...new Set(
      tokenize(text).flatMap((t) =>
        t
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length > 1 || (w && /^[a-z][+#]/.test(t)))
      )
    ),
  ]
  return words.slice(0, 80).join(" | ") || "zzznomatch"
}

type ChunkRow = Omit<
  IndexedChunk,
  "vector" | "experienceIndex" | "updatedAt"
> & {
  experience_index: number | null
  updated_at: Date
  embedding: string
}

const CHUNK_COLUMNS =
  "id, kind, title, header, context, text, experience_index, status, source, note, updated_at, embedding::text as embedding"

const toChunk = ({
  experience_index,
  updated_at,
  embedding,
  ...c
}: ChunkRow): IndexedChunk => ({
  ...c,
  ...(experience_index !== null && { experienceIndex: experience_index }),
  updatedAt: updated_at.toISOString(),
  vector: fromVector(embedding),
})

type RetrievalMode = "hybrid" | "dense" | "lexical"

export const store = {
  async knowledgeBase(): Promise<KnowledgeBase | null> {
    const [profile] = await query<{
      profile: Profile
      preferences: Preferences
      resume_file_name: string
      embedding_model: string
      built_at: Date
    }>("select * from profile where id = 1")
    if (!profile) return null
    const chunks = await query<ChunkRow>(
      `select ${CHUNK_COLUMNS} from chunks where status <> 'retired' order by kind, experience_index nulls last, id`
    )
    return {
      profile: profile.profile,
      preferences: profile.preferences,
      chunks: chunks.map(toChunk),
      resumeFileName: profile.resume_file_name,
      builtAt: profile.built_at.toISOString(),
    }
  },

  /** The structured profile and preferences. Facts are written separately, one at a time, by lib/knowledge. */
  saveProfile: (
    kb: Pick<KnowledgeBase, "profile" | "preferences" | "resumeFileName">
  ) =>
    query(
      `insert into profile (id, profile, preferences, resume_file_name, embedding_model, built_at)
       values (1, $1, $2, $3, $4, now())
       on conflict (id) do update set profile = $1, preferences = $2, resume_file_name = $3, embedding_model = $4, built_at = now()`,
      [kb.profile, kb.preferences, kb.resumeFileName, EMBEDDING_MODEL]
    ),

  /** Facts by id, retired ones included, with the hash and model their vector was made from. */
  async facts(ids: string[]) {
    const rows = await query<
      ChunkRow & { content_hash: string; embedding_model: string }
    >(
      `select ${CHUNK_COLUMNS}, content_hash, embedding_model from chunks where id = any($1)`,
      [ids]
    )
    return new Map(
      rows.map((r) => [
        r.id,
        {
          ...toChunk(r),
          contentHash: r.content_hash,
          embeddingModel: r.embedding_model,
        },
      ])
    )
  },

  async factsByKind(kinds: string[]) {
    return (
      await query<ChunkRow>(
        `select ${CHUNK_COLUMNS} from chunks where status <> 'retired' and kind = any($1) order by id`,
        [kinds]
      )
    ).map(toChunk)
  },

  /** Active facts closest to a vector, for duplicate and contradiction checks. */
  async nearest(vector: number[], limit: number, exclude: string[] = []) {
    const rows = await query<ChunkRow & { similarity: number }>(
      `select ${CHUNK_COLUMNS}, (1 - (embedding <=> $1::vector))::float8 as similarity from chunks
       where status <> 'retired' and not (id = any($3)) order by embedding <=> $1::vector limit $2`,
      [toVector(vector), limit, exclude]
    )
    return rows.map((r) => ({ chunk: toChunk(r), similarity: r.similarity }))
  },

  /** History, newest first, optionally of one fact or of specific entries. */
  async events({
    limit = 100,
    chunkId,
    ids,
  }: { limit?: number; chunkId?: string; ids?: number[] } = {}): Promise<
    FactEvent[]
  > {
    const rows = await query<{
      id: string
      chunk_id: string
      action: FactEvent["action"]
      source: string
      reason: string
      before: FactEvent["before"]
      after: FactEvent["after"]
      created_at: Date
    }>(
      `select * from chunk_events where ($2::text is null or chunk_id = $2) and ($3::bigint[] is null or id = any($3))
       order by id desc limit $1`,
      [limit, chunkId ?? null, ids ?? null]
    )
    return rows.map((r) => ({
      id: Number(r.id),
      chunkId: r.chunk_id,
      action: r.action,
      source: r.source,
      reason: r.reason,
      before: r.before,
      after: r.after,
      title: r.after?.title ?? r.before?.title ?? r.chunk_id,
      createdAt: r.created_at.toISOString(),
    }))
  },

  /**
   * Hybrid retrieval in one query: HNSW cosine search and weighted full-text search each rank a candidate
   * pool, and reciprocal rank fusion merges them, so a chunk only one retriever finds still surfaces.
   */
  async search(
    vector: number[],
    text: string,
    topK: number,
    {
      mode = "hybrid",
      lexicalWeight = LEXICAL_WEIGHT,
      excludeKinds = [],
    }: {
      mode?: RetrievalMode
      lexicalWeight?: number
      excludeKinds?: readonly ChunkKind[]
    } = {}
  ): Promise<RetrievalHit[]> {
    const pool = Math.max(topK * 4, 20)
    const rows = await query<{
      chunk_id: string
      dense_rank: string | null
      lexical_rank: string | null
      dense_score: number
      lexical_score: number
      fused: number
    }>(
      `with dense as (
         select id, 1 - (embedding <=> $1::vector) as score,
                row_number() over (order by embedding <=> $1::vector) as rank
         from chunks where status <> 'retired' and kind <> all($8) order by embedding <=> $1::vector limit $3
       ), lexical as (
         select id, ts_rank_cd(tsv, q, 32) as score,
                row_number() over (order by ts_rank_cd(tsv, q, 32) desc) as rank
         from chunks, to_tsquery('english', $2) q
         where tsv @@ q and status <> 'retired' and kind <> all($8) order by score desc limit $3
       )
       select coalesce(d.id, l.id) as chunk_id, d.rank as dense_rank, l.rank as lexical_rank,
              coalesce(d.score, 0)::float8 as dense_score, coalesce(l.score, 0)::float8 as lexical_score,
              (case when $5 <> 'lexical' then coalesce(1.0 / ($6 + d.rank), 0) else 0 end +
               case when $5 <> 'dense' then $7 * coalesce(1.0 / ($6 + l.rank), 0) else 0 end)::float8 as fused
       from dense d full outer join lexical l on d.id = l.id
       order by fused desc, dense_score desc
       limit $4`,
      [
        toVector(vector),
        orQuery(text),
        pool,
        topK,
        mode,
        RRF_K,
        mode === "lexical" ? 1 : lexicalWeight,
        excludeKinds,
      ]
    )
    return rows
      .filter((r) => r.fused > 0)
      .map((r) => ({
        chunkId: r.chunk_id,
        denseRank: r.dense_rank === null ? null : Number(r.dense_rank),
        lexicalRank: r.lexical_rank === null ? null : Number(r.lexical_rank),
        denseScore: r.dense_score,
        lexicalScore: r.lexical_score,
        fused: r.fused,
      }))
  },

  /** Embedding cache: a posting whose text has not changed is never embedded twice by the same model. */
  async cachedEmbeddings(hashes: string[]): Promise<Map<string, number[]>> {
    const rows = await query<{ content_hash: string; embedding: string }>(
      `select distinct on (content_hash) content_hash, embedding::text as embedding
       from jobs where content_hash = any($1) and embedding_model = $2`,
      [hashes, EMBEDDING_MODEL]
    )
    return new Map(rows.map((r) => [r.content_hash, fromVector(r.embedding)]))
  },

  async savePostings(
    postings: { job: JobPosting; hash: string; vector: number[] }[]
  ) {
    for (const { job, hash, vector } of postings) {
      await query(
        `insert into jobs (id, memory_key, content_hash, source, posting, embedding, embedding_model)
         values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (id) do update set content_hash = $3, posting = $5, embedding = $6, embedding_model = $7,
           fetched_at = now(), requirements = case when jobs.content_hash = $3 then jobs.requirements else null end,
           ats_terms = case when jobs.content_hash = $3 then jobs.ats_terms else null end`,
        [
          job.id,
          memoryKey(job),
          hash,
          job.source,
          job,
          toVector(vector),
          EMBEDDING_MODEL,
        ]
      )
    }
  },

  /** Indices of candidates already shown: same company and title, or a near-identical embedding. */
  async seenBefore(
    candidates: { job: JobPosting; vector: number[] }[]
  ): Promise<Set<number>> {
    if (!candidates.length) return new Set()
    const rows = await query<{ ord: string }>(
      `select c.ord from unnest($1::text[], $2::text[]) with ordinality as c(key, v, ord)
       where exists (select 1 from jobs j where j.shown and j.memory_key = c.key)
          or exists (
            select 1 from (
              select 1 - (j.embedding <=> c.v::vector) as sim from jobs j where j.shown and j.embedding_model = $4
              order by j.embedding <=> c.v::vector limit 1
            ) n where n.sim >= $3)`,
      [
        candidates.map((c) => memoryKey(c.job)),
        candidates.map((c) => toVector(c.vector)),
        REPOST_SIMILARITY,
        EMBEDDING_MODEL,
      ]
    )
    return new Set(rows.map((r) => Number(r.ord) - 1))
  },

  /**
   * Indices of candidates you marked before, or that repost a marked posting by seenBefore's rule. Only that
   * posting: another job at the same company is not a repost. The scan is exact, not the HNSW index, since a
   * filtered index search can return nothing when few rows match the filter.
   */
  async decidedBefore(
    candidates: { job: JobPosting; vector: number[] }[]
  ): Promise<Set<number>> {
    if (!candidates.length) return new Set()
    const rows = await query<{ ord: string }>(
      `select c.ord from unnest($1::text[], $2::text[]) with ordinality as c(key, v, ord)
       where exists (select 1 from jobs j where j.verdict is not null and j.memory_key = c.key)
          or exists (
            select 1 from jobs j where j.verdict is not null and j.embedding_model = $4
              and 1 - (j.embedding <=> c.v::vector) >= $3)`,
      [
        candidates.map((c) => memoryKey(c.job)),
        candidates.map((c) => toVector(c.vector)),
        REPOST_SIMILARITY,
        EMBEDDING_MODEL,
      ]
    )
    return new Set(rows.map((r) => Number(r.ord) - 1))
  },

  /** Saves one posting's verdict, or clears it with null. Null when no such posting is stored. */
  async setVerdict(jobId: string, verdict: JobVerdict | null, note: string) {
    const [row] = await query<{
      verdict: JobVerdict | null
      verdict_note: string | null
      application_id: string | null
    }>(
      `update jobs set verdict = $2, verdict_note = case when $2::text is null then null else nullif($3, '') end,
         verdict_at = case when $2::text is null then null else now() end
       where id = $1 returning verdict, verdict_note, application_id`,
      [jobId, verdict, note]
    )
    return row
      ? {
          verdict: row.verdict,
          note: row.verdict_note ?? "",
          applicationId: row.application_id,
        }
      : null
  },

  async verdicts(jobIds: string[]): Promise<Record<string, JobMark>> {
    const rows = await query<{
      id: string
      verdict: JobVerdict
      verdict_note: string | null
    }>(
      "select id, verdict, verdict_note from jobs where id = any($1) and verdict is not null",
      [jobIds]
    )
    return Object.fromEntries(
      rows.map((r) => [
        r.id,
        { verdict: r.verdict, note: r.verdict_note ?? "" },
      ])
    )
  },

  /** Postings marked applied or not a fit, newest first, for ranking the next search. */
  async verdictFeedback(): Promise<VerdictFeedback[]> {
    const rows = await query<{
      verdict: VerdictFeedback["verdict"]
      title: string
      company: string
      note: string | null
      embedding: string | null
    }>(
      `select verdict, posting->>'title' as title, posting->>'company' as company, verdict_note as note,
         case when embedding_model = $1 then embedding::text end as embedding
       from jobs where verdict in ('applied', 'unfit') order by verdict_at desc`,
      [EMBEDDING_MODEL]
    )
    return rows.map((r) => ({
      verdict: r.verdict,
      title: r.title,
      company: r.company,
      note: r.note ?? "",
      vector: r.embedding ? fromVector(r.embedding) : null,
    }))
  },

  /** The last check of whether each posting is still open. A posting closes once for every run that shows it. */
  savePostingChecks: (checks: { jobId: string; check: PostingCheck }[]) =>
    query(
      `update jobs j set posting_check = c.check
       from jsonb_to_recordset($1::jsonb) as c("jobId" text, "check" jsonb) where j.id = c."jobId"`,
      [JSON.stringify(checks)]
    ),
  async postingChecks(jobIds: string[]): Promise<Map<string, PostingCheck>> {
    const rows = await query<{ id: string; posting_check: PostingCheck }>(
      "select id, posting_check from jobs where id = any($1) and posting_check is not null",
      [jobIds]
    )
    return new Map(rows.map((r) => [r.id, r.posting_check]))
  },
  jobUrl: async (jobId: string) =>
    (
      await query<{ url: string }>(
        "select posting->>'url' as url from jobs where id = $1",
        [jobId]
      )
    )[0]?.url ?? null,

  /** Marks the postings a run reviewed or wrote for as seen. Running it twice for one run counts the run once. */
  async markShown(run: Run, jobs: JobPosting[] = run.jobs) {
    for (const job of jobs) {
      await query(
        `update jobs set shown = true,
           first_seen_at = coalesce(first_seen_at, now()), last_seen_at = now(),
           times_seen = times_seen + case when last_run_id is distinct from $2 then 1 else 0 end,
           last_run_id = $2,
           score = coalesce($3, score),
           application_id = coalesce($4, application_id)
         where id = $1`,
        [
          job.id,
          run.id,
          run.judged[job.id]?.score ?? null,
          run.applications[job.id] ?? null,
        ]
      )
    }
  },

  /** Marks a posting you opened as seen. */
  markSeen: (jobId: string) =>
    query(
      `update jobs set shown = true, first_seen_at = coalesce(first_seen_at, now()), last_seen_at = now()
       where id = $1`,
      [jobId]
    ),

  setApplication: (jobId: string, applicationId: string) =>
    query("update jobs set application_id = $2 where id = $1", [
      jobId,
      applicationId,
    ]),

  async requirements(jobIds: string[]): Promise<Map<string, JobRequirements>> {
    const rows = await query<{ id: string; requirements: JobRequirements }>(
      "select id, requirements from jobs where id = any($1) and requirements is not null",
      [jobIds]
    )
    return new Map(rows.map((r) => [r.id, r.requirements]))
  },

  saveRequirements: (jobId: string, requirements: JobRequirements) =>
    query("update jobs set requirements = $2 where id = $1", [
      jobId,
      requirements,
    ]),

  atsKeywords: async (jobId: string) =>
    (
      await query<{ ats_terms: AtsKeyword[] }>(
        "select ats_terms from jobs where id = $1 and ats_terms is not null",
        [jobId]
      )
    )[0]?.ats_terms ?? null,
  saveAtsKeywords: (jobId: string, keywords: AtsKeyword[]) =>
    query("update jobs set ats_terms = $2 where id = $1", [
      jobId,
      JSON.stringify(keywords),
    ]),

  async rememberedCount() {
    const [row] = await query<{ n: string }>(
      "select count(distinct memory_key) as n from jobs where shown"
    )
    return Number(row.n)
  },

  /** Verdicts stay: forgetting what you saw does not take back what you said about it. */
  forgetJobs: () =>
    query(
      "update jobs set shown = false, times_seen = 0, first_seen_at = null, last_seen_at = null, last_run_id = null"
    ),

  run: async (id: string) =>
    (await query<{ doc: Run }>("select doc from runs where id = $1", [id]))[0]
      ?.doc ?? null,
  /**
   * A run saved inside a task belongs to it. Once that task has ended, its late saves are refused, so work that
   * ignored a cancel cannot undo the status the task's end gave the run.
   */
  saveRun: (run: Run) =>
    query(
      `insert into runs (id, created_at, status, doc, task_id) values ($1, $2, $3, $4, $5)
       on conflict (id) do update set status = $3, doc = $4
       where $5::text is null or runs.task_id is distinct from $5
         or exists (select 1 from tasks where id = $5 and status = 'running')`,
      [run.id, run.createdAt, run.status, run, currentTask()?.id ?? null]
    ),
  /** The run a search task saved, once it has saved one. */
  runOfTask: async (taskId: string) =>
    (
      await query<{ doc: Run }>("select doc from runs where task_id = $1", [
        taskId,
      ])
    )[0]?.doc ?? null,
  runs: async () =>
    (
      await query<{ doc: Run }>(
        "select doc from runs order by created_at desc limit 50"
      )
    ).map((r) => r.doc),
  lastScheduledRun: async () =>
    (
      await query<{ doc: Run }>(
        "select doc from runs where doc->>'trigger' = 'scheduled' order by created_at desc limit 1"
      )
    )[0]?.doc ?? null,
  /** Finished scheduled runs that started after `since`, oldest first. */
  scheduledRunsSince: async (since: Date) =>
    (
      await query<{ doc: Run }>(
        "select doc from runs where doc->>'trigger' = 'scheduled' and status <> 'running' and created_at > $1 order by created_at",
        [since.toISOString()]
      )
    ).map((r) => r.doc),
  markOpened: (id: string) =>
    query(
      "update runs set doc = doc || jsonb_build_object('openedAt', now()) where id = $1 and doc->>'trigger' = 'scheduled' and doc->>'openedAt' is null",
      [id]
    ),

  dailySearch: async (): Promise<DailySearch | null> => {
    const [row] = await query<{
      enabled: boolean
      criteria: SearchCriteria
      updated_at: Date
    }>("select enabled, criteria, updated_at from daily_search")
    return row
      ? {
          enabled: row.enabled,
          criteria: row.criteria,
          updatedAt: row.updated_at.toISOString(),
        }
      : null
  },
  saveDailySearch: (enabled: boolean, criteria: SearchCriteria) =>
    query(
      `insert into daily_search (id, enabled, criteria) values (1, $1, $2)
       on conflict (id) do update set enabled = $1, criteria = $2, updated_at = now()`,
      [enabled, criteria]
    ),

  searchPlan: async () =>
    (await query<{ plan: SearchPlan }>("select plan from search_plan"))[0]
      ?.plan ?? null,
  saveSearchPlan: (plan: SearchPlan) =>
    query(
      "insert into search_plan (id, plan) values (1, $1) on conflict (id) do update set plan = $1",
      [plan]
    ),

  application: async (id: string) =>
    (
      await query<{ doc: Application }>(
        "select doc from applications where id = $1",
        [id]
      )
    )[0]?.doc ?? null,
  /**
   * Saves only over the revision `app` was read at. Edits run for minutes, so a request working from an older
   * copy would otherwise overwrite another tab's edit, and its undo history, without a trace.
   */
  async saveApplication(app: Application): Promise<Application> {
    const saved = { ...app, revision: (app.revision ?? 0) + 1 }
    const rows = await query<{ id: string }>(
      `insert into applications (id, run_id, created_at, doc) values ($1, $2, $3, $4)
       on conflict (id) do update set doc = $4
       where coalesce((applications.doc->>'revision')::int, 0) = $5
       returning id`,
      [app.id, app.runId, app.createdAt, saved, app.revision ?? 0]
    )
    if (!rows.length) throw new StaleApplication()
    return saved
  },

  /**
   * Applies `change` to the latest saved copy, so a slow edit keeps whatever another request saved in the
   * meantime to fields it does not own. `change` throws StaleApplication when the copy it worked from is out of
   * date for the fields it does own. A race between reading and saving is retried.
   */
  async updateApplication(
    id: string,
    change: (latest: Application) => Application
  ): Promise<Application> {
    for (let attempt = 0; ; attempt++) {
      const latest = await store.application(id)
      if (!latest) throw new Error("Application not found.")
      try {
        return await store.saveApplication(change(latest))
      } catch (error) {
        if (!(error instanceof StaleApplication) || attempt === 2) throw error
      }
    }
  },
  applications: async () =>
    (
      await query<{ doc: Application }>(
        "select doc from applications order by created_at desc"
      )
    ).map((r) => r.doc),

  async system() {
    const [row] = await query<{
      postgres: string
      pgvector: string
      jobs: string
      vectors: string
    }>(
      `select current_setting('server_version') as postgres,
              (select extversion from pg_extension where extname = 'vector') as pgvector,
              (select count(*) from jobs) as jobs,
              (select count(*) from jobs) + (select count(*) from chunks where status <> 'retired') as vectors`
    )
    return {
      postgres: row.postgres.split(" ")[0],
      pgvector: row.pgvector,
      jobs: Number(row.jobs),
      vectors: Number(row.vectors),
    }
  },

  /** Every model call of a run, including the applications written from it, grouped by step and model. */
  runTrace(runId: string) {
    return traceBy("run_id", runId)
  },

  /** Every model call one task made, grouped the same way: what that operation cost. */
  taskTrace(taskId: string) {
    return traceBy("task_id", taskId)
  },
}

function traceBy(column: "run_id" | "task_id", id: string) {
  return query<{
    purpose: string
    provider: string
    model: string
    calls: string
    failed: string
    input_tokens: string
    output_tokens: string
    cache_read_tokens: string
    cache_write_tokens: string
    web_searches: string
    latency_ms: string
  }>(
    `select purpose, provider, model, count(*) as calls, count(*) filter (where not ok) as failed,
            sum(input_tokens) as input_tokens, sum(output_tokens) as output_tokens,
            sum(cache_read_tokens) as cache_read_tokens, sum(cache_write_tokens) as cache_write_tokens,
            sum(web_searches) as web_searches, sum(latency_ms) as latency_ms
     from llm_calls where ${column} = $1 group by purpose, provider, model order by min(created_at)`,
    [id]
  )
}

export class StaleApplication extends Error {
  constructor() {
    super(
      "This application changed in another tab or request while this one was working. Reload to see the latest version, then try again."
    )
  }
}

export function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}
