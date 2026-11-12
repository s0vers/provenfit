import "server-only"

import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer"
import type { ReactElement } from "react"

import { currentTask } from "@/lib/tasks/context"

/** How much of each part a document may hold. Each rung of a ladder holds less than the one before. */
export type Fit = {
  bullets: number
  projects: number
  /** Project descriptions are cut at the last sentence that fits. */
  projectChars: number
  /** Bullet lines kept under each project. */
  projectBullets: number
  skillsPerGroup: number
  skillGroups: number
  /** For tailored resumes, whose skills are one flat list. */
  skills: number
  fontSize: number
}

const ALL = Number.POSITIVE_INFINITY

export const fullFit: Fit = {
  bullets: ALL,
  projects: ALL,
  projectChars: ALL,
  projectBullets: ALL,
  skillsPerGroup: ALL,
  skillGroups: ALL,
  skills: ALL,
  fontSize: 10,
}

/**
 * A resume is one page. Content changes as facts do, so no fixed set of limits can promise that; instead
 * the document is rendered, measured, and stepped down this ladder until it fits.
 */
export const onePageLadder: Fit[] = [
  {
    bullets: ALL,
    projects: 2,
    projectChars: ALL,
    projectBullets: 3,
    skillsPerGroup: 6,
    skillGroups: ALL,
    skills: 16,
    fontSize: 9.5,
  },
  {
    bullets: 4,
    projects: 2,
    projectChars: 320,
    projectBullets: 2,
    skillsPerGroup: 6,
    skillGroups: 8,
    skills: 14,
    fontSize: 9.5,
  },
  {
    bullets: 4,
    projects: 2,
    projectChars: 220,
    projectBullets: 2,
    skillsPerGroup: 5,
    skillGroups: 6,
    skills: 12,
    fontSize: 9.5,
  },
  {
    bullets: 3,
    projects: 1,
    projectChars: 220,
    projectBullets: 1,
    skillsPerGroup: 5,
    skillGroups: 6,
    skills: 12,
    fontSize: 9.25,
  },
  {
    bullets: 3,
    projects: 1,
    projectChars: 180,
    projectBullets: 0,
    skillsPerGroup: 4,
    skillGroups: 5,
    skills: 10,
    fontSize: 9,
  },
]

/** Whole sentences up to `max` characters; a single sentence that is too long is cut at a word. */
export function clip(text: string, max: number) {
  if (text.length <= max) return text
  let out = ""
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    if ((out ? out.length + 1 : 0) + sentence.length > max) break
    out = out ? `${out} ${sentence}` : sentence
  }
  if (out) return out
  const cut = text.lastIndexOf(" ", max - 1)
  return `${text.slice(0, cut > 0 ? cut : max).replace(/[,;:]$/, "")}…`
}

const pageCount = (buffer: Buffer) =>
  (buffer.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length

/** Renders the first rung that fits within `maxPages`, or the last rung when none does. */
export async function renderFitted(
  ladder: readonly Fit[],
  maxPages: number,
  make: (fit: Fit) => ReactElement
) {
  const task = currentTask()
  const limit = maxPages === 1 ? "one page" : `${maxPages} pages`
  for (const [level, fit] of ladder.entries()) {
    void task?.stage(
      "fit",
      "running",
      level
        ? `Fitting it on ${limit}, try ${level + 1} of ${ladder.length}`
        : "Laying out the PDF"
    )
    const buffer = await renderToBuffer(
      make(fit) as ReactElement<DocumentProps>
    )
    const pages = pageCount(buffer)
    if (pages <= maxPages || level === ladder.length - 1) {
      void task?.stage(
        "fit",
        "done",
        pages <= maxPages ? `Fits on ${limit}` : `Runs to ${pages} pages`
      )
      return { buffer, level, pages }
    }
  }
  throw new Error("A fit ladder needs at least one rung.")
}
