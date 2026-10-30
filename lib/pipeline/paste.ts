import "server-only"

import { createHash } from "node:crypto"

import type { PasteEvent, Warnings } from "@/lib/domain"
import { readPastedJob, type PastedJob } from "@/lib/jobs/pasted"
import { currentKnowledgeBase } from "@/lib/knowledge"
import { judge, withModelSlot } from "@/lib/match"
import { embedPostings } from "@/lib/pipeline/embed"
import { createApplication } from "@/lib/pipeline/write"
import { requirementsFor } from "@/lib/requirements"
import { newId } from "@/lib/store"
import { fallible, startTask } from "@/lib/tasks"

/** One paste per posting: a double click, or the same link sent again while it runs, follows the live task. */
const pasteSubject = (input: PastedJob) =>
  `paste:${createHash("sha256")
    .update(
      input.kind === "link"
        ? input.url
        : input.kind === "text"
          ? input.text
          : input.bytes
    )
    .digest("hex")
    .slice(0, 32)}`

/** The file's bytes live only in this closure; the task row keeps what identifies the paste. */
export function startPaste(input: PastedJob) {
  return startTask(
    "paste",
    {
      subject: pasteSubject(input),
      input:
        input.kind === "link"
          ? { kind: "link", url: input.url }
          : input.kind === "file"
            ? { kind: "file", name: input.name }
            : { kind: "text" },
    },
    // One slot covers the paste's review and write, which run at the same time inside it.
    (task) =>
      withModelSlot(async () => {
        for await (const event of tailorPastedJob(input)) {
          if (event.type === "done")
            return { applicationId: event.applicationId }
          void task.stage(event.stage, "running", event.detail)
        }
        throw new Error("The paste ended without an application.")
      })
  )
}

/** A job the candidate found elsewhere gets the same review and grounded documents a search match gets. */
async function* tailorPastedJob(input: PastedJob): AsyncGenerator<PasteEvent> {
  const kb = await currentKnowledgeBase()
  if (!kb)
    throw new Error("Upload your resume on the User information page first.")
  const traceId = newId()
  yield { type: "stage", stage: "read", detail: "Reading the posting" }
  const job = await readPastedJob(input, traceId)
  const [{ vector }] = (await embedPostings([job])).postings
  yield {
    type: "stage",
    stage: "review",
    detail: `Pulling out what ${job.company || "the employer"} requires`,
  }
  await fallible("review", "requirements-missing", () =>
    requirementsFor([job], traceId)
  )
  yield {
    type: "stage",
    stage: "write",
    detail: "Reviewing fit and writing the letter and resume",
  }
  // A failed review must not cost the documents; a score of 0 is one the UI already hides.
  const warnings: Warnings = {}
  const score = fallible(
    "review",
    "score-missing",
    async () => (await judge(kb, job, vector, traceId)).score,
    warnings
  ).then((score) => score ?? 0)
  yield {
    type: "done",
    applicationId: await createApplication(
      traceId,
      job,
      vector,
      score,
      kb,
      warnings
    ),
  }
}
