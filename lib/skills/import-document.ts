import { z } from "zod"

import { generate } from "@/lib/ai/generate"
import { ungrounded } from "@/lib/ai/grounding"
import { withLinks } from "@/lib/knowledge/document"
import { joinRepositories, replaceBase, restatedBy } from "@/lib/knowledge/entries"
import { entryHeader } from "@/lib/knowledge/entry"
import {
  fileUnderEntries,
  ingest,
  nameDocument,
  storedCollection,
  storedResume,
} from "@/lib/knowledge/ingest"
import { afterFactsChanged } from "@/lib/learning/questions"
import { getSetting, setSetting, type Contact } from "@/lib/settings"
import { githubTarget, linkCore, linkKind, newLink, sameLinkAt } from "@/lib/settings/links"
import { links as linksOn, pageChars, pageText } from "@/lib/web/html"
import { readPage } from "@/lib/web/read"

import { defineSkill, type SkillContext } from "./define"
import type { importDocumentResult } from "./results"

const maxChars = 40_000

const system = `You turn a document about one person into facts for their job search.

Write each fact as one statement that stands on its own, in the third person without the person's name:
"Led the design system at Ledgerly from 2021 to 2024." Keep employers, titles, dates, numbers, tools and
outcomes exactly as the document gives them. One role with several achievements becomes several facts, and each
repeats the employer so it can be read alone.

State only what the document says. Do not infer a skill from a job title, add up years, or improve a claim.
Leave out contact details: name, email, phone, address and links are returned separately in "contact".
Some of them may already appear as placeholders such as [EMAIL]; copy a placeholder exactly as written.
In "contact", "title" is what the person calls themselves under their name, such as "Software Engineer".

Keep the document's own parts and their order in "entries": its summary, each group of skills, each role, each
project and each qualification, as the document lists them. Give each its header as the document writes it:
"title" (the role, the project's name, the skill group's label, or the school), "organisation" (the company, the
project's technologies, or the degree), "place", "starts" and "ends" (such as "October 2023" and "Present"), and
"link" (a project's address). Leave a field "" when the document gives none. Put each fact under the entry it is
listed under and nowhere else. Give each role one more fact that states its title, company, place and dates. A
group of skills is one fact: "Languages & Frontend: TypeScript, React, Next.js". A document that is not a resume
can still name a role, as "I was a backend engineer at Acme from 2019 to 2022" does; that is a role entry too.
Put a fact that belongs to no entry in the top-level "facts".

Choose the collection: "resume" for a resume or CV, "profile" for what the person wants or where they can work,
"other" for anything else.`

const extraction = z.object({
  collection: z.enum(["profile", "resume", "other"]),
  facts: z.array(z.string().min(1)),
  entries: z.array(entryHeader.extend({ facts: z.array(z.string().min(1)) })).default([]),
  contact: z.object({ name: z.string(), address: z.string(), title: z.string().default("") }),
})

const headerFields = ["title", "organisation", "place", "starts", "ends", "link"] as const

function grounded(read: z.infer<typeof extraction>, source: string) {
  const leftOut: { text: string; missing: string[] }[] = []
  const keep = (texts: string[]) =>
    texts.filter((fact) => {
      const missing = ungrounded(fact, [source])
      if (missing.length) leftOut.push({ text: fact, missing })
      return !missing.length
    })
  const field = (value: string) => {
    const missing = ungrounded(value, [source])
    if (!missing.length) return value.trim()
    leftOut.push({ text: value, missing })
    return ""
  }
  const entries = read.entries
    .map((entry) => ({
      ...entry,
      ...Object.fromEntries(headerFields.map((name) => [name, field(entry[name])])),
      facts: keep(entry.facts),
    }))
    .filter((entry) => entry.title || entry.facts.length)
  return { facts: keep(read.facts), entries, title: field(read.contact.title), leftOut }
}

