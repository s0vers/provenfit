// Refreshes data/ats-boards/{greenhouse,lever,ashby}.csv, the company job boards the "companies" source reads,
// from the MIT-licensed lists in https://github.com/kalil0321/ats-scrapers. Rerun it to pick up new companies.
// Usage: node scripts/import-ats-boards.mjs
import { mkdir, writeFile } from "node:fs/promises"

const SOURCE = "https://raw.githubusercontent.com/kalil0321/ats-scrapers/main/ats-companies"
const OUT = new URL("../data/ats-boards/", import.meta.url)
// Ashby boards are named, so a slug may hold spaces; anything else outside this set is a scraping artifact.
const SLUG = /^[a-z0-9][a-z0-9 ._-]{0,79}$/i

/** RFC 4180 rows: quoted fields may hold commas, doubled quotes, and line breaks. */
function parseCsv(text) {
  const rows = []
  let row = []
  let field = ""
  let quoted = false
  const endField = () => {
    row.push(field)
    field = ""
  }
  const endRow = () => {
    endField()
    rows.push(row)
    row = []
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') field += text[i++]
      else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ",") endField()
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++
      endRow()
    } else field += c
  }
  if (field || row.length) endRow()
  return rows
}

const csvField = (s) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

await mkdir(OUT, { recursive: true })
for (const ats of ["greenhouse", "lever", "ashby"]) {
  const response = await fetch(`${SOURCE}/${ats}.csv`)
  if (!response.ok) throw new Error(`${ats}.csv: HTTP ${response.status}`)
  const [header, ...rows] = parseCsv(await response.text())
  const at = Object.fromEntries(header.map((h, i) => [h.trim(), i]))
  const boards = new Map()
  const dropped = []
  for (const row of rows) {
    const slug = (row[at.slug] ?? "").trim()
    const name = (row[at.name] ?? "").replace(/\s+/g, " ").trim() || slug
    if (!SLUG.test(slug)) {
      if (slug) dropped.push(slug)
      continue
    }
    if (!boards.has(slug.toLowerCase())) boards.set(slug.toLowerCase(), { slug, name })
  }
  const sorted = [...boards.values()].sort((a, b) => a.slug.localeCompare(b.slug))
  await writeFile(
    new URL(`${ats}.csv`, OUT),
    ["slug,name", ...sorted.map((b) => `${csvField(b.slug)},${csvField(b.name)}`)].join("\n") + "\n"
  )
  console.log(
    `${ats}: ${rows.length} rows, ${sorted.length} boards kept, ${rows.length - sorted.length - dropped.length} duplicates, ${dropped.length} bad slugs${dropped.length ? ` (${dropped.slice(0, 5).join(" | ")})` : ""}`
  )
}
