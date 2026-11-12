import { haystack, mentions } from "@/lib/ats-keywords"
import type { AtsKeyword, GeneratedDocs, KnowledgeBase } from "@/lib/domain"

type Resume = GeneratedDocs["resume"]

/** One replacement inside one passage of the resume, as the Improve editor writes it. */
export type ResumeEditOp = { old: string; new: string }
/** `location` is the passage's label, as the claim check names it: H, S, or B0.1, and K for the skills line. */
export type AppliedEdit = ResumeEditOp & { location: string }
export type DroppedEdit = ResumeEditOp & { reason: string }

const SKILLS = "K"

/**
 * The resume text an edit may change, by label: the headline, the summary, each bullet, and the skills as one
 * comma-separated line. The name, contact details, and roles are not passages, so no edit can reach them.
 */
function editablePassages(resume: Resume) {
  return [
    { location: "H", text: resume.headline },
    { location: "S", text: resume.summary },
    ...resume.experience.flatMap((role) =>
      role.bullets.map((b, i) => ({
        location: `B${role.experienceIndex}.${i}`,
        text: b.text,
      }))
    ),
    { location: SKILLS, text: resume.skills.join(", ") },
  ]
}

const withPassage = (resume: Resume, location: string, text: string) => {
  if (location === "H") return { ...resume, headline: text }
  if (location === "S") return { ...resume, summary: text }
  if (location === SKILLS)
    return { ...resume, skills: text.split(/\s*,\s*/).filter(Boolean) }
  return {
    ...resume,
    experience: resume.experience.map((role) => ({
      ...role,
      bullets: role.bullets.map((b, i) =>
        `B${role.experienceIndex}.${i}` === location ? { ...b, text } : b
      ),
    })),
  }
}

const occurrences = (text: string, part: string) => text.split(part).length - 1

/** What the header prints: an edit that names it is refused, since the profile owns it. */
const contactDetails = ({ profile }: KnowledgeBase) =>
  [
    profile.name,
    profile.email,
    profile.phone,
    ...profile.links.map((l) => l.url),
  ].filter((s) => s.trim().length > 2)

/** What names a role: its employer, or its title on its own. A bullet may say "engineers" without naming one. */
const namesRole = ({ profile }: KnowledgeBase, text: string) =>
  profile.experience.some(
    (r) =>
      text.toLowerCase().includes(r.company.toLowerCase()) ||
      text.trim().toLowerCase() === r.title.toLowerCase()
  )

/**
 * Applies each edit by exact string match, in order, so a later edit sees what an earlier one wrote. An edit whose
 * `old` is not in exactly one passage, or that would write the contact block, a role, or a skill the profile
 * lacks, is dropped with its reason and the rest still apply.
 */
export function applyEdits(
  kb: KnowledgeBase,
  resume: Resume,
  edits: ResumeEditOp[]
) {
  const skills = new Map(
    kb.profile.skills.flatMap((g) => g.items).map((s) => [s.toLowerCase(), s])
  )
  const contact = contactDetails(kb)
  const named = (text: string, parts: string[]) =>
    parts.find((p) => text.toLowerCase().includes(p.toLowerCase()))
  const applied: AppliedEdit[] = []
  const dropped: DroppedEdit[] = []
  for (const edit of edits) {
    const old = edit.old.trim()
    // A passage is one line, so a line break the model writes is a space.
    const replacement = edit.new.replace(/\s+/g, " ").trim()
    const drop = (reason: string) => dropped.push({ ...edit, reason })
    if (!old || old === replacement) {
      drop("changes nothing")
      continue
    }
    const passages = editablePassages(resume)
    const found = passages.filter((p) => p.text.includes(old))
    const count = found.reduce((n, p) => n + occurrences(p.text, old), 0)
    if (!count) {
      drop(
        named(old, contact)
          ? "touches the contact block"
          : namesRole(kb, old)
            ? "changes a role"
            : "matches no text on the resume"
      )
      continue
    }
    if (count > 1) {
      drop(`matches ${count} places`)
      continue
    }
    const added = named(replacement, contact)
    if (added && !named(old, [added])) {
      drop("touches the contact block")
      continue
    }
    const [{ location, text }] = found
    let next = text.replace(old, () => replacement)
    if (location === SKILLS) {
      const listed = next.split(/\s*,\s*/).filter(Boolean)
      const unknown = listed.filter((s) => !skills.has(s.toLowerCase()))
      if (unknown.length) {
        drop(`lists ${unknown.join(", ")}, not in your skills`)
        continue
      }
      next = [
        ...new Set(listed.map((s) => skills.get(s.toLowerCase()) ?? s)),
      ].join(", ")
    }
    resume = withPassage(resume, location, next)
    applied.push({ ...edit, location })
  }
  return { resume, applied, dropped }
}

/** Posting keywords an edit's `old` names and its `new` does not, which would cost the score what the edit gains. */
export const keywordsLost = (edit: ResumeEditOp, keywords: AtsKeyword[]) =>
  keywords.filter(
    (k) => mentions(haystack(edit.old), k) && !mentions(haystack(edit.new), k)
  )

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`

/** Where the edits landed, as the note says it: "3 bullets and the summary". */
export function editedPlaces(applied: AppliedEdit[]) {
  const at = new Set(applied.map((e) => e.location))
  const bullets = [...at].filter((l) => l.startsWith("B")).length
  const places = [
    bullets && plural(bullets, "bullet"),
    at.has("S") && "the summary",
    at.has("H") && "the headline",
    at.has(SKILLS) && "the skills",
  ].filter((p) => typeof p === "string")
  return places.length > 1
    ? `${places.slice(0, -1).join(", ")} and ${places.at(-1)}`
    : (places[0] ?? "")
}

/** Each dropped edit and why, short enough for the note. */
export const droppedSummary = (dropped: DroppedEdit[]) =>
  dropped
    .map(
      (d) =>
        `“${d.old.length > 40 ? `${d.old.slice(0, 40).trimEnd()}…` : d.old}” ${d.reason.replace(/\.$/, "")}`
    )
    .join("; ")
