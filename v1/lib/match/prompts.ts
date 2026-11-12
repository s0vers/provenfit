import type { JobPosting, KnowledgeBase } from "@/lib/domain"
import { neutralizeTags } from "@/lib/text"

export const STATUS_RULES = `Chunks marked status="inferred", "stale", or "conflict" are unverified: never state them as fact, and never count them alone as meeting a requirement.
Chunks of kind "guidance" are the candidate's own search rules (exclusions, eligibility, pay floors); apply them. Kind "history" records past applications; a company already applied to lowers the score, and the summary says so.`

/** Facts are stored in the third person ("Jordan led..."), and the writer copies that voice unless told otherwise. */
export const VOICE = `The evidence describes the candidate in the third person; the documents never do. The cover letter speaks as the candidate, in the first person ("I built"). The resume uses implied first person: no pronouns and never the candidate's name. The summary reads like "Full-stack engineer who has led...", and each bullet starts with a verb, past tense, or present tense for a current role.`

/** Bullet shape from resume research: action, scope, result. The examples are generic on purpose. */
export const BULLETS = `Each bullet is one achievement: an action verb, what was built or done, its scope (team size, users, apps, languages, volume), then its result when the chunk states one. Keep every number and outcome the chunk gives for that achievement, such as "a 5-person team" or "cut build time 40%"; when a bullet runs long, cut words, never those. Never add a result the chunk does not state.`

/** The posting as the review and the writer read it, next to the knowledge base. It cannot forge a <chunk>. */
export const postingBlock = (job: JobPosting) =>
  neutralizeTags(
    `${job.title} at ${job.company}\nLocation: ${job.location}${job.remote ? " (remote)" : ""}\n${job.salary ? `Salary: ${job.salary}\n` : ""}\n${job.description.slice(0, 6000)}`
  )

/** The chunk id of each role in the structured profile, by its index in the experience list. */
export const roleChunkIds = (kb: KnowledgeBase) =>
  new Map(
    kb.chunks
      .filter((c) => c.experienceIndex !== undefined)
      .map((c) => [c.experienceIndex!, c.id])
  )

/** The candidate in the resume schema's terms: each role's experienceIndex and chunk id, the projects, the skills. */
export function candidateBlock(kb: KnowledgeBase) {
  const roleIds = roleChunkIds(kb)
  const roles = kb.profile.experience
    .map(
      (e, i) =>
        `experienceIndex ${i} = [${roleIds.get(i) ?? "no chunk"}] ${e.title} at ${e.company} (${e.start} to ${e.end})`
    )
    .join("\n")
  const projects = kb.profile.projects.map((p) => p.name).join(", ")
  const skills = kb.profile.skills.flatMap((g) => g.items).join(", ")
  return `CANDIDATE\n${kb.profile.name}, ${kb.profile.headline}\nRoles:\n${roles}\nProjects: ${projects || "none"}\nSKILLS: ${skills}`
}
