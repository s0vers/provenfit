import type { FactStatus } from "@/lib/domain"

/**
 * One date format for server and browser alike. Locale-dependent formatting renders differently on each
 * side and breaks hydration, so the locale and time zone are fixed.
 */
const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
})

export const formatDate = (iso: string | Date) =>
  dateFormat.format(new Date(iso))

/** "0:42", "12:05", "1:02:05": a running clock, so the width only grows at a new unit. */
export function formatElapsed(ms: number) {
  const seconds = Math.floor(ms / 1000)
  const [h, m, s] = [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
  const pad = (n: number) => String(n).padStart(2, "0")
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

/** Dollars with enough digits that a cheap model call still shows: "$0.0042", "$0.31". */
export const formatUsd = (n: number) =>
  `$${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`

const count = (n: number, word: string) => `${n} ${word}`

/** "2 added, 1 updated, 40 unchanged. 3 embedded." The proof that an update touched only what changed. */
export function describeChanges(s: {
  added: string[]
  updated: string[]
  retired: string[]
  unchanged: number
  embedded: number
  conflicts: unknown[]
}) {
  const changes = [
    s.added.length && count(s.added.length, "added"),
    s.updated.length && count(s.updated.length, "updated"),
    s.retired.length && count(s.retired.length, "retired"),
    count(s.unchanged, "unchanged"),
  ].filter(Boolean)
  const conflicts = s.conflicts.length
    ? ` ${count(s.conflicts.length, s.conflicts.length === 1 ? "conflict" : "conflicts")} flagged.`
    : ""
  return `${changes.join(", ")}. ${count(s.embedded, "embedded")}.${conflicts}`
}

export const statusLabels: Record<FactStatus, string> = {
  confirmed: "Confirmed",
  conflict: "Conflict",
  inferred: "Guess",
  stale: "Possibly outdated",
  retired: "Retired",
}

/** "resume:cv.pdf" reads as "cv.pdf"; the built-in sources read as words. */
export function sourceLabel(source: string) {
  const [kind, ...rest] = source.split(":")
  if (rest.length) return rest.join(":")
  const words: Record<string, string> = {
    chat: "chat",
    system: "Provenfit",
    preferences: "preferences",
    you: "you",
  }
  return words[kind] ?? kind
}

/** A name as a file name: letters and digits in any script are kept, everything else becomes one hyphen. */
export const fileSlug = (s: string) =>
  s
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, "-")

/** A `Content-Disposition` whose ASCII `filename` suits old clients and whose `filename*` carries the real name. */
export const contentDisposition = (
  type: "inline" | "attachment",
  name: string
) =>
  `${type}; filename="${name.replace(/[^\x20-\x7e]+/g, "_").replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(name)}`

const BULLET_LINE = /^\s*[-*•]\s+/

/**
 * A project description as it prints: the lead text and any "- " bullet lines. The stack shows beside the
 * project's name, so a closing "Built with ..." sentence, on its own line or not, is dropped.
 */
export function projectParts(project: { description: string; tech: string[] }) {
  const text = project.tech.length
    ? project.description.replace(/\s*\bBuilt with [^\n]*$/, "").trimEnd()
    : project.description
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
  return {
    lead: lines.filter((l) => !BULLET_LINE.test(l)).join(" "),
    bullets: lines
      .filter((l) => BULLET_LINE.test(l))
      .map((l) => l.replace(BULLET_LINE, "")),
  }
}
