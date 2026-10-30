import "server-only"

import { readFile } from "node:fs/promises"
import path from "node:path"

import type { JobPosting, SearchCriteria } from "@/lib/domain"
import { query, transaction } from "@/lib/db"
import {
  eligibility,
  type Home,
  locationTerms,
  matchesLocation,
} from "@/lib/eligibility"
import { getJson } from "@/lib/jobs/http"
import { matchesTitle, titleWords, wordPattern } from "@/lib/jobs/search-plan"
import type { Search } from "@/lib/jobs/sources"
import { shared } from "@/lib/tasks/context"
import { decodeEntities, htmlToText } from "@/lib/text"

export const atsIds = ["greenhouse", "lever", "ashby"] as const
export type Ats = (typeof atsIds)[number]

/** One open job on a company's board. Its description is fetched only once a search keeps it. */
export type Listing = {
  jobId: string
  title: string
  location: string
  remote: boolean
  url: string
  postedAt: string
}

type AtsApi = {
  label: string
  list: (slug: string) => Promise<Listing[]>
  /** The pure half of `list`, from the board's JSON. */
  parse: (data: unknown) => Listing[]
  /** A describer lives for one batch, so Ashby, which has no per-job endpoint, reads each board once per batch. */
  describer: () => (slug: string, jobId: string) => Promise<string>
}

const iso = (value: string | number | null | undefined) => {
  if (value === null || value === undefined || value === "") return ""
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? "" : date.toISOString()
}

const REMOTE = /remote/i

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

const leverText = (p: LeverPosting) =>
  [
    p.descriptionPlain ?? "",
    ...(p.lists ?? []).map((l) => `${l.text}\n${htmlToText(l.content)}`),
    p.additionalPlain ?? "",
  ]
    .map((s) => s.trim())
    .filter(Boolean)
    .join("\n")

const ashbyText = (j: AshbyJob) =>
  j.descriptionPlain?.trim() || htmlToText(j.descriptionHtml ?? "")

const ashbyBoard = (slug: string) =>
  getJson<{ jobs: AshbyJob[] }>(
    `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`
  )

export const atsApis: Record<Ats, AtsApi> = {
  greenhouse: {
    label: "Greenhouse",
    list: async (slug) =>
      atsApis.greenhouse.parse(
        await getJson(
          `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs`
        )
      ),
    parse: (data) =>
      (data as { jobs: GreenhouseJob[] }).jobs
        .filter((j) => j.id && j.title && j.absolute_url)
        .map((j) => {
          const location = j.location?.name?.trim() ?? ""
          const workplace = j.metadata?.find((m) =>
            /workplace/i.test(m.name)
          )?.value
          return {
            jobId: String(j.id),
            title: j.title.trim(),
            location,
            remote: REMOTE.test(location) || REMOTE.test(String(workplace)),
            url: j.absolute_url,
            postedAt: iso(j.first_published ?? j.updated_at),
          }
        }),
    // The content field is HTML whose tags are themselves entity-escaped, so it is decoded once before the tags go.
    describer: () => async (slug, jobId) => {
      const job = await getJson<{ content?: string }>(
        `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs/${encodeURIComponent(jobId)}`
      )
      return htmlToText(decodeEntities(job.content ?? ""))
    },
  },
  lever: {
    label: "Lever",
    list: async (slug) =>
      atsApis.lever.parse(
        await getJson(
          `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`
        )
      ),
    parse: (data) =>
      (data as LeverPosting[])
        .filter((p) => p.id && p.text && p.hostedUrl)
        .map((p) => {
          const location = (
            p.categories?.allLocations?.join(", ") ||
            p.categories?.location ||
            ""
          ).trim()
          return {
            jobId: p.id,
            title: p.text.trim(),
            location,
            remote: p.workplaceType === "remote" || REMOTE.test(location),
            url: p.hostedUrl,
            postedAt: iso(p.createdAt),
          }
        }),
    describer: () => async (slug, jobId) =>
      leverText(
        await getJson<LeverPosting>(
          `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}/${encodeURIComponent(jobId)}`
        )
      ),
  },
  ashby: {
    label: "Ashby",
    list: async (slug) => atsApis.ashby.parse(await ashbyBoard(slug)),
    parse: (data) =>
      (data as { jobs: AshbyJob[] }).jobs
        .filter((j) => j.isListed !== false && j.id && j.title && j.jobUrl)
        .map((j) => {
          const location = [
            j.location,
            ...(j.secondaryLocations ?? []).map((s) => s.location),
          ]
            .filter(Boolean)
            .join(", ")
          return {
            jobId: j.id,
            title: j.title.trim(),
            location,
            remote:
              Boolean(j.isRemote) ||
              REMOTE.test(j.workplaceType ?? "") ||
              REMOTE.test(location),
            url: j.jobUrl,
            postedAt: iso(j.publishedAt),
          }
        }),
    describer: () => {
      const boards = new Map<string, Promise<Map<string, string>>>()
      return async (slug, jobId) => {
        if (!boards.has(slug))
          boards.set(
            slug,
            ashbyBoard(slug).then(
              (b) => new Map(b.jobs.map((j) => [j.id, ashbyText(j)]))
            )
          )
        const text = (await boards.get(slug)!).get(jobId)
        if (text === undefined) throw new Error("No longer on the board")
        return text
      }
    },
  },
}

