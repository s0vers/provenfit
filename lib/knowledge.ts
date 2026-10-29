import "server-only"

import { createHash } from "node:crypto"
import { z } from "zod"

import { query, toVector, transaction } from "@/lib/db"
import {
  chunkKinds,
  emptyPreferences,
  type Application,
  type ApplicationStatus,
  type ChangeSummary,
  type Chunk,
  type ChunkKind,
  type FactEvent,
  type FactSnapshot,
  type KnowledgeBase,
  type Preferences,
  type Profile,
} from "@/lib/domain"
import { EMBEDDING_MODEL } from "@/lib/embedding-config"
import { embed } from "@/lib/embeddings"
import { generateJson } from "@/lib/llm"
import type { LlmPart } from "@/lib/llm-types"
import {
  embeddingText,
  factId,
  preferenceChunks,
  profileChunks,
} from "@/lib/rag/chunk"
import { extractProfile } from "@/lib/rag/ingest"
import { store } from "@/lib/store"
import { currentTask, startTask } from "@/lib/tasks"
import { neutralizeTags, splitList } from "@/lib/text"

type FactChange =
  | { op: "upsert"; fact: Chunk; vector?: number[] }
  | { op: "retire"; id: string }

/** A failure the caller caused and can read as is, with the HTTP status a route should answer with. */
export class UserFacing extends Error {
  readonly status: 400 | 404 | 409

  constructor(message: string, status: 400 | 404 | 409) {
    super(message)
    this.status = status
  }
}

/** Two facts this close are one fact said twice. Same-template facts (two past applications) sit near 0.9. */
const DUPLICATE_SIMILARITY = 0.97
const CONFLICT_NEIGHBORS = 4

const contentHash = (c: Pick<Chunk, "header" | "text">) =>
  createHash("sha256").update(embeddingText(c)).digest("hex").slice(0, 32)

const snapshot = ({
  kind,
  title,
  header,
  text,
  status,
  note,
}: Chunk): FactSnapshot => ({ kind, title, header, text, status, note })

const sameFact = (a: Chunk, b: Chunk) =>
  a.kind === b.kind &&
  a.title === b.title &&
  a.header === b.header &&
  a.text === b.text &&
  a.status === b.status &&
  a.note === b.note &&
  (a.experienceIndex ?? null) === (b.experienceIndex ?? null)

const emptySummary = (): ChangeSummary => ({
  added: [],
  updated: [],
  retired: [],
  unchanged: 0,
  embedded: 0,
  conflicts: [],
  eventIds: [],
})

/**
 * The one way facts change. Each upsert is compared with what is stored: identical facts are skipped,
 * changed ones are written with a history entry, and only facts whose embedded text changed are embedded
 * again, so a new resume that repeats most of the old one costs a handful of embeddings, not all of them.
 */
