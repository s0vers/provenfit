import { createHash } from "node:crypto"

import { z } from "zod"

import { generate } from "@/lib/ai/generate"
import { stated } from "@/lib/ai/grounding"
import { jobPostingFromJsonLd } from "@/lib/jobs/json-ld"
import { addMatches, rankMatches } from "@/lib/jobs/matches"
import { isComplete, mentionsRemote, type PostingFields } from "@/lib/jobs/posting"
import { savePostings } from "@/lib/jobs/save"
import { findSearch, saveSearch } from "@/lib/jobs/searches"
import { pageText } from "@/lib/web/html"
import { fetchHtml } from "@/lib/web/page"

import { defineSkill, type SkillContext } from "./define"
import type { readPostingResult } from "./results"

// Enough for a long posting, and small enough that one page cannot fill a prompt.
const textChars = 20_000
// Postings the user adds by hand go here unless they name a search. It looks nowhere on its own.
const ownSearch = "Added by you"

const system = `You read one job posting and return its header fields.

Copy each field as the posting states it. Give an empty string for a field the posting does not state; never
guess a company from a web address or a location from a currency. Set "remote" to true only when the posting
says the job can be done remotely.`

const header = z.object({
  title: z.string(),
  company: z.string(),
  location: z.string(),
  remote: z.boolean(),
  salary: z.string(),
})

/**
 * The header fields of a posting given as plain text. The text itself is kept as the description, so the model
 * returns only a few short fields and cannot shorten or rewrite what the posting asks for.
 */
export async function readHeader(text: string, context: SkillContext) {
  const read = await generate({
    name: "read-posting",
    tier: "fast",
    schema: header,
    system,
    prompt: text.slice(0, textChars),
    timeoutMs: 45_000,
    ...context,
  })
  // A field is copied from the posting or it is empty. One the posting does not contain was made up.
  const copied = (value: string) => (stated(value, text) ? value.trim() : "")
  return {
    title: copied(read.title),
    company: copied(read.company),
    location: copied(read.location),
    salary: copied(read.salary),
    remote: read.remote,
  }
}

export class UnreadablePosting extends Error {}

type Read = { fields: PostingFields; url: string; externalId: string; closed: boolean }

async function fromLink(link: string, context: SkillContext): Promise<Read> {
  const page = await fetchHtml(link)
  const url = page.url.href.replace(/#.*$/, "")
  // Many career pages state the posting as structured data, which needs no model and cannot be misread.
  const declared = jobPostingFromJsonLd(page.html, page.url)
  if (declared && isComplete(declared.posting))
    return { fields: declared.posting, url, externalId: url, closed: declared.closed }

  const text = pageText(page.html, textChars)
  if (text.length < 300)
    throw new UnreadablePosting(
      "That page shows no posting without JavaScript. Paste the posting's text instead.",
    )
  const read = await readHeader(text, context)
  return {
    fields: { ...read, postedAt: declared?.posting.postedAt ?? "", description: text },
    url,
    externalId: url,
    closed: declared?.closed ?? false,
  }
}

async function fromText(text: string, context: SkillContext): Promise<Read> {
  const read = await readHeader(text, context)
  return {
    fields: { ...read, postedAt: "", description: text.trim().slice(0, textChars) },
    url: "",
    // The same text pasted twice is the same posting.
    externalId: createHash("sha256").update(text.trim()).digest("hex").slice(0, 32),
    closed: false,
  }
}

export const readPosting = defineSkill({
  name: "read_posting",
  description:
    "Add a job the user found themselves, from a link to its posting or from the posting's pasted text, so it can be reviewed and written for like any other. Give exactly one of link or text. Follow it with review_job.",
  input: z
    .object({
      link: z.string().min(1).optional(),
      text: z.string().min(200).optional(),
      search: z.string().min(1).max(60).optional(),
    })
    .refine((input) => Boolean(input.link) !== Boolean(input.text), "Give a link or the text."),
  run: async (
    { link, text, search: name },
    context,
  ): Promise<z.infer<typeof readPostingResult>> => {
    const { fields, url, externalId, closed } = link
      ? await fromLink(link, context)
      : await fromText(text!, context)
    if (!fields.title)
      throw new UnreadablePosting("No job title could be read from that. Is it a job posting?")

    const search =
      (await findSearch(name ?? ownSearch)) ??
      (await saveSearch(name ?? ownSearch, { titles: [fields.title], sources: [] }))
    const { jobIds } = await savePostings([
      {
        ...fields,
        remote: fields.remote || mentionsRemote(fields.location),
        source: "pasted",
        externalId,
        url,
        tags: [],
      },
    ])
    await addMatches(search.id, jobIds)
    await rankMatches(search.id)
    const { title, company, location, remote, salary } = fields
    return {
      kind: "read_posting",
      search: search.name,
      jobId: jobIds[0],
      title,
      company,
      location,
      remote,
      salary,
      url,
      closed,
    }
  },
})
