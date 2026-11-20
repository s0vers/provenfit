import { htmlToText } from "@/lib/web/html"

import { getJson } from "../http"
import { boardDate, mapItems, type JobSource } from "./shared"

type RemotiveJob = {
  id: number
  url: string
  title: string
  company_name: string
  tags?: string[]
  publication_date: string
  candidate_required_location: string
  salary?: string
  description: string
}

export const remotive: JobSource = {
  listing: "whole",
  async read() {
    const data = await getJson<{ jobs: RemotiveJob[] }>("https://remotive.com/api/remote-jobs")
    return mapItems(data.jobs, (job) => ({
      source: "remotive",
      externalId: String(job.id),
      title: job.title,
      company: job.company_name,
      location: job.candidate_required_location || "Remote",
      remote: true,
      url: job.url,
      description: htmlToText(job.description),
      tags: job.tags ?? [],
      salary: job.salary ?? "",
      postedAt: boardDate(job.publication_date),
    }))
  },
}
