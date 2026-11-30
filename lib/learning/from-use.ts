import { query } from "@/lib/db/client"
import { technologies } from "@/lib/jobs/technologies"
import { finder, prepare } from "@/lib/jobs/terms"

import { proposeLearning } from "./learnings"

const fillers = new Set(
  `a about above after again against all also am an and any are as at be because been before being below between
  both but by can could did do does doing down during each few for from further had has have having he her here
  hers him his how i if in into is it its just me more most my no nor not now of off on once only or other our
  ours out over own same she should so some such than that the their theirs them then there these they this those
  through to too under until up very was we were what when where which while who whom why will with would you
  your yours ability able experience experienced years year strong solid good great excellent knowledge skills
  skill working work worked using use used understanding familiarity proficiency proficient plus preferred
  required requirement must nice including include etc e g ie related relevant hands on level based tell know
  did done have has want need`.split(/\s+/),
)

export function phrasesOf(text: string) {
  const words = prepare(text.slice(0, 600)).spaced.trim().split(" ")
  const content = words.map((word) =>
    word.length >= 2 && !fillers.has(word) && !/^[\d+#]+$/.test(word) ? word : null,
  )
  const phrases = new Set<string>()
  content.forEach((word, at) => {
    if (!word) return
    phrases.add(word)
    const next = content[at + 1]
    if (next) phrases.add(`${word} ${next}`)
  })
  return [...phrases]
}

type Used = {
  subject: string
  text: string
  sent: string[]
  helped: string[]
}

type Row = {
  site: string
  subject: string
  phrases: string[]
  sent: Set<string>
  helped: string[]
}

async function readUse(): Promise<Row[]> {
  const rows = await query<Used & { site: string }>(
    `select site, coalesce(job_id, thread_id, id)::text as subject, text,
            found[1:sent]::text[] as sent, array(select distinct unnest(used || later))::text[] as helped
     from retrievals
     order by created_at, id`,
  )
  return rows.map((row) => ({
    site: row.site,
    subject: row.subject,
    phrases: phrasesOf(row.text),
    sent: new Set(row.sent),
    helped: row.helped,
  }))
}

type Mined = {
  naming: Map<string, Set<string>>
  rowsOf: Map<string, Row[]>
  helpedBy: Map<string, Map<string, Set<string>>>
}

function mine(rows: Row[]): Mined {
  const mined: Mined = { naming: new Map(), rowsOf: new Map(), helpedBy: new Map() }
  for (const row of rows)
    for (const phrase of row.phrases) {
      mined.naming.set(phrase, (mined.naming.get(phrase) ?? new Set<string>()).add(row.subject))
      const named = mined.rowsOf.get(phrase)
      if (named) named.push(row)
      else mined.rowsOf.set(phrase, [row])
      if (!row.helped.length) continue
      const facts = mined.helpedBy.get(phrase) ?? new Map<string, Set<string>>()
      for (const fact of row.helped)
        facts.set(fact, (facts.get(fact) ?? new Set<string>()).add(row.subject))
      mined.helpedBy.set(phrase, facts)
    }
  return mined
}

const boostRule = { subjects: 2, share: 1 / 2, termsPerFact: 3 }

type Boost = { factId: string; terms: string[]; support: number }

function boostsFrom(mined: Mined, skip: (phrase: string) => boolean): Boost[] {
  const byFact = new Map<string, { phrase: string; support: number; share: number }[]>()
  for (const [phrase, facts] of mined.helpedBy) {
    const naming = mined.naming.get(phrase)!.size
    let skipped: boolean | undefined
    for (const [fact, subjects] of facts) {
      if (subjects.size < boostRule.subjects) continue
      const share = subjects.size / naming
      if (share < boostRule.share) continue
      if (!mined.rowsOf.get(phrase)!.some((row) => !row.sent.has(fact))) continue
      skipped ??= skip(phrase)
      if (skipped) break
      const list = byFact.get(fact) ?? []
      list.push({ phrase, support: subjects.size, share })
      byFact.set(fact, list)
    }
  }
  return [...byFact]
    .map(([factId, list]) => {
      const best = list
        .sort(
          (a, b) =>
            b.support - a.support ||
            b.share - a.share ||
            b.phrase.split(" ").length - a.phrase.split(" ").length ||
            a.phrase.localeCompare(b.phrase),
        )
        .filter(
          (one, _, all) =>
            !all.some(
              (other) =>
                other !== one &&
                other.support >= one.support &&
                other.phrase.includes(one.phrase) &&
                other.phrase !== one.phrase,
            ),
        )
        .slice(0, boostRule.termsPerFact)
      return { factId, terms: best.map((one) => one.phrase), support: best[0].support }
    })
    .sort((a, b) => b.support - a.support || a.factId.localeCompare(b.factId))
}

const shortened = (text: string) => (text.length > 90 ? `${text.slice(0, 87).trimEnd()}...` : text)
const quoted = (terms: string[]) => terms.map((term) => `"${term}"`).join(" or ")

const commonInFacts = (facts: number) => Math.max(3, Math.ceil(facts / 20))

type MapNode = { key: string; factIds: string[]; spellings: string[] }

const listed = new Set(
  technologies
    .flatMap((tech) => [tech.name, ...tech.spellings])
    .map((one) => prepare(one).spaced.trim()),
)

function routedWords(nodes: MapNode[]) {
  const spelled = nodes.flatMap((node) => node.spellings.map((one) => prepare(one).spaced.trim()))
  return new Set([...spelled, ...listed])
}

const isRouted = (phrase: string, routed: Set<string>) =>
  routed.has(phrase) || phrase.split(" ").some((word) => routed.has(word))

const mapNodes = () =>
  query<MapNode>(
    `select n.key, n.spellings, array_agg(f.fact_id::text) as "factIds"
     from map_nodes n join map_node_facts f on f.node_key = n.key
     where not n.hidden group by n.key`,
  )

type Use = { rows: Row[]; mined: Mined; nodes: MapNode[]; routed: Set<string> }

async function readAll(): Promise<Use> {
  const [rows, nodes] = await Promise.all([readUse(), mapNodes()])
  return { rows, mined: mine(rows), nodes, routed: routedWords(nodes) }
}

async function proposeFrom(use: Use, leaveOut: Set<string>) {
  const facts = await query<{ text: string }>("select text from chunks where retired_at is null")
  const prepared = facts.map((fact) => prepare(fact.text))
  const common = (phrase: string) =>
    prepared.filter((fact) => finder(phrase)(fact)).length > commonInFacts(facts.length)
  const boosts = boostsFrom(
    use.mined,
    (phrase) => leaveOut.has(phrase) || isRouted(phrase, use.routed) || common(phrase),
  )
  if (!boosts.length) return 0
  const known = new Set(
    (
      await query<{ id: string }>(
        `select distinct unnest(fact_ids)::text as id from learnings where kind = 'retrieval'`,
      )
    ).map((row) => row.id),
  )
  const texts = new Map(
    (
      await query<{ id: string; text: string }>(
        "select id::text, text from chunks where id = any($1) and retired_at is null",
        [boosts.map((boost) => boost.factId)],
      )
    ).map((row) => [row.id, row.text]),
  )
  let proposed = 0
  for (const boost of boosts) {
    const text = texts.get(boost.factId)
    if (known.has(boost.factId) || !text) continue
    const made = await proposeLearning(
      {
        kind: "retrieval",
        statement: `Offer "${shortened(text)}" when a message mentions ${quoted(boost.terms)}`,
        direction: "prefer",
        terms: boost.terms,
        factIds: [boost.factId],
        support: boost.support,
      },
      null,
    )
    if (made) proposed++
  }
  return proposed
}

export async function proposeBoosts() {
  return proposeFrom(await readAll(), new Set())
}

const spellingRule = { subjects: 3, share: 1 / 2 }

type Spelling = { nodeKey: string; phrase: string; support: number }

function spellingsFrom({ rows, nodes, routed }: Use): Spelling[] {
  const asked = rows.filter((row) => row.site === "requirement")
  const naming = new Map<string, Set<string>>()
  for (const row of asked)
    for (const phrase of row.phrases)
      naming.set(phrase, (naming.get(phrase) ?? new Set<string>()).add(row.subject))
  const nodesOf = new Map<string, Set<string>>()
  for (const node of nodes)
    for (const fact of node.factIds)
      nodesOf.set(fact, (nodesOf.get(fact) ?? new Set<string>()).add(node.key))
  const holding = (facts: string[]) => {
    const [first, ...rest] = facts.map((fact) => nodesOf.get(fact) ?? new Set<string>())
    return [...first].filter((key) => rest.every((set) => set.has(key)))
  }
  const seen = new Map<string, { subjects: Set<string>; nodes: Set<string> | null }>()
  for (const row of asked) {
    if (!row.helped.length) continue
    const covering = holding(row.helped)
    for (const phrase of row.phrases) {
      if (isRouted(phrase, routed)) continue
      const one = seen.get(phrase) ?? { subjects: new Set<string>(), nodes: null }
      one.subjects.add(row.subject)
      one.nodes = new Set(one.nodes ? covering.filter((key) => one.nodes!.has(key)) : covering)
      seen.set(phrase, one)
    }
  }
  const size = new Map(nodes.map((node) => [node.key, node.factIds.length]))
  const kept = [...seen].filter(
    ([phrase, one]) =>
      one.subjects.size >= spellingRule.subjects &&
      one.subjects.size / naming.get(phrase)!.size >= spellingRule.share &&
      one.nodes?.size,
  )
  const within = (phrase: string, support: number) =>
    kept.some(
      ([other, one]) =>
        other !== phrase && other.split(" ").includes(phrase) && one.subjects.size >= support,
    )
  return kept
    .filter(([phrase, one]) => !within(phrase, one.subjects.size))
    .map(([phrase, one]) => ({
      phrase,
      support: one.subjects.size,
      nodeKey: [...one.nodes!].sort((a, b) => size.get(a)! - size.get(b)! || a.localeCompare(b))[0],
    }))
}

async function suggestFrom(use: Use) {
  const found = spellingsFrom(use)
  for (const one of found)
    await query(
      `insert into spelling_suggestions (node_key, phrase, support) values ($1, $2, $3)
       on conflict (node_key, phrase) do update set support = excluded.support
       where spelling_suggestions.state = 'suggested'`,
      [one.nodeKey, one.phrase, one.support],
    )
  return found
}

export async function suggestSpellings() {
  return suggestFrom(await readAll())
}

export async function learnFromUse() {
  try {
    const use = await readAll()
    const spellings = await suggestFrom(use)
    await proposeFrom(
      use,
      new Set(spellings.flatMap((one) => [one.phrase, ...one.phrase.split(" ")])),
    )
  } catch (error) {
    console.error("Nothing could be learned from use:", error)
  }
}

const held = globalThis as { provenfitLearning?: Promise<void>; provenfitLearnAgain?: boolean }

export function learnSoon() {
  if (held.provenfitLearning) {
    held.provenfitLearnAgain = true
    return
  }
  held.provenfitLearning = (async () => {
    do {
      held.provenfitLearnAgain = false
      await learnFromUse()
    } while (held.provenfitLearnAgain)
  })().finally(() => {
    held.provenfitLearning = undefined
  })
}
