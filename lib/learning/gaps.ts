import { technologies } from "@/lib/jobs/technologies"
import type { LinkKind } from "@/lib/settings/links"

export type Gap =
  | { kind: "ask"; question: string; fact: string }
  | { kind: "link"; link: LinkKind }
  | { kind: "instruction" }

export function whoAsks({ askedBy, askedInChat }: { askedBy: number; askedInChat: number }) {
  const jobs = `${askedBy} ${askedBy === 1 ? "job asks" : "jobs ask"} for it`
  if (!askedInChat) return jobs
  return askedBy ? `${jobs}, and you mentioned it in a chat` : "You mentioned it in a chat"
}

const ask = (question: string, fact: string): Gap => ({ kind: "ask", question, fact })
const lower = (word: string) => word.charAt(0).toLowerCase() + word.slice(1)

const linkNamed = /\b(github|gitlab|bitbucket|git hosting|linkedin|website)\b/i
const asksForLink =
  /^(please\s+)?(provide|share|include|submit|send|attach|add|links?|upload)\b|\b(profile|url|link)s?\b/i
const instructionVerb =
  /^(please\s+)?(provide|submit|send|include|attach|upload|apply|complete|fill)\b/i
const applicationThing =
  /\b(resume|cv|cover letter|references?|transcripts?|samples?|salary|application|form|availability|notice period)\b/i

export const actionVerbs = new Set(
  `assume build collaborate communicate contribute create debug define deliver deploy design develop document drive
  ensure establish identify implement improve lead maintain manage mentor migrate monitor optimize own partner plan
  prioritize review scale ship solve support take test translate troubleshoot use work write`.split(
    /\s+/,
  ),
)

const yearsFirst = /^(?:minimum(?:\s+of)?|min\.?|at\s+least|over|more\s+than)\s+(?=\d)/i

const named = technologies
  .flatMap((tech) => [tech.name, ...tech.spellings])
  .filter(
    (spelling) => /^[A-Z]/.test(spelling) && (!spelling.includes(" ") || /.[A-Z]/.test(spelling)),
  )

const startsWithName = (text: string) =>
  /^[A-Z0-9]{2,}\b|^\S*[A-Z].*[A-Z]|^\S*[\d.#+]/.test(text.split(" ")[0]) ||
  named.some((name) => text.startsWith(name) && !/[A-Za-z]/.test(text.charAt(name.length)))

const spoken = (requirement: string) =>
  requirement
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.?!]+$/, "")
    .replace(yearsFirst, "")

function yearsIn(text: string) {
  const found = text.match(
    /^(\d+(?:\s*(?:-|–|to)\s*\d+)?\+?)\s*(?:\+\s*)?years?(?:\s+of)?(?:\s+(?:professional|hands-on|relevant|commercial|industry))?(?:\s+experience)?(?:\s+(with|in|using|of))?(?:\s+(.+))?$/i,
  )
  if (!found) return null
  const [, count, preposition, said] = found
  return { count, preposition, what: said?.replace(/\s+experience$/i, "") }
}

export const sameTerm = (requirement: string) =>
  spoken(requirement)
    .replace(
      /^(?:(?:proven|solid|strong|hands-on|professional|demonstrated)\s+)?(?:experience\s+(?:with|using|in)|knowledge\s+of|familiarity\s+with)\s+/i,
      "",
    )
    .replace(/\s+experience$/i, "")
    .toLowerCase()

export const yearsOf = (requirement: string) => {
  const what = yearsIn(spoken(requirement))?.what
  return what ? what.toLowerCase() : null
}

export function gapOf(requirement: string): Gap {
  const text = spoken(requirement)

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

  const years = yearsIn(text)
  if (years) {
    const { count, preposition, what } = years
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

  const based = text.match(/^based in (.+)$/i)
  if (based) return ask(`Are you based in ${based[1]}?`, `Is based in ${based[1]}`)
  if (
    /\b(proficiency|fluency)\b/i.test(text) &&
    !/^(knowledge|understanding|familiarity|proficiency|fluency|expertise)\b/i.test(text)
  )
    return ask(`Do you have ${lower(text)}?`, `Has ${lower(text)}`)

  const ability = text.match(/^(?:the\s+)?(?:ability|able) to (.+)$/i)
  if (ability) return ask(`Can you ${ability[1]}?`, `Can ${ability[1]}`)

  if (/^(knowledge|understanding|familiarity|proficiency|fluency|expertise)\b/i.test(text))
    return ask(`Do you have ${lower(text)}?`, `Has ${lower(text)}`)
  if (/^(bachelor|master|degree|phd|diploma)/i.test(text))
    return ask(`Do you have a ${text}?`, `Has a ${text}`)

  if (/^(?:[A-Za-z]+ly\s+)?[A-Za-z]{2,}ing(?:\s+[a-z]|,|$)/.test(text))
    return ask(`Do you have experience ${lower(text)}?`, `Has experience ${lower(text)}`)

  if (actionVerbs.has(text.split(" ")[0].toLowerCase()))
    return ask(`Can you ${lower(text)}?`, `Can ${lower(text)}`)
  if (startsWithName(text)) return ask(`Have you worked with ${text}?`, `Has worked with ${text}`)
  return ask(`Do you have experience with ${lower(text)}?`, `Has experience with ${lower(text)}`)
}
