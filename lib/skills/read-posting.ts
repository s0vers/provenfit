import { createHash } from "node:crypto"

import { z } from "zod"

import { PlainError } from "@/lib/ai/plain"
import { generate } from "@/lib/ai/generate"
import { untrusted } from "@/lib/ai/untrusted"
import { stated } from "@/lib/ai/grounding"
import { jobPostingFromJsonLd } from "@/lib/jobs/json-ld"
import { samePage } from "@/lib/jobs/boards/site"
import { findJobByLink, findPastedJob, markAdded, pinJob, storedPosting } from "@/lib/jobs/job"
import { rankJobs } from "@/lib/jobs/matches"
import { isComplete, mentionsRemote, type PostingFields } from "@/lib/jobs/posting"
import { markClosed, savePostings } from "@/lib/jobs/save"
import { pageText } from "@/lib/web/html"
import { readPage } from "@/lib/web/read"

import { defineSkill, type SkillContext } from "./define"
import type { readPostingResult } from "./results"

const textChars = 20_000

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

export async function readHeader(text: string, context: SkillContext) {
  const posting = untrusted("job_posting", text.slice(0, textChars))
  const read = await generate({
    name: "read-posting",
    tier: "fast",
    schema: header,
    system: `${system}\n\n${posting.rule}`,
    prompt: posting.block,
    timeoutMs: 45_000,
    ...context,
  })
  const copied = (value: string) => (stated(value, text) ? value.trim() : "")
  return {
    title: copied(read.title),
    company: copied(read.company),
    location: copied(read.location),
    salary: copied(read.salary),
    remote: read.remote,
  }
}

class UnreadablePosting extends PlainError {}

type Read = { fields: PostingFields; url: string; externalId: string; closed: boolean }

async function fromLink(link: string, context: SkillContext): Promise<Read> {
  const page = await readPage(link, {
    enough: (html, at) => {
      const stated = jobPostingFromJsonLd(html, at)
      return Boolean(stated && isComplete(stated.posting)) || pageText(html, 400).length >= 300
    },
  })
  const url = samePage(page.url)
  const declared = jobPostingFromJsonLd(page.html, page.url)
  if (declared && isComplete(declared.posting))
    return { fields: declared.posting, url, externalId: url, closed: declared.closed }

  const text = pageText(page.html, textChars)
  if (text.length < 300)
    throw new UnreadablePosting(
      "No posting could be read from that page, even in a browser. Paste the posting's text instead.",
    )
  const read = await readHeader(text, context)
  return {
    fields: { ...read, postedAt: declared?.posting.postedAt ?? "", description: text },
    url,
    externalId: url,
    closed: declared?.closed ?? false,
  }
}

export const pastedKey = (text: string) =>
  createHash("sha256").update(text.trim()).digest("hex").slice(0, 32)

async function fromText(text: string, context: SkillContext): Promise<Read> {
  const read = await readHeader(text, context)
  return {
    fields: { ...read, postedAt: "", description: text.trim().slice(0, textChars) },
    url: "",
    externalId: pastedKey(text),
    closed: false,
  }
}

export const readPosting = defineSkill({
  name: "read_posting",
  description:
    "Add a job the user found, from a link to its posting or its pasted text. Give exactly one of link or text. Follow it with review_job with the jobId it returns.",
  input: z
    .object({
      link: z.string().min(1).optional(),
      text: z.string().min(200).optional(),
    })
    .refine((input) => Boolean(input.link) !== Boolean(input.text), "Give a link or the text."),
  run: async ({ link, text }, context): Promise<z.infer<typeof readPostingResult>> => {
    const known = link ? await findJobByLink(link) : await findPastedJob(pastedKey(text!))
    const stored = known && (await storedPosting(known))
    if (known && stored) {
      await pinJob(known, true)
      await markAdded(known)
      return { kind: "read_posting", jobId: known, ...stored }
    }

    const { fields, url, externalId, closed } = link
      ? await fromLink(link, context)
      : await fromText(text!, context)
    if (!fields.title)
      throw new UnreadablePosting("No job title could be read from that. Is it a job posting?")

    const { saved, jobIds } = await savePostings([
      {
        ...fields,
        remote: fields.remote || mentionsRemote(fields.location),
        source: "pasted",
        externalId,
        url,
        tags: [],
      },
    ])
    await pinJob(jobIds[0], true)
    await markAdded(jobIds[0])
    if (!saved) {
      const found = await storedPosting(jobIds[0])
      if (found) return { kind: "read_posting", jobId: jobIds[0], ...found }
    }
    if (closed) await markClosed(jobIds[0])
    await rankJobs(jobIds)
    const { title, company, location, remote, salary } = fields
    return {
      kind: "read_posting",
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
