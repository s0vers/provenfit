import { query } from "@/lib/db/client"
import { pageStatus } from "@/lib/web/page"
import { allows, siteRules } from "@/lib/web/robots"

import { ageLimitDays, shelfOf } from "./list"
import { markClosed } from "./save"
import { pageCheckedSources } from "./sources"

const gone = new Set([404, 410])
const pagesAtOnceEachSite = 2

export async function checkFeedPages() {
  const age = await ageLimitDays()
  const summary = { checked: 0, closed: 0, failed: 0 }
  const checkSource = async ({ id, pageOf }: (typeof pageCheckedSources)[number]) => {
    const due = await query<{ id: string; external_id: string; url: string }>(
      `select j.id, j.external_id, j.url from jobs j
       left join applications a on a.job_id = j.id
       where j.source = $2 and j.closed_at is null and ${shelfOf("$1")} = 'listed'`,
      [age, id],
    )
    let next = 0
    const reader = async () => {
      while (next < due.length) {
        const job = due[next++]
        try {
          const page = new URL(pageOf({ externalId: job.external_id, url: job.url }))
          if (!allows(await siteRules(page.origin), page)) continue
          const status = await pageStatus(page)
          summary.checked++
          if (!gone.has(status)) continue
          await markClosed(job.id)
          summary.closed++
        } catch {
          summary.failed++
        }
      }
    }
    await Promise.all(Array.from({ length: pagesAtOnceEachSite }, reader))
  }
  await Promise.all(pageCheckedSources.map(checkSource))
  return summary
}