export async function applyChanges(
  changes: FactChange[],
  source: string,
  reason = ""
): Promise<ChangeSummary> {
  const summary = emptySummary()
  if (!changes.length) return summary
  const existing = await store.facts(
    changes.map((c) => (c.op === "upsert" ? c.fact.id : c.id))
  )

  const upserts = changes
    .filter(
      (c): c is Extract<FactChange, { op: "upsert" }> => c.op === "upsert"
    )
    .filter((c) => {
      const old = existing.get(c.fact.id)
      const same = old && old.status !== "retired" && sameFact(old, c.fact)
      if (same) summary.unchanged++
      return !same
    })
  const reusable = (c: (typeof upserts)[number]) => {
    const old = existing.get(c.fact.id)
    return (
      old?.contentHash === contentHash(c.fact) &&
      old.embeddingModel === EMBEDDING_MODEL
    )
  }
  const toEmbed = upserts.filter((c) => !c.vector && !reusable(c))
  const vectors = toEmbed.length
    ? await embed(
        toEmbed.map((c) => embeddingText(c.fact)),
        "RETRIEVAL_DOCUMENT"
      )
    : []
  const fresh = new Map(toEmbed.map((c, i) => [c.fact.id, vectors[i]]))
  summary.embedded =
    toEmbed.length + upserts.filter((c) => c.vector && !reusable(c)).length

  await transaction(async (db) => {
    for (const { fact: f, vector: given } of upserts) {
      const old = existing.get(f.id)
      const vector = given ?? fresh.get(f.id)
      const values = [
        f.id,
        f.kind,
        f.title,
        f.header,
        f.context,
        f.text,
        f.experienceIndex ?? null,
        f.status,
        f.source,
        f.note,
        contentHash(f),
      ]
      if (vector) {
        await db.query(
          `insert into chunks (id, kind, title, header, context, text, experience_index, status, source, note, content_hash, embedding_model, embedding, updated_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, now())
           on conflict (id) do update set kind = $2, title = $3, header = $4, context = $5, text = $6, experience_index = $7,
             status = $8, source = $9, note = $10, content_hash = $11, embedding_model = $12, embedding = $13, updated_at = now()`,
          [...values, EMBEDDING_MODEL, toVector(vector)]
        )
      } else {
        await db.query(
          `update chunks set kind = $2, title = $3, header = $4, context = $5, text = $6, experience_index = $7,
             status = $8, source = $9, note = $10, content_hash = $11, updated_at = now() where id = $1`,
          values
        )
      }
      const revived = !old || old.status === "retired"
      ;(revived ? summary.added : summary.updated).push(f.id)
      const { rows } = await db.query<{ id: string }>(
        "insert into chunk_events (chunk_id, action, source, reason, before, after) values ($1, $2, $3, $4, $5, $6) returning id",
        [
          f.id,
          revived ? "added" : "updated",
          source,
          reason,
          old && !revived ? snapshot(old) : null,
          snapshot(f),
        ]
      )
      summary.eventIds.push(Number(rows[0].id))
    }
    for (const change of changes) {
      if (change.op !== "retire") continue
      const old = existing.get(change.id)
      if (!old || old.status === "retired") continue
      await db.query(
        "update chunks set status = 'retired', updated_at = now() where id = $1",
        [change.id]
      )
      const { rows } = await db.query<{ id: string }>(
        "insert into chunk_events (chunk_id, action, source, reason, before, after) values ($1, 'retired', $2, $3, $4, $5) returning id",
        [
          change.id,
          source,
          reason,
          snapshot(old),
          { ...snapshot(old), status: "retired" },
        ]
      )
      summary.eventIds.push(Number(rows[0].id))
      summary.retired.push(change.id)
    }
  })
  return summary
}

/** The stored knowledge base, with any fact embedded by an older embedding model embedded again first. */
export async function currentKnowledgeBase(): Promise<KnowledgeBase | null> {
  const outdated = await query<{ id: string; header: string; text: string }>(
    "select id, header, text from chunks where status <> 'retired' and embedding_model <> $1",
    [EMBEDDING_MODEL]
  )
  if (outdated.length) {
    const vectors = await embed(
      outdated.map(embeddingText),
      "RETRIEVAL_DOCUMENT"
    )
    for (const [i, row] of outdated.entries()) {
      await query(
        "update chunks set embedding = $2, embedding_model = $3 where id = $1",
        [row.id, toVector(vectors[i]), EMBEDDING_MODEL]
      )
    }
  }
  return store.knowledgeBase()
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, "")
const MONTHS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
]

/** Sort key for a resume date such as "Oct 2024", "2024-10", or "Present"; null when it cannot be read. */
function dateValue(text: string): number | null {
  if (/present|current|now/i.test(text)) return Number.MAX_SAFE_INTEGER
  const year = text.match(/(19|20)\d{2}/)
  if (!year) return null
  const named = MONTHS.findIndex((m) => text.toLowerCase().includes(m))
  const numeric = text.match(/\d{4}[-/](\d{1,2})/)
  const month = named >= 0 ? named : numeric ? Number(numeric[1]) - 1 : 0
  return Number(year[0]) * 12 + month
}

