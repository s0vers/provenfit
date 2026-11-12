import { z } from "zod"

import { findDocument } from "@/lib/applications"
import { documentKinds, pdfPath } from "@/lib/applications/document"
import { findSearch } from "@/lib/jobs/searches"

import { defineTool } from "./define"

export const makePdf = defineTool({
  name: "make_pdf",
  description:
    "Get the link to a written resume, CV or cover letter as a PDF, with the user's contact details added. The document must have been written first.",
  input: z.object({
    search: z.string().min(1),
    jobId: z.uuid(),
    kind: z.enum(documentKinds),
  }),
  output: z.object({ path: z.string() }),
  run: async ({ search: name, jobId, kind }) => {
    const search = await findSearch(name)
    if (!search || !(await findDocument(search.id, jobId, kind)))
      throw new Error(`No ${kind.replace("_", " ")} has been written for that posting yet.`)
    return { path: pdfPath(search.name, jobId, kind) }
  },
})
