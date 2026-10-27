import { improveForAts, scoreResume } from "@/lib/ats"
import {
  editRunning,
  ResumeEditSchema,
  type Application,
  type KnowledgeBase,
} from "@/lib/domain"
import { currentKnowledgeBase } from "@/lib/knowledge"
import { editResume } from "@/lib/match"
import { errorResponse } from "@/lib/pipeline"
import { EditRunning, StaleApplication, store } from "@/lib/store"

export const maxDuration = 300

const MAX_VERSIONS = 10

type Params = { params: Promise<{ id: string }> }

/** A score that fails is left unset rather than stale; the page scores it again. */
const rescore = (kb: KnowledgeBase, application: Application) =>
  scoreResume(kb, application).catch(() => undefined)

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * This route owns the resume, its versions, the claim check, and the score. An edit takes minutes, so the
 * result is applied to the latest saved copy: a letter or status saved meanwhile is kept, and a resume that
 * changed meanwhile is a real conflict.
 */
const onResume =
  (
    read: Application,
    owned: Pick<Application, "claimCheck" | "resumeVersions" | "ats"> & {
      resume: Application["docs"]["resume"]
    }
  ) =>
  (latest: Application): Application => {
    if (
      !same(latest.docs.resume, read.docs.resume) ||
      !same(latest.resumeVersions, read.resumeVersions)
    )
      throw new StaleApplication()
    const { resume, ...rest } = owned
    return {
      ...latest,
      ...rest,
      docs: { ...latest.docs, resume },
      resumeEdit: undefined,
    }
  }

/** Revises the tailored resume by your instruction, keeping the version it replaces for undo. */
export async function POST(request: Request, { params }: Params) {
  const { id } = await params
  const body = ResumeEditSchema.safeParse(
    await request.json().catch(() => null)
  )
  if (!body.success)
    return Response.json(
      { error: "Say what to change, in 3 to 1000 characters." },
      { status: 400 }
    )
  const instruction =
    "improve" in body.data ? "Improve the ATS match" : body.data.instruction
  let claimed = false
  try {
    const [found, kb] = await Promise.all([
      store.application(id),
      currentKnowledgeBase(),
    ])
    if (!found || !kb)
      return Response.json({ error: "Application not found." }, { status: 404 })
    // Every open page reads this mark, so a reload or another tab waits for this edit instead of starting a second.
    const application = await store.updateApplication(id, (latest) => {
      if (editRunning(latest)) throw new EditRunning()
      return {
        ...latest,
        resumeEdit: { instruction, startedAt: new Date().toISOString() },
      }
    })
    claimed = true
    let edit: {
      docs: Application["docs"]
      note: string
      claimCheck?: Application["claimCheck"]
      ats?: Application["ats"]
    }
    if ("improve" in body.data) {
      const improved = await improveForAts(kb, application)
      if (!improved.changed)
        return Response.json({ error: improved.note }, { status: 422 })
      edit = improved
    } else {
      edit = await editResume(kb, application, instruction)
    }
    const { docs, note, claimCheck } = edit
    const previous = {
      resume: application.docs.resume,
      claimCheck: application.claimCheck,
      instruction,
      note,
      editedAt: new Date().toISOString(),
    }
    const owned = {
      resume: docs.resume,
      claimCheck,
      resumeVersions: [...(application.resumeVersions ?? []), previous].slice(
        -MAX_VERSIONS
      ),
      ats: edit.ats ?? (await rescore(kb, { ...application, docs })),
    }
    const saved = await store.updateApplication(
      id,
      onResume(application, owned)
    )
    claimed = false
    return Response.json(saved)
  } catch (error) {
    return errorResponse(error)
  } finally {
    // The saved edit cleared its own mark; an edit that failed or changed nothing clears it here.
    if (claimed)
      await store
        .updateApplication(id, (latest) => ({
          ...latest,
          resumeEdit: undefined,
        }))
        .catch(() => undefined)
  }
}

/** Undoes the last AI edit to the tailored resume. */
export async function DELETE(_request: Request, { params }: Params) {
  const { id } = await params
  try {
    const [application, kb] = await Promise.all([
      store.application(id),
      currentKnowledgeBase(),
    ])
    if (!application || !kb)
      return Response.json({ error: "Application not found." }, { status: 404 })
    if (editRunning(application)) throw new EditRunning()
    const versions = application.resumeVersions ?? []
    const last = versions.at(-1)
    if (!last)
      return Response.json(
        { error: "There is no edit to undo." },
        { status: 409 }
      )
    const owned = {
      resume: last.resume,
      claimCheck: last.claimCheck,
      resumeVersions: versions.slice(0, -1),
      ats: await rescore(kb, {
        ...application,
        docs: { ...application.docs, resume: last.resume },
      }),
    }
    return Response.json(
      await store.updateApplication(id, onResume(application, owned))
    )
  } catch (error) {
    return errorResponse(error)
  }
}
