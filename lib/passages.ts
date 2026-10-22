import type {
  ClaimCheck,
  GeneratedDocs,
  KnowledgeBase,
  Profile,
  ResumeRole,
} from "@/lib/domain"
import { escapeRegExp } from "@/lib/text"

/**
 * The profile role a tailored entry describes today. A role with a chunk id resolves through that chunk's current
 * experienceIndex, and is gone when the chunk is retired; a row from before roleId existed falls back to its index.
 */
export function resumeRole(
  kb: KnowledgeBase,
  role: ResumeRole
): Profile["experience"][number] | undefined {
  if (!role.roleId) return kb.profile.experience[role.experienceIndex]
  const index = kb.chunks.find((c) => c.id === role.roleId)?.experienceIndex
  return index === undefined ? undefined : kb.profile.experience[index]
}

/** The prose a reader would hold the candidate to: letter paragraphs, the summary, and rewritten bullets. */
export function claimPassages(docs: GeneratedDocs, kb: KnowledgeBase) {
  const passages = docs.coverLetter.paragraphs.map((p, i) => ({
    location: `P${i + 1}`,
    text: p.text,
  }))
  passages.push({ location: "S", text: docs.resume.summary })
  for (const role of docs.resume.experience) {
    const original = new Set(resumeRole(kb, role)?.bullets ?? [])
    role.bullets.forEach((b, i) => {
      if (!original.has(b.text))
        passages.push({
          location: `B${role.experienceIndex}.${i}`,
          text: b.text,
        })
    })
  }
  return passages
}

/** Resume passages written about the candidate rather than as them, which no model verdict is needed to spot. */
export function voiceSlips(
  docs: GeneratedDocs,
  kb: KnowledgeBase
): ClaimCheck["unsupported"] {
  // Name words match only capitalized, so "Will Grant" does not flag "who will own". Pronouns match in lower or
  // title case only, so the acronym HIS is not "his". Unicode edges let "José" match where \b would not.
  const names = kb.profile.name
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .map(escapeRegExp)
  const pronouns = ["he", "him", "his", "she", "her", "hers"].flatMap((p) => [
    p,
    p[0].toUpperCase() + p.slice(1),
  ])
  const third = new RegExp(
    `(?<![\\p{L}\\p{N}])(${[...pronouns, ...names].join("|")})(?![\\p{L}\\p{N}])`,
    "u"
  )
  return claimPassages(docs, kb)
    .filter((p) => !p.location.startsWith("P"))
    .flatMap((p) => {
      const match = p.text.match(third)
      return match
        ? [
            {
              location: p.location,
              claim: match[0],
              reason:
                "Written in the third person. A resume uses implied first person, with no pronouns or name.",
            },
          ]
        : []
    })
}
