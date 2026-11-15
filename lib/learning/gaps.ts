import type { LinkKind } from "@/lib/settings/links"

/**
 * What an open requirement becomes when the user is asked about it: a yes/no question about them with the fact
 * a yes saves, a prompt to add a kind of link, or nothing, for an instruction to applicants such as "Submit a
 * cover letter".
 */
export type Gap =
  | { kind: "ask"; question: string; fact: string }
  | { kind: "link"; link: LinkKind }
  | { kind: "instruction" }

const ask = (question: string, fact: string): Gap => ({ kind: "ask", question, fact })
const lower = (word: string) => word.charAt(0).toLowerCase() + word.slice(1)

const linkNamed = /\b(github|gitlab|bitbucket|git hosting|linkedin|website)\b/i
const asksForLink =
  /^(please\s+)?(provide|share|include|submit|send|attach|add|links?|upload)\b|\b(profile|url|link)s?\b/i
const instructionVerb =
  /^(please\s+)?(provide|submit|send|include|attach|upload|apply|complete|fill)\b/i
const applicationThing =
  /\b(resume|cv|cover letter|references?|transcripts?|samples?|salary|application|form|availability|notice period)\b/i

/**
 * Turns a requirement as a posting states it into what is asked of the user. Rules, not a model: requirements
 * come in a few shapes, and a rule never names anything the requirement does not. Migration 0021-question-facts
 * copied these rules into SQL to reword the facts saved before them; a change here rewords nothing stored.
 */
export function gapOf(requirement: string): Gap {
  const text = requirement
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.?!]+$/, "")

  if (/\bportfolio\b/i.test(text)) return { kind: "link", link: "site" }
  const named = text.match(linkNamed)?.[1].toLowerCase()
  if (named && asksForLink.test(text))
    return {
      kind: "link",
      link: named === "linkedin" ? "linkedin" : named === "website" ? "site" : "github",
    }
  if (
    (instructionVerb.test(text) && applicationThing.test(text)) ||
    /^(a\s+)?(resume|cv|cover letter|references)$/i.test(text)
  )
    return { kind: "instruction" }

  const years = text.match(
    /^(\d+\+?)\s*(?:\+\s*)?years?(?:\s+of)?(?:\s+(?:professional|hands-on|relevant|commercial|industry))?(?:\s+experience)?(?:\s+(with|in|using|of))?(?:\s+(.+))?$/i,
  )
  if (years) {
    const [, count, preposition, what] = years
    if (!what)
      return ask(`Do you have ${count} years of experience?`, `Has ${count} years of experience`)
    const joined = `${count} years of experience ${preposition?.toLowerCase() === "in" ? "in" : "with"} ${what}`
    return ask(`Do you have ${joined}?`, `Has ${joined}`)
  }

  const inWork = text.match(/^(project|production) experience (?:using|with|in) (.+)$/i)
  if (inWork) {
    const where = inWork[1].toLowerCase() === "project" ? "in a project" : "in production"
    return ask(`Have you used ${inWork[2]} ${where}?`, `Has used ${inWork[2]} ${where}`)
  }

  const experience = text.match(
    /^(?:(?:proven|solid|strong|hands-on|professional|demonstrated)\s+)?experience\s+(with|using|in)\s+(.+)$/i,
  )
  if (experience) {
    const [, preposition, what] = experience
    if (preposition.toLowerCase() === "using")
      return ask(`Have you used ${what}?`, `Has used ${what}`)
    const verb = `worked ${preposition.toLowerCase()}`
    return ask(`Have you ${verb} ${what}?`, `Has ${verb} ${what}`)
  }
  const experienceOf = text.match(/^experience\s+(.+)$/i)
  if (experienceOf)
    return ask(`Do you have experience ${experienceOf[1]}?`, `Has experience ${experienceOf[1]}`)

  const ability = text.match(/^(?:the\s+)?(?:ability|able) to (.+)$/i)
  if (ability) return ask(`Can you ${ability[1]}?`, `Can ${ability[1]}`)

  if (/^(knowledge|understanding|familiarity|proficiency|fluency|expertise)\b/i.test(text))
    return ask(`Do you have ${lower(text)}?`, `Has ${lower(text)}`)
  if (/^(bachelor|master|degree|phd|diploma)/i.test(text))
    return ask(`Do you have a ${text}?`, `Has a ${text}`)

  // "Removing unnecessary code", "Proactively growing the role": a gerund, followed by a word in lower case,
  // so "Spring Boot" stays a name.
  if (/^(?:[A-Za-z]+ly\s+)?[A-Za-z]{2,}ing(?:\s+[a-z]|,|$)/.test(text))
    return ask(`Do you have experience ${lower(text)}?`, `Has experience ${lower(text)}`)

  return ask(`Have you worked with ${text}?`, `Has worked with ${text}`)
}
