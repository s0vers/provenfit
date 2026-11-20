import { query } from "@/lib/db/client"
import { pageText } from "@/lib/web/html"
import { readPage } from "@/lib/web/read"
import { allows, siteRules } from "@/lib/web/robots"

import { jobPostingFromJsonLd } from "./json-ld"
import { ageLimitDays, shelfOf } from "./list"
import { isComplete } from "./posting"
import { markClosed } from "./save"
import { pageCheckedSources } from "./sources"

export async function readPostingPage(link: string) {
  const page = await readPage(link, {
    enough: (html, at) => {
      const stated = jobPostingFromJsonLd(html, at)
      return Boolean(stated && isComplete(stated.posting)) || pageText(html, 400).length >= 300
    },
  })
  return { page, declared: jobPostingFromJsonLd(page.html, page.url) }
}

const pagesAtOnce = 4

export async function checkPostingPages() {
  const due = await query<{ id: string; url: string }>(
    `select j.id, j.url from jobs j
     left join applications a on a.job_id = j.id
     where j.source = any($2) and j.closed_at is null and j.url like 'http%'
       and ${shelfOf("$1")} = 'listed'`,
    [await ageLimitDays(), pageCheckedSources],
  )
  const summary = { checked: 0, closed: 0, failed: 0 }
  let next = 0
  const reader = async () => {
    while (next < due.length) {
      const job = due[next++]
      try {
        const url = new URL(job.url)
        if (!allows(await siteRules(url.origin), url)) continue
        const { declared } = await readPostingPage(job.url)
        summary.checked++
        if (!declared?.closed) continue
        await markClosed(job.id)
        summary.closed++
      } catch {
        summary.failed++
      }
    }
  }
  await Promise.all(Array.from({ length: pagesAtOnce }, reader))
  return summary
}
