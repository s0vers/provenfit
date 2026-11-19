import { extractLinks, extractText, getDocumentProxy } from "unpdf"

import { PlainError } from "@/lib/ai/plain"

const maxBytes = 10_000_000

export class UnreadableDocument extends PlainError {}

export type ReadDocument = { text: string; links: string[] }

export async function documentText(file: File): Promise<ReadDocument> {
  if (file.size > maxBytes) throw new UnreadableDocument("That file is over 10 MB.")
  const bytes = new Uint8Array(await file.arrayBuffer())
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
  const read = isPdf
    ? await readPdf(bytes).catch(() => {
        throw new UnreadableDocument("That PDF could not be read.")
      })
    : { text: new TextDecoder().decode(bytes), links: [] }
  if (!read.text.trim()) throw new UnreadableDocument("That file has no text in it.")
  return read
}

async function readPdf(bytes: Uint8Array): Promise<ReadDocument> {
  const pdf = await getDocumentProxy(bytes)
  const { text } = await extractText(pdf, { mergePages: true })
  const { links } = await extractLinks(pdf)
  return { text, links: [...new Set(links.filter((link) => /^https?:/i.test(link)))] }
}

export const withLinks = ({ text, links }: ReadDocument) =>
  links.length ? `${text}\n\nLinks in this document:\n${links.join("\n")}` : text
