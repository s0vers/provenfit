import { extractLinks, extractText, getDocumentProxy } from "unpdf"

import { PlainError } from "@/lib/ai/plain"

// A resume is a few hundred kilobytes. This stops a mistaken upload from filling memory.
const maxBytes = 10_000_000

export class UnreadableDocument extends PlainError {}

/**
 * What a file says. `links` are the addresses behind a PDF's words: a resume that prints "GitHub" keeps the
 * address only in a link, and the text alone would lose it.
 */
export type ReadDocument = { text: string; links: string[] }

/** The text of an uploaded PDF, Markdown or plain-text file, and the links behind a PDF's words. */
export async function documentText(file: File): Promise<ReadDocument> {
  if (file.size > maxBytes) throw new UnreadableDocument("That file is over 10 MB.")
  const bytes = new Uint8Array(await file.arrayBuffer())
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
  const read = isPdf
    ? await readPdf(bytes).catch(() => {
        throw new UnreadableDocument("That PDF could not be read.")
      })
    : { text: new TextDecoder().decode(bytes), links: [] }
  // A scanned PDF has pages but no text in them.
  if (!read.text.trim()) throw new UnreadableDocument("That file has no text in it.")
  return read
}

async function readPdf(bytes: Uint8Array): Promise<ReadDocument> {
  const pdf = await getDocumentProxy(bytes)
  const { text } = await extractText(pdf, { mergePages: true })
  // The email and phone are in the text already, and are not links the user would keep.
  const { links } = await extractLinks(pdf)
  return { text, links: [...new Set(links.filter((link) => /^https?:/i.test(link)))] }
}

/** The text a model reads: the document's own, then the links behind its words, one a line. */
export const withLinks = ({ text, links }: ReadDocument) =>
  links.length ? `${text}\n\nLinks in this document:\n${links.join("\n")}` : text
