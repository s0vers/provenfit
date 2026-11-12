import "server-only"

import type { KnowledgeBase } from "@/lib/domain"
import { refreshEmbeddings } from "@/lib/knowledge/embedding"
import { store } from "@/lib/store"

/** The stored knowledge base, with any fact embedded by an older embedding model embedded again first. */
export async function currentKnowledgeBase(): Promise<KnowledgeBase | null> {
  await refreshEmbeddings()
  return store.knowledgeBase()
}
