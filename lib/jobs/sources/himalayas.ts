import { htmlToText } from "@/lib/web/html"

import { getJson } from "../http"
import { matchesTitle } from "../titles"
import { boardDate, mapItems, money, perTitle, readPages, type JobSource } from "./shared"

type HimalayasJob = {
  title: string
  excerpt: string
  companyName: string
  minSalary?: number | null
  maxSalary?: number | null
  currency?: string
  seniority?: string | string[]
  locationRestrictions?: string[]
  categories?: string[]
  description: string
  pubDate: number
  applicationLink: string
  guid: string
}

const titleCase = (text: string) => text.replace(/\b\w/g, (letter) => letter.toUpperCase())

export const himalayas: JobSource = {
  search({ titles, country }) {
    const where = country ? `&country=${encodeURIComponent(titleCase(country))}` : ""
    return perTitle(titles, async (title) => {
      // Search results come 20 to a page, numbered from 1.
      const jobs = await readPages(
        async (page) => {
          const data = await getJson<{
            jobs: HimalayasJob[]
            offset?: number
            totalCount?: number
          }>(
            `https://himalayas.app/jobs/api/search?q=${encodeURIComponent(title)}${where}${page ? `&page=${page}` : ""}`,
          )
          const seen = (data.offset ?? 0) + data.jobs.length
          return {
            items: data.jobs,
            next:
              data.jobs.length && seen < (data.totalCount ?? 0)
                ? String(Number(page ?? 1) + 1)
                : null,
          }
        },
        (job) => matchesTitle(job.title, [title]),
      )
      return mapItems(jobs, (job) => ({
        source: "himalayas",
        externalId: job.guid,
        title: job.title,
        company: job.companyName,
        location: job.locationRestrictions?.length
          ? job.locationRestrictions.join(", ")
          : "Worldwide",
        remote: true,
        url: job.applicationLink || job.guid,
        description: htmlToText(job.description || job.excerpt),
        tags: [
          ...(job.categories ?? []).map((category) => category.replace(/-/g, " ")),
          ...(job.seniority ? [String(job.seniority)] : []),
        ],
        salary: money(job.minSalary, job.maxSalary, job.currency),
        postedAt: boardDate(job.pubDate),
      }))
    })
  },
}
