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
import { linkCore, linkKind, newLink, sameLinkAt } from "@/lib/settings/links"
import { callTool } from "@/lib/tools"

import { defineSkill, type SkillContext } from "./define"
import type { importDocumentResult } from "./results"

// A long CV fits well inside this; anything longer is cut so one upload cannot fill the model's context.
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
  // A model that cannot give the structure still gives the facts, stored with no entry as before.
  entries: z.array(entryHeader.extend({ facts: z.array(z.string().min(1)) })).default([]),
  contact: z.object({ name: z.string(), address: z.string(), title: z.string().default("") }),
})

const headerFields = ["title", "organisation", "place", "starts", "ends", "link"] as const

/**
 * What the model read, kept only where the document says it. A fact that names a number, tool or employer the
 * document does not is left out and shown to the user, who can add it by hand if it is true. So is a header
 * field: an entry keeps its place in the order with that field empty.
 */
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

/**
 * The email and phone in a document, found on this machine and saved as the user's contact details before the
 * model is asked anything, so the model call that follows already hides them. Links are not saved: a page names
 * other people's links too. The model call hides them for that call alone, and the card offers the user's own.
 */
async function rememberContact(text: string) {
  const contact = (await getSetting("contact")) ?? {}
  const found = {
    email: contact.email ?? text.match(emails)?.[0],
    phone: contact.phone ?? text.match(phones)?.[0]?.trim(),
  }
  await setSetting("contact", { ...contact, ...found })
}

/** The links a document holds, each once. One written at the end of a sentence loses its full stop. */
const linksIn = (text: string) => [
  ...new Set((text.match(links) ?? []).map((link) => link.replace(/[.,;:!?'"*_]+$/, ""))),
]

/**
 * The links to offer as rows of the user's own after reading a document: the page's own address when one was
 * read, then the links in its text that look like the user's profiles. That is a LinkedIn profile, a GitHub account, or a site
 * with no path on the email's domain or named for the user. It guesses, so nothing is added until the user
 * clicks. A link already in the list is not offered.
 */
export function ownLinks(text: string, contact: Contact, page?: string) {
  const domain = contact.email?.split("@")[1]?.toLowerCase()
  const names = (contact.name ?? "")
    .toLowerCase()
    .split(/\s+/)
    .filter((part) => part.length >= 3)
  const looksOwn = (link: string) => {
    const [host, ...path] = linkCore(link).split("/")
    return (
      linkKind(link) !== "site" ||
      (!path.length && (host === domain || names.some((part) => host.includes(part))))
    )
  }
  const offered: string[] = []
  for (const link of [...(page ? [page] : []), ...linksIn(text).filter(looksOwn)])
    if (sameLinkAt(contact.links ?? [], link) < 0 && sameLinkAt(offered.map(newLink), link) < 0)
      offered.push(link)
  return offered
}

/**
 * The address the model read, or undefined. A model asked for an address on a resume that has none answers with
 * the nearest thing in the header: a placeholder, which is restored as the email, or the email itself.
 */
function location(address: string, known: Contact) {
  const read = address.trim()
  if (!read || /^\[[A-Z_\d]+\]$/.test(read)) return undefined
  const same = (value?: string) => value && value.replace(/\W/g, "") === read.replace(/\W/g, "")
  return same(known.email) || same(known.phone) ? undefined : read
}

/**
 * The model step on its own, which is what the skill's eval measures. It stores no facts. `saved` are the facts
 * already stored from this text, whose words a fact that says the same keeps, so it keeps its id too.
 */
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
    /** The addresses behind a PDF's words, read beside its text. */
    links: z.array(z.string()).optional(),
    origin: z.enum(["upload", "chat"]),
  }),
  run: async (
    { name, text: given, url, links: behind = [], origin },
    context,
  ): Promise<z.infer<typeof importDocumentResult>> => {
    // A page is read here and not copied in by the model: copying it costs a second pass through the model,
    // and the facts would then be checked against the model's copy and not against the page.
    const text = given ?? (url ? (await callTool("fetch_page", { url })).text : "")
    if (!text.trim()) throw new Error("There was nothing to read.")
    // A page, or a document read for one of the user's links, is named by its address, as the link is stored,
    // so its facts are listed under that link however it was reached.
    const rows = (await getSetting("contact"))?.links ?? []
    const link = rows[sameLinkAt(rows, url ?? name)]?.url ?? url
    if (link) name = link
    // The model reads the links behind the words too, but the document is known by its own text.
    const shown = withLinks({ text, links: behind })
    const found = linksIn(shown)
    const offer = async () => ownLinks(shown, (await getSetting("contact")) ?? {}, url)
    // The same text was read before, so its facts are already stored and there is nothing to pay for, unless it
    // is a resume stored before its parts were read: that is read once more, and keeps the facts it gave.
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
    // The name and address can only be read by the model, so they are hidden from the next call on.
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
    // New facts change what is close and may prove what reviews left open.
    if (added) await afterFactsChanged()
    // A resume with entries is the user's base from now on. Older facts that say what it says, and the facts of
    // the one it replaces that it does not, are offered for retiring, and nothing is retired until then.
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