function unionBy<T>(first: T[], second: T[], key: (t: T) => string) {
  const seen = new Set(first.map(key))
  return [...first, ...second.filter((t) => !seen.has(key(t)))]
}

/** Above this word overlap, two bullets are one bullet reworded, not two achievements. */
const REWORDED = 0.6
const words = (text: string) =>
  new Set(text.toLowerCase().match(/[\p{L}\p{N}+#]+/gu) ?? [])

function wordOverlap(a: string, b: string) {
  const x = words(a)
  const y = words(b)
  let shared = 0
  for (const w of x) if (y.has(w)) shared++
  return shared / Math.max(1, x.size + y.size - shared)
}

/** The newer bullets, then older ones the newer resume neither repeats nor rewords. */
const mergeBullets = (newer: string[], older: string[]) => [
  ...newer,
  ...older.filter((o) => !newer.some((n) => wordOverlap(n, o) >= REWORDED)),
]

/**
 * A newer resume refines the profile; it never shrinks it. Roles, projects, and skill groups match by what
 * they are (company and title, name, category). Where both versions have one, the newer wording wins and
 * bullets or skills only the older one had are kept. Anything the newer resume leaves out stays, because a
 * resume tailored for one job omits things that are still true.
 */
function mergeProfiles(older: Profile, newer: Profile): Profile {
  const pick = (a: string, b: string) => b.trim() || a
  const roleKey = (r: Profile["experience"][number]) =>
    `${norm(r.company)}|${norm(r.title)}`
  const olderRoles = new Map(older.experience.map((r) => [roleKey(r), r]))
  const merged = newer.experience.map((r) => {
    const old = olderRoles.get(roleKey(r))
    return old
      ? {
          ...r,
          location: pick(old.location, r.location),
          bullets: mergeBullets(r.bullets, old.bullets),
        }
      : r
  })
  let experience = unionBy(merged, older.experience, roleKey)
  if (experience.every((r) => dateValue(r.start) !== null)) {
    experience = [...experience].sort(
      (a, b) =>
        (dateValue(b.end) ?? 0) - (dateValue(a.end) ?? 0) ||
        dateValue(b.start)! - dateValue(a.start)!
    )
  }

  const olderProjects = new Map(older.projects.map((p) => [norm(p.name), p]))
  const projects = unionBy(
    newer.projects.map((p) => {
      const old = olderProjects.get(norm(p.name))
      return old
        ? {
            ...p,
            url: pick(old.url, p.url),
            tech: unionBy(p.tech, old.tech, norm),
          }
        : p
    }),
    older.projects,
    (p) => norm(p.name)
  )

  const olderSkills = new Map(older.skills.map((g) => [norm(g.category), g]))
  const skills = unionBy(
    newer.skills.map((g) => ({
      ...g,
      items: unionBy(
        g.items,
        olderSkills.get(norm(g.category))?.items ?? [],
        norm
      ),
    })),
    older.skills,
    (g) => norm(g.category)
  )

  return {
    name: pick(older.name, newer.name),
    headline: pick(older.headline, newer.headline),
    email: pick(older.email, newer.email),
    phone: pick(older.phone, newer.phone),
    location: pick(older.location, newer.location),
    links: unionBy(newer.links, older.links, (l) => norm(l.url)),
    summary: pick(older.summary, newer.summary),
    experience,
    education: unionBy(
      newer.education,
      older.education,
      (e) => `${norm(e.school)}|${norm(e.degree)}`
    ),
    skills,
    projects,
    certifications: unionBy(newer.certifications, older.certifications, norm),
  }
}

/**
 * Extraction is the one step a model does differently each time, so each file is read once and remembered by
 * its bytes. Uploading the same file again then changes nothing, instead of rewording every bullet.
 */
async function readOnce<T>(
  kind: "resume" | "document",
  file: { bytes: Uint8Array },
  fileName: string,
  read: () => Promise<T>
): Promise<{ value: T; cached: boolean }> {
  const hash = createHash("sha256").update(file.bytes).digest("hex")
  const [cached] = await query<{ extracted: T }>(
    "select extracted from sources where hash = $1 and kind = $2",
    [hash, kind]
  )
  if (cached) return { value: cached.extracted, cached: true }
  const extracted = await read()
  await query(
    "insert into sources (hash, kind, file_name, extracted) values ($1, $2, $3, $4) on conflict (hash, kind) do nothing",
    [hash, kind, fileName, JSON.stringify(extracted)]
  )
  return { value: extracted, cached: false }
}

type Upload = { bytes: Uint8Array; mimeType: string }

/**
 * Starts a resume or document upload as a task. Uploads share the knowledge subject, so one write to the
 * facts runs at a time. The bytes stay in the closure; only the file name is stored with the task.
 */
export function startUpload(
  kind: "resume" | "document",
  file: Upload,
  fileName: string
) {
  return startTask(
    kind,
    { subject: "knowledge", input: { fileName } },
    async () => ({
      summary: await (kind === "resume" ? ingestResume : ingestDocument)(
        file,
        fileName
      ),
    })
  )
}

/** Marks the step an upload task is on. Outside a task, as in the eval scripts, it does nothing. */
const step = (stage: string, detail: string) =>
  void currentTask()?.stage(stage, "running", detail)

/** A cancel during extraction stops the upload before it writes any fact. */
const unlessCancelled = () => currentTask()?.signal.throwIfAborted()

/**
 * Reads a resume and folds it into what is already known. Facts whose text is unchanged keep their vector,
 * status, and source; changed ones are updated with history; facts the resume does not mention are left alone.
 */
export async function ingestResume(
  file: Upload,
  fileName: string
): Promise<ChangeSummary> {
  step("read", `Reading ${fileName}`)
  const { value: incoming, cached } = await readOnce(
    "resume",
    file,
    fileName,
    () => {
      step("extract", "Pulling out roles, projects and skills")
      return extractProfile(file)
    }
  )
  const before = await currentKnowledgeBase()
  // The same bytes again carry nothing newer; merging them would undo edits made since.
  if (cached && before) return emptySummary()
  step("facts", "Merging with what is known")
  const profile = before ? mergeProfiles(before.profile, incoming) : incoming
  const source = `resume:${fileName}`
  const drafts = profileChunks(profile, source)
  const existing = await store.facts(drafts.map((d) => d.id))
  const changes: FactChange[] = drafts.map((d) => {
    const old = existing.get(d.id)
    const kept =
      old && old.status !== "retired" && old.contentHash === contentHash(d)
    return {
      op: "upsert",
      fact: kept
        ? { ...d, status: old.status, note: old.note, source: old.source }
        : d,
    }
  })
  unlessCancelled()
  step("embed", `Embedding and saving ${drafts.length} facts`)
  const summary = await applyChanges(changes, source, `Read ${fileName}`)
  await store.saveProfile({
    profile,
    preferences: before?.preferences ?? emptyPreferences,
    resumeFileName: fileName,
  })
  step("conflicts", "Checking new facts against older ones")
  summary.conflicts = await flagConflicts(
    [...summary.added, ...summary.updated],
    source
  ).catch((error: Error) => {
    console.warn(`Conflict check skipped: ${error.message}`)
    return []
  })
  return summary
}

/** Saving the preferences form rewrites only the facts the form owns. */
export async function savePreferences(
  preferences: Preferences
): Promise<ChangeSummary> {
  const kb = await currentKnowledgeBase()
  if (!kb) throw new UserFacing("Add a resume first.", 400)
  const drafts = preferenceChunks(preferences, kb.profile.name)
  const wanted = new Set(drafts.map((d) => d.id))
  const owned = kb.chunks.filter(
    (c) =>
      c.source === "preferences" &&
      (c.kind === "about" || c.kind === "preferences")
  )
  const summary = await applyChanges(
    [
      ...drafts.map((fact): FactChange => ({ op: "upsert", fact })),
      ...owned
        .filter((c) => !wanted.has(c.id))
        .map((c): FactChange => ({ op: "retire", id: c.id })),
    ],
    "preferences",
    "Preferences saved"
  )
  await store.saveProfile({ ...kb, preferences })
  return summary
}

const ConflictSchema = z.object({
  conflicts: z.array(
    z.object({
      newId: z.string(),
      existingId: z.string(),
      note: z
        .string()
        .describe(
          "One sentence naming both versions, such as 'Start date: Oct 2023 here, Oct 2024 in the resume.'"
        ),
    })
  ),
})

const CONFLICT_SYSTEM = `You keep one person's career knowledge base consistent. Each NEW fact is listed with the existing facts most similar to it.
Report only real contradictions: one thing stated two incompatible ways, such as different start dates for the same role, a different title at the same employer, or numbers that cannot both be true.
A fact that adds detail, repeats a fact, or covers a different role, project, or time is not a contradiction. When unsure, report nothing.`

type ConflictGroup = { fact: Chunk; neighbors: Chunk[] }

/** The model's half of the conflict check: which new facts contradict which listed neighbors. */
export async function findContradictions(groups: ConflictGroup[]) {
  const block = groups
    .map(
      (g) =>
        `<new id="${g.fact.id}">\n${g.fact.header}\n${g.fact.text}\n</new>\n${g.neighbors.map((n) => `<existing id="${n.id}">\n${n.header}\n${n.text}\n</existing>`).join("\n")}`
    )
    .join("\n\n")
  const { value } = await generateJson(ConflictSchema, {
    purpose: "find-conflicts",
    system: CONFLICT_SYSTEM,
    parts: [{ type: "text", text: block }],
  })
  const neighborIds = new Map(
    groups.map((g) => [g.fact.id, new Set(g.neighbors.map((n) => n.id))])
  )
  return value.conflicts.filter((c) =>
    neighborIds.get(c.newId)?.has(c.existingId)
  )
}

/**
 * Compares new and changed facts with their nearest older neighbors and marks an older fact a conflict
 * when the new one contradicts it. The newer fact stays confirmed; chat can resolve the conflict later.
 */
async function flagConflicts(
  ids: string[],
  source: string
): Promise<ChangeSummary["conflicts"]> {
  if (!ids.length) return []
  const facts = [...(await store.facts(ids)).values()]
  const groups = await Promise.all(
    facts.map(async (f) => ({
      fact: f,
      neighbors: (await store.nearest(f.vector, CONFLICT_NEIGHBORS, ids)).map(
        (n) => n.chunk
      ),
    }))
  )
  const listed = groups.filter((g) => g.neighbors.length)
  if (!listed.length) return []
  const found = await findContradictions(listed)
  const neighborsOf = new Map(
    listed.map((g) => [g.fact.id, new Map(g.neighbors.map((n) => [n.id, n]))])
  )
  await applyChanges(
    found.map((c) => ({
      op: "upsert",
      fact: {
        ...neighborsOf.get(c.newId)!.get(c.existingId)!,
        status: "conflict",
        note: c.note,
      },
    })),
    "system",
    `Contradicted by ${source}`
  )
  return found.map((c) => ({ id: c.existingId, with: c.newId, note: c.note }))
}

const kindLabels: Record<ChunkKind, string> = {
  summary: "summary",
  experience: "work experience",
  project: "project",
  skills: "skills",
  education: "education",
  certifications: "certifications",
  about: "own words",
  preferences: "job preferences",
  note: "background",
  guidance: "job search rule",
  history: "application history",
}

export function factHeader(kind: ChunkKind, title: string, name: string) {
  return `${name || "The candidate"}'s ${kindLabels[kind]}: ${title}.`
}

/** One fact as the model reads it. A fact that is not confirmed carries its status, so the model can weigh it without asserting it. */
export function chunkTag(c: Chunk) {
  const status =
    c.status === "confirmed"
      ? ""
      : ` status="${c.status}"${c.note ? ` note="${neutralizeTags(c.note).replace(/"/g, "'")}"` : ""}`
  return `<chunk id="${c.id}" kind="${c.kind}"${status}>\n${neutralizeTags(c.header)}${c.context ? `\n${neutralizeTags(c.context)}` : ""}\n${neutralizeTags(c.text)}\n</chunk>`
}

/**
 * Every fact, in the store's fixed order, so the block is byte-identical across calls and stays cached. It pays
 * for itself only where one purpose calls the model several times within the cache's five minutes, as review
 * does; the structured-output schema precedes it, so each purpose caches its own copy.
 */
export function knowledgeBlock(kb: KnowledgeBase) {
  return `CANDIDATE KNOWLEDGE BASE\n${kb.chunks.map(chunkTag).join("\n")}`
}

const DocumentFactsSchema = z.object({
  facts: z.array(
    z.object({
      kind: z.enum(chunkKinds),
      title: z
        .string()
        .describe(
          "Short, specific, and unique, such as 'Applied to Acme, Frontend Engineer'"
        ),
      text: z
        .string()
        .describe(
          "The fact itself, self-contained: name the employer, role, project, or date it is about"
        ),
      status: z.enum(["confirmed", "inferred", "stale", "conflict"]),
      note: z
        .string()
        .describe("Why the status is not confirmed; empty when confirmed"),
    })
  ),
})

const DOCUMENT_SYSTEM = `You turn a document about one job seeker into atomic facts for their knowledge base. A retrieval system later finds single facts to judge job fit and write applications, so each fact must stand on its own.
One topic per fact: one role, one project, one skill group, one past application, one search rule. Keep every concrete detail (dates, numbers, technologies, outcomes). Never invent or embellish.
Kinds: experience, project, skills, education, certifications, summary for career facts; preferences for what they want (roles, locations, pay, remote); guidance for search rules, exclusions, and ranking principles; history for past applications and their outcomes; note for anything else useful.
Status: confirmed when the document states it as fact; inferred when it is a guess or deduction; stale when the document says it is outdated; conflict when the document says sources disagree, with both versions in the note.
Leave out sensitive personal details even if present: date of birth, religion, marital status, family members' names, street address, blood group, government ids, and references' contact details.`

/** The model's half of a document import: the document as atomic facts, before any are stored. */
export async function extractDocumentFacts(
  file: { bytes: Uint8Array; mimeType: string },
  fileName: string
) {
  const part: LlmPart =
    file.mimeType === "application/pdf"
      ? { type: "pdf", data: Buffer.from(file.bytes).toString("base64") }
      : { type: "text", text: new TextDecoder().decode(file.bytes) }
  const { value } = await generateJson(DocumentFactsSchema, {
    purpose: "extract-facts",
    system: DOCUMENT_SYSTEM,
    parts: [
      part,
      { type: "text", text: `Extract the facts from ${fileName}.` },
    ],
  })
  return value
}

/**
 * Notes, exported knowledge bases, past search logs: a document becomes atomic facts, each checked against
 * what is known. A near-identical fact is skipped (or only takes the document's status), so importing the
 * same notes twice changes nothing.
 */
export async function ingestDocument(
  file: Upload,
  fileName: string
): Promise<ChangeSummary> {
  step("read", `Reading ${fileName}`)
  const kb = await currentKnowledgeBase()
  const { value } = await readOnce("document", file, fileName, () => {
    step("extract", "Splitting it into facts")
    return extractDocumentFacts(file, fileName)
  })
  const source = `document:${fileName}`
  const drafts: Chunk[] = value.facts.map((f) => ({
    id: factId(f.kind, f.title),
    kind: f.kind,
    title: f.title,
    header: factHeader(f.kind, f.title, kb?.profile.name ?? ""),
    context: "",
    text: f.text,
    status: f.status,
    source,
    note: f.status === "confirmed" ? "" : f.note,
    updatedAt: "",
  }))
  return addFacts(drafts, source, `Imported ${fileName}`)
}

/** Adds facts unless a near-identical one is already known; a duplicate only passes on a weaker status. */
export async function addFacts(
  drafts: Chunk[],
  source: string,
  reason: string
): Promise<ChangeSummary> {
  const unique = [...new Map(drafts.map((d) => [d.id, d])).values()]
  if (!unique.length) return emptySummary()
  step("embed", `Embedding ${unique.length} facts`)
  const vectors = await embed(unique.map(embeddingText), "RETRIEVAL_DOCUMENT")
  const known = await store.facts(unique.map((d) => d.id))
  const changes: FactChange[] = []
  let duplicates = 0
  for (const [i, draft] of unique.entries()) {
    // A draft whose id is already an active fact is a new version of that fact, never a silent replacement.
    const current = known.get(draft.id)
    if (current && current.status !== "retired") {
      if (current.contentHash === contentHash(draft)) duplicates++
      else
        changes.push({
          op: "upsert",
          fact: {
            ...current,
            text: draft.text,
            status: draft.status,
            note: draft.note,
            source: draft.source,
          },
          vector: vectors[i],
        })
      continue
    }
    const [nearest] = await store.nearest(vectors[i], 1, [draft.id])
    const duplicate =
      nearest &&
      nearest.similarity >= DUPLICATE_SIMILARITY &&
      nearest.chunk.kind === draft.kind
    if (!duplicate) {
      changes.push({ op: "upsert", fact: draft, vector: vectors[i] })
    } else if (
      draft.status !== "confirmed" &&
      nearest.chunk.status === "confirmed"
    ) {
      changes.push({
        op: "upsert",
        fact: { ...nearest.chunk, status: draft.status, note: draft.note },
      })
    } else duplicates++
  }
  unlessCancelled()
  step("facts", `Saving ${changes.length} new or changed facts`)
  const summary = await applyChanges(changes, source, reason)
  summary.unchanged += duplicates
  step("conflicts", "Checking new facts against older ones")
  summary.conflicts = await flagConflicts(summary.added, source).catch(
    (error: Error) => {
      console.warn(`Conflict check skipped: ${error.message}`)
      return []
    }
  )
  return summary
}

/**
 * Keeps the structured profile, which the tailored resume prints, in step with a fact changed in chat or by
 * hand: an experience fact's lines are that role's bullets, a skills fact's items are that group's skills, a
 * project fact is that project's description, and the summary fact is the summary. A retired project or
 * skill group leaves the profile. A new one joins it only when `add` says the fact is a new entry, since
 * some project facts (a star count) describe a project rather than being one.
 */
export async function syncProfile(fact: Chunk, { add = false } = {}) {
  const kb = await currentKnowledgeBase()
  if (!kb) return
  const profile = structuredClone(kb.profile)
  const retired = fact.status === "retired"
  const items = () => splitList(fact.text)
  switch (fact.kind) {
    case "experience": {
      const role =
        fact.experienceIndex === undefined
          ? undefined
          : profile.experience[fact.experienceIndex]
      if (!role || retired) return
      role.bullets = fact.text
        .split("\n")
        .map((l) => l.replace(/^\s*[-*•]\s*/, "").trim())
        .filter(Boolean)
      break
    }
    case "summary":
      if (fact.id !== "summary" || retired) return
      profile.summary = fact.text
      break
    case "skills": {
      const i = profile.skills.findIndex(
        (g) => factId("skills", g.category) === fact.id
      )
      if (i >= 0 && retired) profile.skills.splice(i, 1)
      else if (i >= 0) profile.skills[i].items = items()
      else if (add && !retired)
        profile.skills.push({
          category: fact.title.replace(/\s+skills$/i, ""),
          items: items(),
        })
      else return
      break
    }
    case "project": {
      const i = profile.projects.findIndex(
        (p) => factId("project", p.name) === fact.id
      )
      if (i >= 0 && retired) profile.projects.splice(i, 1)
      else if (i >= 0) profile.projects[i].description = fact.text
      else if (add && !retired)
        profile.projects.push({
          name: fact.title,
          description: fact.text,
          tech: [],
          url: "",
        })
      else return
      break
    }
    default:
      return
  }
  await store.saveProfile({ ...kb, profile })
}

/** Confirms or retires one fact by hand, from the review queue or the facts list. */
export async function setFactStatus(
  id: string,
  status: "confirmed" | "retired"
): Promise<ChangeSummary> {
  const fact = (await store.facts([id])).get(id)
  if (!fact || fact.status === "retired")
    throw new UserFacing("That fact is no longer active.", 409)
  const summary =
    status === "retired"
      ? await applyChanges([{ op: "retire", id }], "you", "Retired by you")
      : await applyChanges(
          [
            {
              op: "upsert",
              fact: { ...fact, status: "confirmed", note: "", source: "you" },
            },
          ],
          "you",
          "Confirmed by you"
        )
  await syncProfile({ ...fact, status })
  return summary
}

/**
 * Undoes one change while it is still the fact's latest: an addition is retired, and an update or a
 * retirement puts the earlier version back. Undoing an older change would silently discard the newer one.
 */
export async function revertEvent(eventId: number): Promise<ChangeSummary> {
  const [event] = await query<{
    chunk_id: string
    action: FactEvent["action"]
    before: FactSnapshot | null
    latest: boolean
  }>(
    `select e.chunk_id, e.action, e.before, e.id = (select max(id) from chunk_events where chunk_id = e.chunk_id) as latest
     from chunk_events e where e.id = $1`,
    [eventId]
  )
  if (!event) throw new UserFacing("That change is not in the history.", 404)
  if (!event.latest)
    throw new UserFacing(
      "This fact changed again since. Undo the newer change first.",
      409
    )
  const current = (await store.facts([event.chunk_id])).get(event.chunk_id)
  if (!current) throw new UserFacing("That fact no longer exists.", 404)
  const summary =
    event.action === "added" || !event.before
      ? await applyChanges(
          [{ op: "retire", id: event.chunk_id }],
          "you",
          "Undid adding it"
        )
      : await applyChanges(
          [
            {
              op: "upsert",
              fact: { ...current, ...event.before, source: "you" },
            },
          ],
          "you",
          event.action === "retired" ? "Undid retiring it" : "Undid the change"
        )
  const after = (await store.facts([event.chunk_id])).get(event.chunk_id)
  if (after) await syncProfile(after, { add: event.action === "retired" })
  return summary
}

const statusWords: Record<string, string> = {
  applied: "applied",
  interviewing: "is interviewing",
  offer: "received an offer",
  rejected: "was rejected",
}

/**
 * The system grows the knowledge base too: once an application leaves draft, it becomes a history fact,
 * so later searches know where the candidate already applied and how it went.
 */
async function recordApplication(app: Application) {
  if (!app.status || app.status === "draft") return
  const kb = await currentKnowledgeBase()
  if (!kb) return
  const company = app.job.company.slice(0, 200)
  const jobTitle = app.job.title.slice(0, 200)
  const title = `Applied to ${company}, ${jobTitle}`
  const day = (app.statusChangedAt ?? app.createdAt).slice(0, 10)
  await applyChanges(
    [
      {
        op: "upsert",
        fact: {
          id: factId("history", company, jobTitle),
          kind: "history",
          title,
          header: factHeader("history", title, kb.profile.name),
          context: "",
          text: `${jobTitle} at ${company} (${app.job.location || "location not stated"}), found by Provenfit with a fit score of ${app.score}. As of ${day} the candidate ${statusWords[app.status]}.`,
          status: "confirmed",
          source: "system",
          note: "",
          updatedAt: "",
        },
      },
    ],
    "system",
    `Application marked ${app.status}`
  )
}

/** Moves an application to `status`. Only a saved status becomes a history fact, so a refused save leaves none. */
export async function moveApplication(id: string, status: ApplicationStatus) {
  const statusChangedAt = new Date().toISOString()
  const saved = await store.updateApplication(id, (latest) => ({
    ...latest,
    status,
    statusChangedAt,
  }))
  await recordApplication(saved).catch((error) =>
    console.error(
      `Saved the status of application ${id}, but not its history fact: ${(error as Error).message}`
    )
  )
  return saved
}
