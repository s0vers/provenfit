import { z } from "zod"

import { embed } from "@/lib/embeddings"
import { errorMessage } from "@/lib/pipeline"
import { currentKnowledgeBase } from "@/lib/knowledge"
import { store } from "@/lib/store"

const Body = z.object({
  query: z.string().trim().min(2).max(500),
  mode: z.enum(["hybrid", "dense", "lexical"]).default("hybrid"),
  topK: z.number().int().min(1).max(20).default(6),
  lexicalWeight: z.number().min(0).max(2).optional(),
})

/** Retrieval playground and eval endpoint: the same Postgres hybrid search the reviewer uses, with its trace. */
export async function POST(request: Request) {
  const body = Body.safeParse(await request.json().catch(() => null))
  if (!body.success)
    return Response.json(
      { error: "Type a question of at least two characters." },
      { status: 400 }
    )

  try {
    if (!(await currentKnowledgeBase()))
      return Response.json(
        { error: "Upload your resume first." },
        { status: 400 }
      )
    const started = performance.now()
    const [vector] = await embed([body.data.query], "RETRIEVAL_QUERY")
    const embedMs = performance.now() - started
    const hits = await store.search(vector, body.data.query, body.data.topK, {
      mode: body.data.mode,
      lexicalWeight: body.data.lexicalWeight,
    })
    return Response.json({
      hits,
      embedMs: Math.round(embedMs),
      searchMs: Math.round(performance.now() - started - embedMs),
    })
  } catch (error) {
    return Response.json({ error: errorMessage(error) }, { status: 502 })
  }
}
