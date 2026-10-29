import { z } from "zod"

import { embed } from "@/lib/embeddings"
import { createApplication, errorMessage } from "@/lib/pipeline"
import { currentKnowledgeBase } from "@/lib/knowledge"
import { jobText } from "@/lib/rag/retrieve"
import { store } from "@/lib/store"
import { liveTask } from "@/lib/tasks"

export const maxDuration = 120

const Body = z.object({ runId: z.string().min(1), jobId: z.string().min(1) })

/** Writes a cover letter and tailored resume on demand for a posting below the automatic threshold. */
export async function POST(request: Request) {
  const body = Body.safeParse(await request.json().catch(() => null))
  if (!body.success)
    return Response.json({ error: "Missing run or job." }, { status: 400 })
  try {
    const [kb, run] = await Promise.all([
      currentKnowledgeBase(),
      store.run(body.data.runId),
    ])
    const job = run?.jobs.find((j) => j.id === body.data.jobId)
    if (!kb || !run || !job)
      return Response.json(
        { error: "That posting is no longer available." },
        { status: 404 }
      )
    // The search saves its whole run as it goes, which would erase an application written in the meantime.
    if (run.status === "running")
      return Response.json(
        {
          error: "That search is still running. Try again when it finishes.",
          taskId: (await liveTask("search"))?.id ?? null,
        },
        { status: 409 }
      )
    const [vector] = await embed([jobText(job)], "RETRIEVAL_QUERY")
    const applicationId = await createApplication(
      run.id,
      job,
      vector,
      run.judged[job.id]?.score ?? 0,
      kb
    )
    const latest = (await store.run(run.id)) ?? run
    latest.applications[job.id] = applicationId
    await store.saveRun(latest)
    return Response.json({ applicationId })
  } catch (error) {
    return Response.json({ error: errorMessage(error) }, { status: 502 })
  }
}
