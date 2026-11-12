import type { SkillResult } from "@/lib/skills/results"

import { ImportDocumentCard } from "./import-document"

/** The one place a skill result becomes a card. The conversation and the pages both render results through it. */
export function ResultCard({ result }: { result: SkillResult }) {
  switch (result.kind) {
    case "import_document":
      return <ImportDocumentCard result={result} />
  }
}
