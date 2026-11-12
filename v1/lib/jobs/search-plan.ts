import "server-only"

import { createHash } from "node:crypto"
import { z } from "zod"

import type {
  KnowledgeBase,
  PlanTitle,
  SearchCriteria,
  SearchPlan,
} from "@/lib/domain"
import { generateJson } from "@/lib/llm"
import { tokenize } from "@/lib/rag/lexical"
import { store } from "@/lib/store"

const MAX_PROPOSED = 8

const LEVELS = new Set(
  "senior sr junior jr lead principal staff i ii iii iv mid entry level".split(
    " "
  )
)

/** Words postings spell several ways: the one form matching compares, and a pattern for every spelling. */
const SPELLINGS: [word: string, pattern: string][] = [
  ["fullstack", "full[\\s-]*stack"],
  ["frontend", "front[\\s-]*end"],
  ["backend", "back[\\s-]*end"],
  ["engineer", "engineer|developer|dev|eng"],
]

/** A title's words with seniority left out and spellings unified, as matching compares them. */
export function titleWords(title: string) {
  let text = title.toLowerCase()
  for (const [word, pattern] of SPELLINGS)
    text = text.replace(new RegExp(`\\b(${pattern})\\b`, "g"), word)
  return tokenize(text).filter((t) => !LEVELS.has(t))
}

/** A regular expression that finds one of `titleWords` in a title, in any of its spellings. */
export const wordPattern = (word: string) =>
  SPELLINGS.find(([w]) => w === word)?.[1] ??
  word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * Whether a posting's title is one of the titles searched for: every word of some title, seniority aside, appears
 * in it in any order, so "Software Engineer, Frontend" matches "Frontend Engineer".
 */
export function matchesTitle(jobTitle: string, titles: string[]) {
  const have = new Set(titleWords(jobTitle))
  return titles.some((title) => {
    const need = titleWords(title)
    return need.length > 0 && need.every((t) => have.has(t))
  })
}

/** What a search looks for: the typed focus when there is one, otherwise every title in the plan. */
export function searchTitles(criteria: SearchCriteria, plan: SearchPlan) {
  const focus = criteria.query.trim()
  return focus ? [focus] : plan.titles.map((t) => t.title)
}

const ProposalSchema = z.object({
  titles: z
    .array(
      z.object({
        title: z
          .string()
          .describe(
            "A job title as postings write it, under 6 words, naming the specialty and not only the level"
          ),
        kind: z.enum(["current", "lateral", "stretch", "pivot"]),
      })
    )
    .describe(`At most ${MAX_PROPOSED} titles`),
})

const SYSTEM = `You plan a job search for one candidate. Propose the job titles their search should cover, as employers title postings.
- current: the title or titles they hold now.
- lateral: the same work under other labels and spellings, such as "Frontend Engineer", "Front-end Developer", "UI Engineer".
- stretch: one step up from where they are now.
- pivot: an adjacent role their experience credibly reaches.
Every title names the specialty, such as "Staff Frontend Engineer" rather than "Staff Engineer", so it does not match every engineering job. Leave out the titles under DESIRED ROLES; they are searched already.`

function planInput({ profile, preferences }: KnowledgeBase) {
  return [
    `HEADLINE\n${profile.headline}`,
    `EXPERIENCE\n${profile.experience
      .map((e) => `${e.title} at ${e.company} (${e.start} to ${e.end})`)
      .join("\n")}`,
    `SKILLS\n${profile.skills.map((s) => s.items.join(", ")).join("\n")}`,
    `SUMMARY\n${profile.summary}`,
    `DESIRED ROLES\n${preferences.desiredRoles.join("\n")}`,
    preferences.seniority && `SENIORITY\n${preferences.seniority}`,
    preferences.about && `ABOUT\n${preferences.about}`,
  ]
    .filter(Boolean)
    .join("\n\n")
}

const basisOf = (kb: KnowledgeBase) =>
  createHash("sha256")
    .update(`${SYSTEM}\n${planInput(kb)}`)
    .digest("hex")
    .slice(0, 32)

/** Titles that differ only in seniority or word order search the same postings, so the plan keeps one of them. */
function dedupe(titles: PlanTitle[]) {
  const seen = new Set<string>()
  return titles.filter(({ title }) => {
    const key = titleWords(title).sort().join(" ")
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** The titles known without a model: the desired roles, then the most recent title on the resume. */
export function basePlan(kb: KnowledgeBase): SearchPlan {
  const current = kb.profile.experience[0]?.title || kb.profile.headline
  return {
    titles: dedupe([
      ...kb.preferences.desiredRoles.map((title) => ({
        title,
        kind: "chosen" as const,
      })),
      ...(current ? [{ title: current, kind: "current" as const }] : []),
    ]),
    basis: "",
    createdAt: new Date().toISOString(),
  }
}

/** The stored plan, when it was made from the profile and preferences as they are now. */
export async function storedPlan(kb: KnowledgeBase) {
  const plan = await store.searchPlan()
  return plan?.basis === basisOf(kb) ? plan : null
}

/** The titles to show before a search runs, without a model call; `stale` says the plan needs remaking. */
export async function planPreview(kb: KnowledgeBase) {
  const stored = await storedPlan(kb)
  return {
    titles: (stored ?? basePlan(kb)).titles.map((t) => t.title),
    stale: !stored,
  }
}

let pending: { basis: string; plan: Promise<SearchPlan> } | undefined

/**
 * The search plan for this profile, made once per change to it. When the model fails, the search still runs on
 * the titles known without one, and the next search tries again.
 */
export async function planFor(
  kb: KnowledgeBase,
  runId?: string
): Promise<SearchPlan> {
  const stored = await storedPlan(kb)
  if (stored) return stored
  const basis = basisOf(kb)
  if (pending?.basis !== basis)
    pending = { basis, plan: makePlan(kb, basis, runId) }
  return pending.plan
}

async function makePlan(kb: KnowledgeBase, basis: string, runId?: string) {
  const base = basePlan(kb)
  try {
    const { value } = await generateJson(ProposalSchema, {
      purpose: "search-plan",
      runId,
      system: SYSTEM,
      parts: [{ type: "text", text: planInput(kb) }],
    })
    const plan: SearchPlan = {
      titles: dedupe([
        ...base.titles.filter((t) => t.kind === "chosen"),
        ...value.titles.slice(0, MAX_PROPOSED),
      ]),
      basis,
      createdAt: new Date().toISOString(),
    }
    await store.saveSearchPlan(plan)
    return plan
  } catch (error) {
    console.warn(
      `Could not plan the search titles: ${error instanceof Error ? error.message : String(error)}`
    )
    return base
  } finally {
    if (pending?.basis === basis) pending = undefined
  }
}
