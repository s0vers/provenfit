import { htmlToText } from "@/lib/web/html"

import { getJson } from "../http"
import { matchesTitle, titleWords } from "../titles"
import { boardDate, mapItems, money, perTitle, type JobSource } from "./shared"

type RemoteOkJob = {
  id: string
  date: string
  company: string
  position: string
  tags?: string[]
  description: string
  location: string
  salary_min?: number
  salary_max?: number
  url: string
}

const fixMojibake = (text: string) =>
  /Ã.|â€/.test(text) ? Buffer.from(text, "latin1").toString("utf8") : text

export const remoteok: JobSource = {
  listing: "queried",
  pageOf: (job) => `https://remoteok.com/remote-jobs/${encodeURIComponent(job.externalId)}`,
  search: ({ titles }) =>
    perTitle(titles, async (title) => {
      let jobs: RemoteOkJob[] = []
      for (const tag of titleWords(title)) {
        const data = await getJson<(RemoteOkJob | { legal: string })[]>(
          `https://remoteok.com/api?tag=${encodeURIComponent(tag)}`,
        )
        jobs = data.filter(
          (job): job is RemoteOkJob =>
            "position" in job && matchesTitle(fixMojibake(job.position), [title]),
        )
        if (jobs.length) break
      }
      return mapItems(jobs, (job) => ({
        source: "remoteok",
        externalId: String(job.id),
        title: fixMojibake(job.position),
        company: fixMojibake(job.company),
        location: job.location || "Remote",
        remote: true,
        url: job.url,
        description: htmlToText(fixMojibake(job.description)),
        tags: job.tags ?? [],
        salary: money(job.salary_min, job.salary_max),
        postedAt: boardDate(job.date),
      }))
    }),
}
