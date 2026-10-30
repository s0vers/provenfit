import "server-only"

import { ingestDocument } from "@/lib/knowledge/document"
import { ingestResume } from "@/lib/knowledge/resume"
import type { Upload } from "@/lib/knowledge/sources"
import { startTask } from "@/lib/tasks"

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
