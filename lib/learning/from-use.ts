import { query } from "@/lib/db/client"
import { technologies } from "@/lib/jobs/technologies"
import { prepare } from "@/lib/jobs/terms"

import { proposeLearning } from "./learnings"

export const minedSites = ["requirement", "chat"] as const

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

export type Evidence = {
  phrases: Map<string, Set<string>>
  helpedBy: Map<string, Map<string, Set<string>>>
  missedBy: Map<string, Map<string, Set<string>>>
  sentFor: Map<string, Map<string, Set<string>>>
}

const add = (map: Map<string, Map<string, Set<string>>>, a: string, b: string, subject: string) => {
  const inner = map.get(a) ?? new Map<string, Set<string>>()
  const set = inner.get(b) ?? new Set<string>()
  set.add(subject)
  inner.set(b, set)
  map.set(a, inner)
}

export async function readUse(sites: readonly string[] = minedSites): Promise<Used[]> {
  return query<Used>(
    `select coalesce(job_id, thread_id, id)::text as subject, text,
            found[1:sent]::text[] as sent, array(select distinct unnest(used || later))::text[] as helped
     from retrievals where site = any($1)
     order by created_at, id`,
    [sites],
  )
}

export function evidenceOf(rows: Used[]): Evidence {
  const evidence: Evidence = {
    phrases: new Map(),
    helpedBy: new Map(),
    missedBy: new Map(),
    sentFor: new Map(),
  }
  const helpedAnywhere = new Set(rows.flatMap((row) => row.helped))
  for (const row of rows) {
    const sent = new Set(row.sent)
    for (const phrase of phrasesOf(row.text)) {
      const subjects = evidence.phrases.get(phrase) ?? new Set<string>()
      subjects.add(row.subject)
      evidence.phrases.set(phrase, subjects)
      for (const fact of row.helped) add(evidence.helpedBy, phrase, fact, row.subject)
      for (const fact of helpedAnywhere)
        add(sent.has(fact) ? evidence.sentFor : evidence.missedBy, phrase, fact, row.subject)
    }
  }
  return evidence
}

export const boostRule = { subjects: 2, share: 2 / 3, termsPerFact: 3 }

export type Boost = { factId: string; terms: string[]; support: number }

export function boostsFrom(evidence: Evidence, leaveOut: Set<string> = new Set()): Boost[] {
  const byFact = new Map<string, { phrase: string; support: number; share: number }[]>()
  for (const [phrase, facts] of evidence.helpedBy) {
    if (leaveOut.has(phrase)) continue
    for (const [fact, subjects] of facts) {
      if (subjects.size < boostRule.subjects) continue
      const missed = evidence.missedBy.get(phrase)?.get(fact)?.size ?? 0
      if (!missed) continue
      const sentIdle = [...(evidence.sentFor.get(phrase)?.get(fact) ?? [])].filter(
        (subject) => !subjects.has(subject),
      ).length
      const share = subjects.size / (subjects.size + sentIdle)
      if (share < boostRule.share) continue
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

export async function proposeBoosts(leaveOut: Set<string> = new Set()) {
  const boosts = boostsFrom(evidenceOf(await readUse()), leaveOut)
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
    await proposeLearning(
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
    proposed++
  }
  return proposed
}

export const spellingRule = { subjects: 3 }

type MapNode = { key: string; factIds: string[]; spellings: string[] }

const known = new Set(
  technologies
    .flatMap((tech) => [tech.name, ...tech.spellings])
    .map((one) => prepare(one).spaced.trim()),
)

export type Spelling = { nodeKey: string; phrase: string; support: number }

export function spellingsFrom(rows: Used[], nodes: MapNode[]): Spelling[] {
  const spelled = new Set(
    nodes.flatMap((node) => node.spellings.map((one) => prepare(one).spaced.trim())),
  )
  const words = new Set([...spelled, ...known].flatMap((one) => one.split(" ")))
  const holding = (facts: string[]) =>
    nodes
      .filter((node) => facts.every((fact) => node.factIds.includes(fact)))
      .map((node) => node.key)
  const seen = new Map<string, { subjects: Set<string>; nodes: Set<string> | null }>()
  for (const row of rows) {
    if (!row.helped.length) continue
    const covering = holding(row.helped)
    for (const phrase of phrasesOf(row.text)) {
      if (phrase.split(" ").some((word) => words.has(word))) continue
      const one = seen.get(phrase) ?? { subjects: new Set<string>(), nodes: null }
      one.subjects.add(row.subject)
      one.nodes = new Set(one.nodes ? covering.filter((key) => one.nodes!.has(key)) : covering)
      seen.set(phrase, one)
    }
  }
  const size = new Map(nodes.map((node) => [node.key, node.factIds.length]))
  const kept = [...seen].filter(
    ([, one]) => one.subjects.size >= spellingRule.subjects && one.nodes?.size,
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

export async function suggestSpellings() {
  const [rows, nodes] = await Promise.all([
    readUse(["requirement"]),
    query<MapNode>(
      `select n.key, n.spellings, array_agg(f.fact_id::text) as "factIds"
       from map_nodes n join map_node_facts f on f.node_key = n.key
       where not n.hidden group by n.key`,
    ),
  ])
  const found = spellingsFrom(rows, nodes)
  for (const one of found)
    await query(
      `insert into spelling_suggestions (node_key, phrase, support) values ($1, $2, $3)
       on conflict (node_key, phrase) do update set support = excluded.support
       where spelling_suggestions.state = 'suggested'`,
      [one.nodeKey, one.phrase, one.support],
    )
  return found
}

export async function learnFromUse() {
  try {
    const spellings = await suggestSpellings()
    await proposeBoosts(new Set(spellings.flatMap((one) => [one.phrase, ...one.phrase.split(" ")])))
  } catch (error) {
    console.error("Nothing could be learned from use:", error)
  }
}
