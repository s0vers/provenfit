/** What the user is asked about an open requirement, and the fact a yes saves. */
export type Gap = { kind: "ask"; question: string; fact: string }

const ask = (question: string, fact: string): Gap => ({ kind: "ask", question, fact })
const lower = (word: string) => word.charAt(0).toLowerCase() + word.slice(1)

/**
 * Turns a requirement as a posting states it into a question about the user. Rules, not a model: requirements
 * come in a few shapes, and a rule never names anything the requirement does not.
 */
export function gapOf(requirement: string): Gap {
  const text = requirement
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.?!]+$/, "")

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
