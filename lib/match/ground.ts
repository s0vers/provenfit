import type { GeneratedDocs, JobPosting, KnowledgeBase } from "@/lib/domain"
import { roleChunkIds } from "@/lib/match/evidence"
import { isConfidentialProject } from "@/lib/passages"
import { escapeRegExp } from "@/lib/text"

const MAX_RESUME_SKILLS = 16
const skillKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#]/g, "")
const INLINE_CITATION = /\s*\[[\w-]+(?:,\s*[\w-]+)*\]/g

/** Pulls stray "[exp-0, summary]" tags out of prose and returns them as citations. */
function splitCitations(text: string, known: Set<string>) {
  const found = [...text.matchAll(INLINE_CITATION)].flatMap((m) =>
    m[0].replace(/[[\]\s]/g, "").split(",")
  )
  return {
    text: text.replace(INLINE_CITATION, "").trim(),
    citations: found.filter((id) => known.has(id)),
  }
}

/**
 * Enforces grounding after generation: strips citation tags from prose, drops citations to unknown chunks,
 * skills absent from the profile, roles that do not exist, and confidential projects. A role keeps rewritten
 * bullets only when its chunk was in the evidence the model saw; every other role keeps its original bullets, so
 * the tailored resume never hides or invents work history. Profile skills the posting names are added after the model's picks, and
 * the candidate's name is stripped from the sign-off because the PDF prints it below.
 */
export function groundDocs(
  kb: KnowledgeBase,
  docs: GeneratedDocs,
  job: JobPosting,
  evidence: Set<string>
): GeneratedDocs {
  const known = new Set(kb.chunks.map((c) => c.id))
  const clean = (text: string) => splitCitations(text, known).text
  const roleIds = roleChunkIds(kb)

  const experience = kb.profile.experience.map((role, i) => {
    const roleId = roleIds.get(i) ?? ""
    const tailored = evidence.has(roleId)
      ? docs.resume.experience.find((e) => e.experienceIndex === i)
      : undefined
    const bullets = tailored?.bullets.filter((b) => b.text.trim()) ?? []
    return {
      experienceIndex: i,
      ...(roleId && { roleId }),
      bullets: bullets.length
        ? bullets.map((b) => ({
            text: clean(b.text),
            citation: known.has(b.citation) ? b.citation : roleId,
          }))
        : role.bullets.map((text) => ({ text, citation: roleId })),
    }
  })

  const profileSkills = kb.profile.skills.flatMap((g) => g.items)
  const byKey = new Map(profileSkills.map((s) => [skillKey(s), s]))
  const posting =
    `${job.title} ${job.tags.join(" ")} ${job.description}`.toLowerCase()
  const picked = docs.resume.skills
    .map((s) => byKey.get(skillKey(s)))
    .filter((s): s is string => !!s)
  // Whole words only, so "Go" does not match "Google" and "Java" does not match "JavaScript".
  const inPosting = (s: string) =>
    skillKey(s).length > 1 &&
    new RegExp(
      `(^|[^a-z0-9+#])${escapeRegExp(s.trim().toLowerCase())}([^a-z0-9+#]|$)`
    ).test(posting)
  const mentioned = profileSkills.filter(inPosting)
  // A crowded page prints as few as 10 skills, so the ones the posting names go first and survive the cut.
  const skills = [
    ...new Set([...picked.filter(inPosting), ...mentioned, ...picked]),
  ].slice(0, MAX_RESUME_SKILLS)

  // A confidential project prints by name in the Projects section, which no prose fix can reach.
  const confidential = isConfidentialProject(kb)
  const projectNames = new Set(
    kb.profile.projects.map((p) => p.name).filter((n) => !confidential(n))
  )
  const signOff = docs.coverLetter.closing.replace(
    new RegExp(`\\s*${escapeRegExp(kb.profile.name)}\\s*$`),
    ""
  )
  return {
    ...docs,
    coverLetter: {
      greeting: docs.coverLetter.greeting,
      paragraphs: docs.coverLetter.paragraphs.map((p) => {
        const split = splitCitations(p.text, known)
        return {
          text: split.text,
          citations: [
            ...new Set([
              ...p.citations.filter((id) => known.has(id)),
              ...split.citations,
            ]),
          ],
        }
      }),
      closing: signOff.trim() || "Sincerely,",
    },
    resume: {
      ...docs.resume,
      summary: clean(docs.resume.summary),
      skills,
      experience,
      projectNames: docs.resume.projectNames.filter((n) => projectNames.has(n)),
    },
  }
}
