import type { Contact } from "@/lib/settings"

import type { WrittenDocument } from "./document"
import { renderPdf } from "./pdf"

const pagesOf = async (document: WrittenDocument, contact: Contact) => {
  let pages = 0
  await renderPdf("resume", document, contact, (total) => (pages = total))
  return pages
}

/**
 * The one line to leave out next, in a fixed order so the user can predict it: the last project while more than
 * two are shown; else the last line of the entry with the most lines, projects before roles and later entries
 * before earlier on a tie, never taking a role below one line; else the summary's last line. Null when nothing
 * more may go.
 */
function nextCut(document: WrittenDocument): { text: string[]; apply: () => void } | null {
  const projects = document.sections.find((section) => section.kind === "projects")
  if (projects && projects.entries.length > 2) {
    const [last] = projects.entries.slice(-1)
    return {
      text: last.lines.length ? last.lines.map((one) => one.text) : [last.title],
      apply: () => projects.entries.pop(),
    }
  }
  const candidates = document.sections.flatMap((section, at) =>
    section.kind === "roles" || section.kind === "projects"
      ? section.entries.map((entry, index) => ({
          entry,
          project: section.kind === "projects",
          at,
          index,
        }))
      : [],
  )
  const cuttable = candidates.filter(({ entry, project }) => entry.lines.length > (project ? 0 : 1))
  const [most] = cuttable.sort(
    (a, b) =>
      b.entry.lines.length - a.entry.lines.length ||
      Number(b.project) - Number(a.project) ||
      b.at - a.at ||
      b.index - a.index,
  )
  if (most) return { text: [most.entry.lines.at(-1)!.text], apply: () => most.entry.lines.pop() }
  const summary = document.sections.find((section) => section.kind === "summary")
  if (summary && summary.lines.length > 1)
    return { text: [summary.lines.at(-1)!.text], apply: () => summary.lines.pop() }
  return null
}

/**
 * A resume fitted to one page: lines are left out in a fixed order until it fits, each render about 90 ms.
 * Returns the fitted document, the lines left out, and how many pages it runs to, which is more than one only
 * when nothing more could go.
 */
export async function fitOnePage(document: WrittenDocument, contact: Contact) {
  const fitted: WrittenDocument = structuredClone(document)
  const trimmed: string[] = []
  let pages = await pagesOf(fitted, contact)
  while (pages > 1) {
    const cut = nextCut(fitted)
    if (!cut) break
    cut.apply()
    trimmed.push(...cut.text)
    pages = await pagesOf(fitted, contact)
  }
  return { document: fitted, trimmed, pages }
}
