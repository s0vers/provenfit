import "server-only"

import { improveForAts, scoreResume } from "@/lib/ats"
import { checkClaims } from "@/lib/claims"
import type { Application, KnowledgeBase, ResumeEdit } from "@/lib/domain"
import { currentKnowledgeBase } from "@/lib/knowledge"
import { editResume } from "@/lib/match"
import { StaleApplication, store } from "@/lib/store"
import { startTask } from "@/lib/tasks"

const MAX_VERSIONS = 10

/**
 * Improve, Undo, the ATS score and the claim check each change the resume or report on it, so one runs at a time
 * per application. A second start gets the live task's id and the page follows that instead.
 */
const subjectOf = (id: string) => `application:${id}`

async function load(id: string) {
  const [application, kb] = await Promise.all([
    store.application(id),
    currentKnowledgeBase(),
  ])
  if (!application) throw new Error("Application not found.")
  if (!kb)
    throw new Error("Upload your resume on the User information page first.")
  return { application, kb }
}

/** A score that fails is left unset rather than stale; the page scores it again. */
const rescore = (kb: KnowledgeBase, application: Application) =>
  scoreResume(kb, application).catch(() => undefined)

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The edit owns the resume, its versions, the claim check, and the score. It takes minutes, so the result is
 * applied to the latest saved copy: a letter or status saved meanwhile is kept, and a resume that changed
 * meanwhile is a real conflict.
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
    return { ...latest, ...rest, docs: { ...latest.docs, resume } }
  }

/** Revises the tailored resume by your instruction, or works in the ATS keywords, keeping the version it replaces for undo. */
export function startRevise(id: string, edit: ResumeEdit) {
  return startTask(
    "revise",
    { subject: subjectOf(id), input: edit },
    async (task) => {
      const { application, kb } = await load(id)
      const instruction =
        "improve" in edit ? "Improve the ATS match" : edit.instruction
      let result: {
        docs: Application["docs"]
        note: string
        claimCheck?: Application["claimCheck"]
        ats?: Application["ats"]
      }
      if ("improve" in edit) {
        const improved = await improveForAts(kb, application)
        if (!improved.changed) return { changed: false, note: improved.note }
        result = improved
      } else {
        void task.stage("edit", "running", "Revising the resume")
        result = await editResume(kb, application, instruction)
        void task.stage("edit", "done", "Revised")
      }
      const { docs, note, claimCheck } = result
      const previous = {
        resume: application.docs.resume,
        claimCheck: application.claimCheck,
        instruction,
        note,
        editedAt: new Date().toISOString(),
      }
      await store.updateApplication(
        id,
        onResume(application, {
          resume: docs.resume,
          claimCheck,
          resumeVersions: [
            ...(application.resumeVersions ?? []),
            previous,
          ].slice(-MAX_VERSIONS),
          ats: result.ats ?? (await rescore(kb, { ...application, docs })),
        })
      )
      return { changed: true, note }
    }
  )
}

/** Restores the resume the last AI edit replaced, then scores it again. */
export function startUndo(id: string) {
  return startTask("undo", { subject: subjectOf(id) }, async (task) => {
    const { application, kb } = await load(id)
    const versions = application.resumeVersions ?? []
    const last = versions.at(-1)
    if (!last) throw new Error("There is no edit to undo.")
    void task.stage("undo", "running", `Undoing “${last.instruction}”`)
    const ats = await rescore(kb, {
      ...application,
      docs: { ...application.docs, resume: last.resume },
    })
    await store.updateApplication(
      id,
      onResume(application, {
        resume: last.resume,
        claimCheck: last.claimCheck,
        resumeVersions: versions.slice(0, -1),
        ats,
      })
    )
    void task.stage("undo", "done", "Restored")
    return {}
  })
}

/** Scores the resume PDF against the posting's keywords: for an application without a score, or to rescore. */
export function startAts(id: string) {
  return startTask("ats", { subject: subjectOf(id) }, async () => {
    const { application, kb } = await load(id)
    const ats = await scoreResume(kb, application)
    // A score belongs to the resume it read; one edited meanwhile gets its own score from that edit.
    await store.updateApplication(id, (latest) => {
      if (!same(latest.docs.resume, application.docs.resume))
        throw new StaleApplication()
      return { ...latest, ats }
    })
    return {}
  })
}

/** Runs the claim check again, typically after you edit the letter. */
export function startCheck(id: string) {
  return startTask("check", { subject: subjectOf(id) }, async (task) => {
    const { application, kb } = await load(id)
    void task.stage("check", "running", "Checking every claim")
    const claimCheck = await checkClaims(
      kb,
      application.docs,
      application.runId
    )
    // A check belongs to the documents it read; an edit made meanwhile runs its own.
    await store.updateApplication(id, (latest) => {
      if (!same(latest.docs, application.docs)) throw new StaleApplication()
      return { ...latest, claimCheck }
    })
    const { length } = claimCheck.unsupported
    void task.stage(
      "check",
      "done",
      length
        ? `${length} unsupported ${length === 1 ? "claim" : "claims"}`
        : "Every claim is supported"
    )
    return {}
  })
}

/** 202 with the new task's id, or 409 with the id of the task already running on the subject. */
export const taskResponse = (
  started: { taskId: string } | { conflict: string }
) =>
  "conflict" in started
    ? Response.json({ taskId: started.conflict }, { status: 409 })
    : Response.json({ taskId: started.taskId }, { status: 202 })