const emails = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g
const links = /\b(?:https?:\/\/|www\.)[^\s<>()]+|\b(?:linkedin\.com|github\.com)\/[^\s<>()]+/gi
const phones = /(?:\+|\(\d)[\d\s().-]{7,}\d|\b\d{3}[\s.-]\d{3}[\s.-]\d{4}\b/g

async function rememberContact(text: string) {
  const contact = (await getSetting("contact")) ?? {}
  const found = {
    email: contact.email ?? text.match(emails)?.[0],
    phone: contact.phone ?? text.match(phones)?.[0]?.trim(),
  }
  await setSetting("contact", { ...contact, ...found })
}

const linksIn = (text: string) => [
  ...new Set((text.match(links) ?? []).map((link) => link.replace(/[.,;:!?'"*_]+$/, ""))),
]

export function ownLinks(text: string, contact: Contact, page?: string) {
  const domain = contact.email?.split("@")[1]?.toLowerCase()
  const names = (contact.name ?? "")
    .toLowerCase()
    .split(/\s+/)
    .filter((part) => part.length >= 3)
  const looksOwn = (link: string) => {
    const [host, ...path] = linkCore(link).split("/")
    return (
      linkKind(link) === "linkedin" ||
      "username" in githubTarget(link) ||
      (!path.length && (host === domain || names.some((part) => host.includes(part))))
    )
  }
  const offered: string[] = []
  for (const link of [...(page ? [page] : []), ...linksIn(text).filter(looksOwn)])
    if (sameLinkAt(contact.links ?? [], link) < 0 && sameLinkAt(offered.map(newLink), link) < 0)
      offered.push(link)
  return offered
}

function location(address: string, known: Contact) {
  const read = address.trim()
  if (!read || /^\[[A-Z_\d]+\]$/.test(read)) return undefined
  const same = (value?: string) => value && value.replace(/\W/g, "") === read.replace(/\W/g, "")
  return same(known.email) || same(known.phone) ? undefined : read
}

export async function extractFacts(
  text: string,
  context: SkillContext,
  alsoHide?: string[],
  saved: string[] = [],
) {
  return generate({
    name: "import-document",
    tier: "mid",
    schema: extraction,
    system,
    prompt: [
      text.slice(0, maxChars),
      ...(saved.length
        ? [
            "Facts already saved from this document. Where a fact says what one of these says, write it exactly as it is written here:",
            saved.map((fact) => `- ${fact}`).join("\n"),
          ]
        : []),
    ].join("\n\n"),
    timeoutMs: 90_000,
    ...context,
    alsoHide,
  })
}

export const importDocument = defineSkill({
  name: "import_document",
  description:
    "Save what the user's words or their own web page say about them as facts. Give `text` for words, or `url` for a page, which is read here: do not fetch the page yourself and copy it in.",
  input: z.object({
    name: z.string().min(1),
    text: z.string().min(1).optional(),
    url: z.string().min(1).optional(),
    links: z.array(z.string()).optional(),
    origin: z.enum(["upload", "chat"]),
  }),
  run: async (
    { name, text: given, url, links: behind = [], origin },
    context,
  ): Promise<z.infer<typeof importDocumentResult>> => {
    const page = !given && url ? await readPage(url) : null
    const text = given ?? (page ? pageText(page.html, pageChars) : "")
    const profiles = page
      ? linksOn(page.html, page.url)
          .map((one) => one.url.href)
          .filter((one) => linkKind(one) === "linkedin" || "username" in githubTarget(one))
      : []
    if (!text.trim()) throw new Error("There was nothing to read.")
    const rows = (await getSetting("contact"))?.links ?? []
    const link = rows[sameLinkAt(rows, url ?? name)]?.url ?? url
    if (link) name = link
    const shown = withLinks({ text, links: [...new Set([...behind, ...profiles])] })
    const found = linksIn(shown)
    const offer = async () => ownLinks(shown, (await getSetting("contact")) ?? {}, url)
    const stored = await storedCollection(text)
    if (stored && link) await nameDocument(text, link)
    const earlier = stored === "resume" ? await storedResume(text) : null
    const again = earlier && !earlier.structured ? earlier.facts : null
    if (stored && !again)
      return {
        kind: "import_document",
        name,
        collection: stored,
        facts: [],
        added: 0,
        duplicate: true,
        leftOut: [],
        links: await offer(),
      }
    await rememberContact(text)
    const read = await extractFacts(shown, context, found, again ?? [])
    const { collection, contact } = read
    const { facts, entries, title, leftOut } = grounded(read, shown)
    const known = (await getSetting("contact")) ?? {}
    await setSetting("contact", {
      ...known,
      name: known.name ?? (contact.name.trim() || undefined),
      title: known.title ?? (title || undefined),
      address: known.address ?? location(contact.address, known),
    })
    if (!facts.length && !entries.some((entry) => entry.facts.length))
      return {
        kind: "import_document",
        name,
        collection,
        facts,
        entries,
        added: 0,
        duplicate: false,
        leftOut,
        links: await offer(),
      }
    const document = { collection, origin, name, content: text, facts, entries }
    const saved = again
      ? { ...(await fileUnderEntries({ ...document, collection: "resume" })), duplicate: false }
      : await ingest(document)
    const { added, duplicate } = saved
    if (saved.documentId && entries.length) await joinRepositories(saved.documentId)
    if (added) await afterFactsChanged()
    const {
      known: older,
      gone,
      disagrees,
    } = collection === "resume" && saved.documentId && entries.length
      ? await restatedBy(
          saved.documentId,
          saved.factIds,
          origin === "upload" ? await replaceBase(saved.documentId) : [],
        )
      : { known: [], gone: [], disagrees: [] }
    return {
      kind: "import_document",
      name,
      collection,
      facts,
      entries,
      added,
      duplicate,
      leftOut,
      known: older,
      gone,
      disagrees,
      links: await offer(),
    }
  },
})
