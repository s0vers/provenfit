import type { Metadata } from "next"
import { connection } from "next/server"

import { DetailList } from "@/components/detail-list"
import { PageHeader } from "@/components/page-header"
import { Card, CardContent } from "@/components/ui/card"
import { aiSetup, providerLabels } from "@/lib/ai"
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL } from "@/lib/embedding-config"
import { store } from "@/lib/store"

export const metadata: Metadata = { title: "System" }

export default async function SystemPage() {
  await connection()
  const system = await store.system().catch(() => null)
  const ai = aiSetup()
  const rows = [
    ["Model provider", ai.ok ? providerLabels[ai.provider] : "Not set up"],
    ...(ai.ok
      ? [
          ["Reviews and chat", ai.models.smart],
          ["Fact extraction", ai.models.mid],
          ["Bulk steps and writing", ai.models.fast],
          ["Web search", ai.webSearch ? "Available" : "Not available"],
        ]
      : []),
    [
      "Embeddings",
      `${EMBEDDING_MODEL}, ${EMBEDDING_DIMENSIONS}-d, on this machine`,
    ],
    [
      "Vector store",
      system
        ? `Postgres ${system.postgres} + pgvector ${system.pgvector}, HNSW`
        : "Postgres unreachable",
    ],
    [
      "Indexed vectors",
      system ? system.vectors.toLocaleString("en-US") : "unknown",
    ],
  ]
  return (
    <>
      <PageHeader title="System" />
      <Card size="sm" className="max-w-2xl">
        <CardContent>
          <DetailList rows={rows} />
        </CardContent>
      </Card>
    </>
  )
}
