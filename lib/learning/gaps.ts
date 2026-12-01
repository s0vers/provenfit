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

const properNames = (() => {
  const found = new Set<string>()
  const letters = "abcdefghijklmnopqrstuvwxyz"
  for (const type of ["language", "region"] as const) {
    const named = new Intl.DisplayNames(["en"], { type })
    for (const first of letters)
      for (const second of letters) {
        const code = type === "region" ? (first + second).toUpperCase() : first + second
        try {
          const name = named.of(code)
          if (name && name !== code && !name.includes(" ")) found.add(name)
        } catch {
          continue
        }
      }
  }
  return found
})()

const lower = (text: string) =>
  properNames.has(text.split(/[\s,]/)[0]) ? text : text.charAt(0).toLowerCase() + text.slice(1)

const linkNamed = /\b(github|gitlab|bitbucket|git hosting|linkedin|website)\b/i
const asksForLink =
  /^(please\s+)?(provide|share|include|submit|send|attach|add|links?|upload)\b|\b(profile|url|link)s?\b/i
const instructionVerb =
  /^(please\s+)?(provide|submit|send|include|attach|upload|apply|complete|fill)\b/i
const applicationThing =
  /\b(resume|cv|cover letter|references?|transcripts?|samples?|salary|application|form|availability|notice period)\b/i

const actionVerbs = new Set(
  `assume build collaborate communicate contribute create debug define deliver deploy develop ensure establish
  identify implement improve maintain manage mentor migrate optimize prioritize solve take translate troubleshoot
  write`.split(/\s+/),
)

const verbOrNoun = new Set(
  "design document drive lead monitor own partner plan review scale ship support test use work".split(
    " ",
  ),
)

const objectStarts = new Set(
  `a an the and our your their its this these those new existing complex large multiple all every
  cross-functional end-to-end high-quality scalable reliable clean with across on in for closely effectively
  independently directly ownership`.split(/\s+/),
)

const nounEnding = /(?:tion|sion|ment|ing|ance|ence|ity|ship)$/

function isVerbPhrase(text: string) {
  const [first, second, ...rest] = text.toLowerCase().split(" ")
  if (actionVerbs.has(first)) return second !== "of"
  if (!verbOrNoun.has(first) || !second) return false
  if (objectStarts.has(second) || /ly$/.test(second)) return true
  return rest.length > 0 && second !== "of" && !nounEnding.test(second)
}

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

  const quality =
    /^(?:excellent|strong|good|solid|great|exceptional|outstanding|effective)\s/i.test(text) ||
    /\bskills$/i.test(text)
  if (quality) {
    const said = startsWithName(text) ? text : lower(text)
    const article = /^\S+ (?:understanding|grasp|command|background|foundation|eye)\b/i.test(said)
      ? "a "
      : ""
    return ask(`Do you have ${article}${said}?`, `Has ${article}${said}`)
  }

  const useOf = text.match(/^(?:the\s+)?use of (.+)$/i)
  if (useOf) return ask(`Have you used ${useOf[1]}?`, `Has used ${useOf[1]}`)
  const authorized = text.match(/^work authori[sz]ation (?:in|for) (.+)$/i)
  if (authorized)
    return ask(
      `Are you authorized to work in ${authorized[1]}?`,
      `Is authorized to work in ${authorized[1]}`,
    )
  const owned = text.match(
    /^own (transportation|transport|vehicle|car|laptop|computer|equipment|tools)$/i,
  )
  if (owned)
    return ask(
      `Do you have your own ${owned[1].toLowerCase()}?`,
      `Has their own ${owned[1].toLowerCase()}`,
    )
  const noun = text.match(/^(.+?)\s+experience$/i)?.[1]
  if (noun && !/(?:years?|of|with|in)/i.test(noun)) {
    if (startsWithName(noun)) return ask(`Have you worked with ${noun}?`, `Has worked with ${noun}`)
    return ask(`Do you have experience with ${lower(noun)}?`, `Has experience with ${lower(noun)}`)
  }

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

  if (isVerbPhrase(text)) return ask(`Can you ${lower(text)}?`, `Can ${lower(text)}`)
  if (startsWithName(text)) return ask(`Have you worked with ${text}?`, `Has worked with ${text}`)
  return ask(`Do you have experience with ${lower(text)}?`, `Has experience with ${lower(text)}`)
}
