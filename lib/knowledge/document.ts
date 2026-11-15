import { extractText } from "unpdf"

import { PlainError } from "@/lib/ai/plain"

// A resume is a few hundred kilobytes. This stops a mistaken upload from filling memory.
const maxBytes = 10_000_000

export class UnreadableDocument extends PlainError {}

/** The text of an uploaded PDF, Markdown or plain-text file. */
export async function documentText(file: File): Promise<string> {
  if (file.size > maxBytes) throw new UnreadableDocument("That file is over 10 MB.")
  const bytes = new Uint8Array(await file.arrayBuffer())
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
  const text = isPdf
    ? await extractText(bytes, { mergePages: true }).then(
        (read) => read.text,
        () => {
          throw new UnreadableDocument("That PDF could not be read.")
        },
      )
    : new TextDecoder().decode(bytes)
  // A scanned PDF has pages but no text in them.
  if (!text.trim()) throw new UnreadableDocument("That file has no text in it.")
  return text
}
