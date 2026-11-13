import { decodeEntities, htmlToText } from "@/lib/web/html"

import { readPage } from "@/lib/web/read"

import { getJson } from "../http"
import { siteDescription, sitePostings } from "./site"

/** The hiring systems that host a board for each company and answer for it by its slug. */
export const hosted = ["greenhouse", "lever", "ashby"] as const
export type Hosted = (typeof hosted)[number]

/** A board is hosted on one of those, or is the company's own careers page, whose slug is its address. */
export const systems = [...hosted, "site"] as const
export type System = (typeof systems)[number]

/**
 * One open job on a company's board. Its description is fetched only once a search keeps it, unless reading
 * the listing already gave it.
 */
export type Listing = {
  jobId: string
  title: string
  location: string
  remote: boolean
  url: string
  postedAt: string
  description?: string
}

type SystemApi = {
  label: string
  list: (slug: string) => Promise<Listing[]>
  /** A describer lives for one batch, so Ashby, which has no per-job endpoint, reads each board once per batch. */
  describer: () => (slug: string, jobId: string) => Promise<string>
}

const iso = (value: string | number | null | undefined) => {
  if (value === null || value === undefined || value === "") return ""
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? "" : date.toISOString()
}

const remote = /remote/i
const part = encodeURIComponent

type GreenhouseJob = {
  id: number
  title: string
  absolute_url: string
  location?: { name?: string } | null
  first_published?: string | null
  updated_at?: string | null
  metadata?: { name: string; value: unknown }[] | null
}
type LeverPosting = {
  id: string
  text: string
  hostedUrl: string
  createdAt?: number
  workplaceType?: string
  categories?: { location?: string; allLocations?: string[] }
  descriptionPlain?: string
  lists?: { text: string; content: string }[]
  additionalPlain?: string
}
type AshbyJob = {
  id: string
  title: string
  jobUrl: string
  location?: string
  secondaryLocations?: { location?: string }[]
  isRemote?: boolean
  workplaceType?: string | null
  isListed?: boolean
  publishedAt?: string
  descriptionPlain?: string
  descriptionHtml?: string
}

const leverText = (posting: LeverPosting) =>
  [
    posting.descriptionPlain ?? "",
    ...(posting.lists ?? []).map((list) => `${list.text}\n${htmlToText(list.content)}`),
    posting.additionalPlain ?? "",
  ]
    .map((text) => text.trim())
    .filter(Boolean)
    .join("\n")

const ashbyBoard = (slug: string) =>
  getJson<{ jobs: AshbyJob[] }>(`https://api.ashbyhq.com/posting-api/job-board/${part(slug)}`)

export const systemApis: Record<System, SystemApi> = {
  greenhouse: {
    label: "Greenhouse",
    async list(slug) {
      const data = await getJson<{ jobs: GreenhouseJob[] }>(
        `https://boards-api.greenhouse.io/v1/boards/${part(slug)}/jobs`,
      )
      return data.jobs
        .filter((job) => job.id && job.title && job.absolute_url)
        .map((job) => {
          const location = job.location?.name?.trim() ?? ""
          const workplace = job.metadata?.find((field) => /workplace/i.test(field.name))?.value
          return {
            jobId: String(job.id),
            title: job.title.trim(),
            location,
            remote: remote.test(location) || remote.test(String(workplace)),
            url: job.absolute_url,
            postedAt: iso(job.first_published ?? job.updated_at),
          }
        })
    },
    // The content field is HTML whose tags are themselves entity-escaped, so it is decoded before the tags go.
    describer: () => async (slug, jobId) => {
      const job = await getJson<{ content?: string }>(
        `https://boards-api.greenhouse.io/v1/boards/${part(slug)}/jobs/${part(jobId)}`,
      )
      return htmlToText(decodeEntities(job.content ?? ""))
    },
  },
  lever: {
    label: "Lever",
    async list(slug) {
      const data = await getJson<LeverPosting[]>(
        `https://api.lever.co/v0/postings/${part(slug)}?mode=json`,
      )
      return data
        .filter((posting) => posting.id && posting.text && posting.hostedUrl)
        .map((posting) => {
          const location = (
            posting.categories?.allLocations?.join(", ") ||
            posting.categories?.location ||
            ""
          ).trim()
          return {
            jobId: posting.id,
            title: posting.text.trim(),
            location,
            remote: posting.workplaceType === "remote" || remote.test(location),
            url: posting.hostedUrl,
            postedAt: iso(posting.createdAt),
          }
        })
    },
    describer: () => async (slug, jobId) =>
      leverText(
        await getJson<LeverPosting>(
          `https://api.lever.co/v0/postings/${part(slug)}/${part(jobId)}`,
        ),
      ),
  },
  ashby: {
    label: "Ashby",
    async list(slug) {
      const data = await ashbyBoard(slug)
      return data.jobs
        .filter((job) => job.isListed !== false && job.id && job.title && job.jobUrl)
        .map((job) => {
          const location = [job.location, ...(job.secondaryLocations ?? []).map((s) => s.location)]
            .filter(Boolean)
            .join(", ")
          return {
            jobId: job.id,
            title: job.title.trim(),
            location,
            remote:
              Boolean(job.isRemote) ||
              remote.test(job.workplaceType ?? "") ||
              remote.test(location),
            url: job.jobUrl,
            postedAt: iso(job.publishedAt),
          }
        })
    },
    describer: () => {
      const read = new Map<string, Promise<Map<string, string>>>()
      return async (slug, jobId) => {
        if (!read.has(slug))
          read.set(
            slug,
            ashbyBoard(slug).then(
              (board) =>
                new Map(
                  board.jobs.map((job) => [
                    job.id,
                    job.descriptionPlain?.trim() || htmlToText(job.descriptionHtml ?? ""),
                  ]),
                ),
            ),
          )
        const text = (await read.get(slug)!).get(jobId)
        if (text === undefined) throw new Error("No longer on the board")
        return text
      }
    },
  },
  site: {
    label: "Company site",
    list: async (address) => (await sitePostings(await readPage(address))).listings,
    describer: () => (_, url) => siteDescription(url),
  },
}