/** Runs `work` over the items, `limit` at a time, starting no new item once `stop` says so. */
async function eachLimit<T>(
  items: T[],
  limit: number,
  work: (item: T) => Promise<void>,
  stop: () => boolean = () => false
) {
  let next = 0
  const worker = async () => {
    while (next < items.length && !stop()) await work(items[next++])
  }
  await Promise.all(Array.from({ length: limit }, worker))
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** The vendored board lists (scripts/import-ats-boards.mjs writes them): slug, then name, which may be quoted. */
async function readBoardList(ats: Ats) {
  const text = await readFile(
    path.join(process.cwd(), "data", "ats-boards", `${ats}.csv`),
    "utf8"
  )
  return text
    .split("\n")
    .slice(1)
    .filter(Boolean)
    .map((line) => {
      const comma = line.indexOf(",")
      const name = line.slice(comma + 1)
      return {
        slug: line.slice(0, comma),
        name: name.startsWith('"')
          ? name.slice(1, -1).replace(/""/g, '"')
          : name,
      }
    })
}

const globalForAts = globalThis as unknown as {
  provenfitAtsSeed?: Promise<void>
  provenfitAtsRefresh?: Promise<RefreshSummary>
}

/** Adds boards from the vendored lists that the index does not have yet. Runs once per process. */
function seedBoards() {
  globalForAts.provenfitAtsSeed ??= shared(async () => {
    for (const ats of atsIds) {
      const boards = await readBoardList(ats)
      await query(
        `insert into ats_boards (ats, slug, name)
         select $1, * from unnest($2::text[], $3::text[]) on conflict do nothing`,
        [ats, boards.map((b) => b.slug), boards.map((b) => b.name)]
      )
    }
  }).catch((error) => {
    globalForAts.provenfitAtsSeed = undefined
    throw error
  })
  return globalForAts.provenfitAtsSeed
}

type Board = { ats: Ats; slug: string; name: string }

/** Replaces the board's postings with what it lists now, keeping descriptions already fetched for jobs still listed. */
async function saveBoard(board: Board, listings: Listing[]) {
  const unique = [...new Map(listings.map((l) => [l.jobId, l])).values()]
  await transaction(async (client) => {
    const { rows } = await client.query<{
      id: string
      description: string | null
    }>(
      "delete from ats_postings where ats = $1 and slug = $2 returning id, description",
      [board.ats, board.slug]
    )
    const described = new Map(rows.map((r) => [r.id, r.description]))
    const ids = unique.map((l) => `${board.ats}:${board.slug}:${l.jobId}`)
    await client.query(
      `insert into ats_postings (id, ats, slug, company, title, location, remote, url, posted_at, description)
       select id, $2, $3, $4, title, location, remote, url, posted_at, description
       from unnest($1::text[], $5::text[], $6::text[], $7::boolean[], $8::text[], $9::text[], $10::text[])
         as t(id, title, location, remote, url, posted_at, description)`,
      [
        ids,
        board.ats,
        board.slug,
        board.name,
        unique.map((l) => l.title),
        unique.map((l) => l.location),
        unique.map((l) => l.remote),
        unique.map((l) => l.url),
        unique.map((l) => l.postedAt),
        ids.map((id) => described.get(id) ?? null),
      ]
    )
    await client.query(
      "update ats_boards set checked_at = now(), job_count = $3, error = null where ats = $1 and slug = $2",
      [board.ats, board.slug, unique.length]
    )
  })
}

/** A board that cannot be read keeps no postings: nothing vouches that they are still open. */
async function failBoard(board: Board, error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  await transaction(async (client) => {
    await client.query(
      "delete from ats_postings where ats = $1 and slug = $2",
      [board.ats, board.slug]
    )
    await client.query(
      "update ats_boards set checked_at = now(), job_count = null, error = $3 where ats = $1 and slug = $2",
      [board.ats, board.slug, message.slice(0, 200)]
    )
  })
}

export type RefreshSummary = {
  checked: number
  failed: number
  postings: number
  /** Boards still due when the budget ran out. */
  remaining: number
  ms: number
}

/**
 * Reads every board that is due: never read, read over a day ago with jobs on it, or a week ago when it was empty
 * or failed. One refresh runs at a time; a call while one runs gets that one. With a budget, no board starts
 * after it is spent.
 */
export function refreshBoards({
  budgetMs,
  concurrency = 8,
}: { budgetMs?: number; concurrency?: number } = {}) {
  globalForAts.provenfitAtsRefresh ??= shared(async () => {
    const started = Date.now()
    await seedBoards()
    const due = await query<Board>(
      `select ats, slug, name from ats_boards
       where checked_at is null
          or checked_at < now() - case when job_count > 0 then interval '24 hours' else interval '7 days' end
       order by checked_at nulls first, random()`
    )
    const summary = { checked: 0, failed: 0, postings: 0, remaining: 0 }
    let begun = 0
    await eachLimit(
      due,
      concurrency,
      async (board) => {
        begun++
        try {
          const listings = await atsApis[board.ats].list(board.slug)
          await saveBoard(board, listings)
          summary.checked++
          summary.postings += listings.length
        } catch (error) {
          await failBoard(board, error)
          summary.failed++
        }
      },
      () => budgetMs !== undefined && Date.now() - started >= budgetMs
    )
    return {
      ...summary,
      remaining: due.length - begun,
      ms: Date.now() - started,
    }
  }).finally(() => {
    globalForAts.provenfitAtsRefresh = undefined
  })
  return globalForAts.provenfitAtsRefresh
}

const HOUR = 60 * 60 * 1000

/** Refreshes the board index shortly after the server starts and every six hours after, logging one line each time. */
export function scheduleBoardRefresh() {
  const refresh = () =>
    refreshBoards().then(
      (s) =>
        console.log(
          `Company boards: ${s.checked} read, ${s.failed} failed, ${s.postings} postings, ${Math.round(s.ms / 1000)} s`
        ),
      (error) =>
        console.warn(
          `Could not refresh the company boards: ${error instanceof Error ? error.message : String(error)}`
        )
    )
  setTimeout(refresh, 30 * 1000).unref()
  setInterval(refresh, 6 * HOUR).unref()
}

/** Until this many boards have been read, a search reads some itself first, so the first search is not empty. */
const MIN_CHECKED = 500
const FIRST_READ_BUDGET_MS = 25_000
const MAX_DESCRIBED = 150

type PostingRow = {
  id: string
  ats: Ats
  slug: string
  company: string
  title: string
  location: string
  remote: boolean
  url: string
  posted_at: string
}

/** Postings whose title has every word of some title in it. SQL narrows by pattern; matchesTitle decides. */
async function postingsTitled(titles: string[], remoteOnly: boolean) {
  const params: string[] = []
  const clauses = titles
    .map(titleWords)
    .filter((words) => words.length)
    .map(
      (words) =>
        `(${words
          .map((w) => {
            params.push(wordPattern(w))
            return `title ~* $${params.length}`
          })
          .join(" and ")})`
    )
  if (!clauses.length) return []
  const rows = await query<PostingRow>(
    `select id, ats, slug, company, title, location, remote, url, posted_at from ats_postings
     where (${clauses.join(" or ")})${remoteOnly ? " and remote" : ""}`,
    params
  )
  return rows.filter((r) => matchesTitle(r.title, titles))
}

/**
 * The postings worth a description request, at most MAX_DESCRIBED: in the typed location, not ruled out where the
 * candidate lives, and those certainly open to them first, then newest first. Where a posting hires is known
 * without its description, so this costs nothing. Most boards say only "Remote", so newest first alone spent the
 * cap on postings of unknown reach and cut the ones open to the candidate.
 */
export function toDescribe<
  T extends Pick<PostingRow, "location" | "remote" | "posted_at">,
>(
  rows: T[],
  criteria: Pick<SearchCriteria, "location" | "onlyEligible">,
  home: Home | null
) {
  const terms = locationTerms(criteria.location)
  const open = (r: T) => (home ? eligibility(r, home).verdict : "unclear")
  return rows
    .filter((r) => matchesLocation(r, terms))
    .map((r) => ({ row: r, verdict: open(r) }))
    .filter((r) => !(criteria.onlyEligible && r.verdict === "ineligible"))
    .sort(
      (a, b) =>
        Number(b.verdict === "eligible") - Number(a.verdict === "eligible") ||
        b.row.posted_at.localeCompare(a.row.posted_at)
    )
    .slice(0, MAX_DESCRIBED)
    .map((r) => r.row)
}

/**
 * Fetches and stores the descriptions the index lacks, asking twice. A posting whose description cannot be read is
 * left out.
 */
async function describe(rows: PostingRow[]) {
  const texts = new Map(
    (
      await query<{ id: string; description: string | null }>(
        "select id, description from ats_postings where id = any($1) and description is not null",
        [rows.map((r) => r.id)]
      )
    ).map((r) => [r.id, r.description!])
  )
  const describers = Object.fromEntries(
    atsIds.map((ats) => [ats, atsApis[ats].describer()])
  ) as Record<Ats, ReturnType<AtsApi["describer"]>>
  const missing = rows.filter((r) => !texts.has(r.id))
  await eachLimit(missing, 8, async (row) => {
    const read = () =>
      describers[row.ats](
        row.slug,
        row.id.slice(`${row.ats}:${row.slug}:`.length)
      )
    try {
      // A board API that times out or answers 5xx under load usually answers the second ask.
      const text = await read().catch(read)
      texts.set(row.id, text)
      await query("update ats_postings set description = $2 where id = $1", [
        row.id,
        text,
      ])
    } catch {
      // Left out of this search; the next one tries again.
    }
  })
  return texts
}

/** The "companies" source: postings on Greenhouse, Lever, and Ashby boards whose titles match the search. */
export async function companyPostings({
  criteria,
  titles,
  home,
}: Search): Promise<JobPosting[]> {
  await seedBoards()
  const [{ checked }] = await query<{ checked: number }>(
    "select count(*)::int as checked from ats_boards where checked_at is not null"
  )
  if (checked < MIN_CHECKED)
    await Promise.race([
      refreshBoards({ budgetMs: FIRST_READ_BUDGET_MS }),
      delay(FIRST_READ_BUDGET_MS),
    ])
  const kept = toDescribe(
    await postingsTitled(titles, criteria.remoteOnly),
    criteria,
    home
  )
  const texts = await describe(kept)
  return kept
    .filter((r) => texts.has(r.id))
    .map((r) => ({
      id: r.id,
      source: "companies",
      title: r.title,
      company: r.company,
      location: r.location || (r.remote ? "Remote" : ""),
      remote: r.remote,
      url: r.url,
      description: texts.get(r.id)!,
      tags: [atsApis[r.ats].label, r.company],
      salary: "",
      postedAt: r.posted_at,
    }))
}
