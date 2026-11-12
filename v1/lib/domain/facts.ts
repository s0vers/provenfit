import type { Preferences, Profile } from "@/lib/domain/profile"

export const chunkKinds = [
  "summary",
  "experience",
  "project",
  "skills",
  "education",
  "certifications",
  "about",
  "preferences",
  "note",
  "guidance",
  "history",
] as const
export type ChunkKind = (typeof chunkKinds)[number]

/**
 * How far a fact can be trusted. The judge and the writer only assert confirmed facts; the others are leads,
 * and a retired fact stays in history but leaves retrieval.
 */
export type FactStatus =
  "confirmed" | "inferred" | "stale" | "conflict" | "retired"

/** One atomic fact in the knowledge base. Stored, embedded, and versioned on its own. */
export type Chunk = {
  id: string
  kind: ChunkKind
  title: string
  /** Situates the chunk inside the whole profile; prepended before embedding (contextual retrieval). */
  header: string
  /** Once an LLM-written sentence about the chunk; nothing writes it any more, and it is empty except on old rows. */
  context: string
  text: string
  experienceIndex?: number
  status: FactStatus
  /** Where it came from, such as "resume:cv.pdf", "document:notes.json", "chat", or "preferences". */
  source: string
  /** Why the status is what it is, such as the contradiction a conflict refers to. */
  note: string
  updatedAt: string
}

export type IndexedChunk = Chunk & { vector: number[] }

export type KnowledgeBase = {
  profile: Profile
  preferences: Preferences
  /** Every fact that is not retired. */
  chunks: IndexedChunk[]
  resumeFileName: string
  builtAt: string
}

export type RetrievalHit = {
  chunkId: string
  denseRank: number | null
  lexicalRank: number | null
  denseScore: number
  lexicalScore: number
  fused: number
}

export type FactSnapshot = Pick<
  Chunk,
  "kind" | "title" | "header" | "text" | "status" | "note"
>

/** One entry in a fact's history. Nothing is overwritten without a trace. */
export type FactEvent = {
  id: number
  chunkId: string
  action: "added" | "updated" | "retired"
  source: string
  reason: string
  before: FactSnapshot | null
  after: FactSnapshot | null
  /** The fact's title at the time, or its id if it never had one. */
  title: string
  createdAt: string
}

export type ChangeSummary = {
  added: string[]
  updated: string[]
  retired: string[]
  unchanged: number
  /** Facts whose text changed and were embedded again; everything else kept its vector. */
  embedded: number
  /** Older facts a new one contradicts, now marked as conflicts. */
  conflicts: { id: string; with: string; note: string }[]
  /** The history entries this change wrote, so each one can be shown and undone. */
  eventIds: number[]
}
