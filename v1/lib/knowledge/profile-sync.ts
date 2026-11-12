import "server-only"

import type { Chunk } from "@/lib/domain"
import { currentKnowledgeBase } from "@/lib/knowledge/view"
import { factId } from "@/lib/rag/chunk"
import { store } from "@/lib/store"
import { splitList } from "@/lib/text"

/**
 * Keeps the structured profile, which the tailored resume prints, in step with a fact changed in chat or by
 * hand: an experience fact's lines are that role's bullets, a skills fact's items are that group's skills, a
 * project fact is that project's description, and the summary fact is the summary. A retired project or
 * skill group leaves the profile. A new one joins it only when `add` says the fact is a new entry, since
 * some project facts (a star count) describe a project rather than being one.
 */
export async function syncProfile(fact: Chunk, { add = false } = {}) {
  const kb = await currentKnowledgeBase()
  if (!kb) return
  const profile = structuredClone(kb.profile)
  const retired = fact.status === "retired"
  const items = () => splitList(fact.text)
  switch (fact.kind) {
    case "experience": {
      const role =
        fact.experienceIndex === undefined
          ? undefined
          : profile.experience[fact.experienceIndex]
      if (!role || retired) return
      role.bullets = fact.text
        .split("\n")
        .map((l) => l.replace(/^\s*[-*•]\s*/, "").trim())
        .filter(Boolean)
      break
    }
    case "summary":
      if (fact.id !== "summary" || retired) return
      profile.summary = fact.text
      break
    case "skills": {
      const i = profile.skills.findIndex(
        (g) => factId("skills", g.category) === fact.id
      )
      if (i >= 0 && retired) profile.skills.splice(i, 1)
      else if (i >= 0) profile.skills[i].items = items()
      else if (add && !retired)
        profile.skills.push({
          category: fact.title.replace(/\s+skills$/i, ""),
          items: items(),
        })
      else return
      break
    }
    case "project": {
      const i = profile.projects.findIndex(
        (p) => factId("project", p.name) === fact.id
      )
      if (i >= 0 && retired) profile.projects.splice(i, 1)
      else if (i >= 0) profile.projects[i].description = fact.text
      else if (add && !retired)
        profile.projects.push({
          name: fact.title,
          description: fact.text,
          tech: [],
          url: "",
        })
      else return
      break
    }
    default:
      return
  }
  await store.saveProfile({ ...kb, profile })
}
