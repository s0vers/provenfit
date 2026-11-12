// Grows data/ats-boards/*.csv from the Common Crawl index, as freehire's harvest-boards does: it asks the index for
// links on each system's board hosts, takes the board slug from each, reads every slug the list lacks through the
// board's own public API, and adds those with an open job. The index and the board APIs are free and keyless; only
// the board APIs are ever called by a search. Nothing is removed: the app's refresh marks a board that stops answering.
// Usage: node --import ./scripts/ts-register.mjs scripts/harvest-boards.mjs [--crawls 1] [--pages 1] [--check 200] [--dry-run]
//   --crawls  how many of the newest crawls to read
//   --pages   index pages per host and crawl (each about 15,000 links); 0 reads them all
//   --check   new slugs read per system at most, so a first run stays small
import { readFile, writeFile } from "node:fs/promises"
import { parseArgs } from "node:util"

const { values: opts } = parseArgs({
  options: {
    crawls: { type: "string", default: "1" },
    pages: { type: "string", default: "1" },
    check: { type: "string", default: "200" },
    "dry-run": { type: "boolean", default: false },
  },
})
const CRAWLS = Number(opts.crawls)
const PAGES = Number(opts.pages) || Infinity
const CHECK = Number(opts.check)

const { atsApis } = await import("../lib/jobs/ats.ts")
const {
  BOARD_HOSTS,
  boardListPath,
  boardSlug,
  formatBoardList,
  parseBoardList,
} = await import("../lib/jobs/board-list.ts")
const { getJson } = await import("../lib/jobs/http.ts")

const INDEX = "https://index.commoncrawl.org"
const USER_AGENT = "Provenfit/1.0 (personal job matcher; board list refresh)"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** One index request at a time, a second apart, waiting longer when the index is busy or asks for a slower rate. */
async function index(url) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(120_000),
    })
    await sleep(1000)
    if (response.ok) return response.text()
    if (![429, 502, 503, 504].includes(response.status) || attempt === 3)
      throw new Error(`${url}: HTTP ${response.status}`)
    await sleep(10_000 * 2 ** attempt)
  }
}

/** Runs `work` over the items, `limit` at a time. */
async function eachLimit(items, limit, work) {
  let next = 0
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (next < items.length) await work(items[next++])
    })
  )
}

const titled = (slug) =>
  slug.replace(/[-_.]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())

/** A board's display name: Greenhouse names its board; the others are named from the slug. */
async function boardName(ats, slug) {
  if (ats !== "greenhouse") return titled(slug)
  const board = await getJson(
    `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}`
  ).catch(() => ({}))
  return board.name?.replace(/\s+/g, " ").trim() || titled(slug)
}

const crawls = JSON.parse(await index(`${INDEX}/collinfo.json`))
  .slice(0, CRAWLS)
  .map((c) => c.id)
console.log(`Crawls: ${crawls.join(", ")}`)

const summary = {}
for (const ats of Object.keys(BOARD_HOSTS)) {
  const file = boardListPath(ats)
  const listed = parseBoardList(await readFile(file, "utf8"))
  const have = new Set(listed.map((b) => b.slug.toLowerCase()))
  const found = new Map()
  let links = 0
  for (const crawl of crawls)
    for (const host of BOARD_HOSTS[ats]) {
      const query = `${INDEX}/${crawl}-index?url=${host}/*&output=json&fl=url`
      try {
        const { pages } = JSON.parse(await index(`${query}&showNumPages=true`))
        for (let page = 0; page < Math.min(pages, PAGES); page++)
          for (const line of (await index(`${query}&page=${page}`)).split(
            "\n"
          )) {
            const { url } = line ? JSON.parse(line) : {}
            if (!url) continue
            links++
            const slug = boardSlug(ats, url)
            if (slug && !found.has(slug.toLowerCase()))
              found.set(slug.toLowerCase(), slug)
          }
      } catch (error) {
        console.warn(`Skipped ${host} in ${crawl}: ${error.message}`)
      }
    }
  const fresh = [...found.entries()]
    .filter(([key]) => !have.has(key))
    .map(([, slug]) => slug)
  // In random order, so a run held to --check does not reread the same empty boards the last one did.
  const toCheck = fresh.sort(() => Math.random() - 0.5).slice(0, CHECK)
  const added = []
  const counts = { live: 0, empty: 0, failed: 0 }
  await eachLimit(toCheck, 4, async (slug) => {
    try {
      const jobs = await atsApis[ats].list(slug)
      if (!jobs.length) return void counts.empty++
      counts.live++
      added.push({ slug, name: await boardName(ats, slug) })
    } catch {
      counts.failed++
    }
  })
  if (added.length && !opts["dry-run"])
    await writeFile(file, formatBoardList([...listed, ...added]))
  summary[ats] = {
    links,
    slugs: found.size,
    listed: found.size - fresh.length,
    new: fresh.length,
    checked: toCheck.length,
    ...counts,
    added: added.length,
    before: listed.length,
    after: listed.length + (opts["dry-run"] ? 0 : added.length),
  }
  console.log(ats, summary[ats])
}
console.table(summary)
process.exit(0)
