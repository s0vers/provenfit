import { htmlToText } from "@/lib/web/html"

import { getJson } from "../http"
import { matchesTitle } from "../titles"
import { boardDate, mapItems, readPages, type JobSource } from "./shared"

type ArbeitnowJob = {
  slug: string
  company_name: string
  title: string
  description: string
  remote: boolean
  url: string
  tags: string[]
  job_types: string[]
  location: string
  created_at: number
}

const feed = "https://www.arbeitnow.com/api/job-board-api"
const pages = 3

export const arbeitnow: JobSource = {
  listing: "queried",
  pageOf: (job) => job.url,
  async search({ titles }) {
    const jobs = await readPages(
      async (next) => {
        const data = await getJson<{ data: ArbeitnowJob[]; links?: { next?: string | null } }>(
          next ?? feed,
        )
        const after = data.links?.next ?? ""
        return { items: data.data, next: after.startsWith(feed) ? after : null }
      },
      () => true,
      pages,
    )
    const distinct = [...new Map(jobs.map((job) => [job.slug, job])).values()]
    return mapItems(
      distinct.filter((job) => matchesTitle(job.title, titles)),
      (job) => ({
        source: "arbeitnow",
        externalId: job.slug,
        title: job.title,
        company: job.company_name,
        location: job.location || (job.remote ? "Remote" : ""),
        remote: job.remote,
        url: job.url,
        description: htmlToText(job.description),
        tags: [...job.tags, ...job.job_types],
        salary: "",
        postedAt: boardDate(job.created_at),
      }),
    )
  },
}
