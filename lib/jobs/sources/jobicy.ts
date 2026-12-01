import { htmlToText } from "@/lib/web/html"

import { getJson } from "../http"
import { matchesTitle, titleWords } from "../titles"
import { boardDate, mapItems, money, perTitle, readPages, type JobSource } from "./shared"

type JobicyJob = {
  id: number
  url: string
  jobTitle: string
  companyName: string
  jobIndustry?: string[]
  jobType?: string[]
  jobGeo: string
  jobLevel?: string
  jobExcerpt: string
  jobDescription: string
  pubDate: string
  annualSalaryMin?: number
  annualSalaryMax?: number
  salaryCurrency?: string
}

export const jobicy: JobSource = {
  listing: "queried",
  search: ({ titles, regions, anywhere }) =>
    perTitle(titles, async (title) => {
      const geos = [
        ...(regions?.some((region) => /^(asia|apac)$/i.test(region)) ? ["&geo=apac"] : []),
        ...(anywhere ? ["&geo=anywhere"] : []),
      ]
      const tag = titleWords(title).join(" ")
      const read = async (geo: string) =>
        readPages(
          async (cursor) => {
            const data = await getJson<{
              jobs?: JobicyJob[]
              hasMore?: boolean
              nextCursor?: string | null
            }>(
              `https://jobicy.com/api/v2/remote-jobs?count=50&tag=${encodeURIComponent(tag)}${geo}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
            )
            return { items: data.jobs ?? [], next: (data.hasMore && data.nextCursor) || null }
          },
          (job) => matchesTitle(htmlToText(job.jobTitle), [title]),
        )
      const jobs = [
        ...new Map(
          (await Promise.all((geos.length ? geos : [""]).map(read)))
            .flat()
            .map((job) => [job.id, job]),
        ).values(),
      ]
      return mapItems(jobs, (job) => ({
        source: "jobicy",
        externalId: String(job.id),
        title: htmlToText(job.jobTitle),
        company: job.companyName,
        location: job.jobGeo || "Remote",
        remote: true,
        url: job.url,
        description: htmlToText(job.jobDescription || job.jobExcerpt),
        tags: [
          ...(job.jobIndustry ?? []),
          ...(job.jobType ?? []),
          ...(job.jobLevel ? [job.jobLevel] : []),
        ].map(htmlToText),
        salary: money(job.annualSalaryMin, job.annualSalaryMax, job.salaryCurrency),
        postedAt: boardDate(job.pubDate),
      }))
    }),
}
