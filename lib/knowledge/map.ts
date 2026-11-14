import { createHash } from "node:crypto"

import type { PoolClient } from "pg"

import { pool, query } from "@/lib/db/client"
import { mentions } from "@/lib/jobs/terms"
import { technologies } from "@/lib/jobs/technologies"

type NodeKind = "skill" | "tool" | "project" | "role" | "certification" | "personal"

/** A fact as the build reads it: its text and the name of the document it came from. */
type MapFact = { id: string; text: string; collection: string; document: string }

/** A node the build can make, before it knows which facts are about it. */
type Candidate = {
  key: string
  name: string
  kind: NodeKind
  cluster: string
  /** Every way of writing it, the name first. */
  spellings: string[]
  /** The spellings a fact is linked by when it names one. */
  matched: string[]
  /** Facts that are about it by where they came from, whatever they name. */
  linked: string[]
}

type Node = Omit<Candidate, "matched" | "linked"> & {
  gist: string
  hidden: boolean
  factIds: string[]
}

// Repository names that say nothing about what the repository is, so they route only as written.
const genericRepos = [
  "site",
  "app",
  "web",
  "website",
  "portfolio",
  "template",
  "demo",
  "test",
  "api",
]

// Whether a spelling is also an ordinary word belongs to the spelling, so it keeps its rule on whichever node
// it ends up on.
const commonSpellings = new Set(
  [
    ...technologies.filter((tech) => tech.common).flatMap((tech) => [tech.name, ...tech.spellings]),
    ...genericRepos,
  ].map((spelling) => spelling.toLowerCase()),
)

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const isWord = (spelling: string) => /^[A-Za-z]+$/.test(spelling)

/**
 * Whether a text names something by this spelling. An ordinary spelling compares whole words in any case, as
 * `mentions` does. A spelling that is also a common word must be written with its capital and not as a
 * sentence's first word, so "Go ahead" and "react to this" name nothing; one that is not a word, such as
 * "golang" or "Next.js", is matched as written in any case.
 */
function names(text: string, spelling: string) {
  if (!commonSpellings.has(spelling.toLowerCase())) return mentions(text, spelling)
  const literal = `(?<![\\w.])${escape(spelling)}(?![\\w])`
  if (!isWord(spelling)) return new RegExp(literal, "i").test(text)
  for (const match of text.matchAll(new RegExp(literal, "g"))) {
    const before = text.slice(0, match.index).trimEnd()
    if (before && !/[.!?:;•\n-]$/.test(before)) return true
  }
  return false
}

const roleWords =
  "Developer|Engineer|Lead|Manager|Designer|Architect|Contributor|Consultant|Intern|Analyst|Scientist"
const rolePattern = new RegExp(
  `((?:[A-Z][\\w-]*\\s*/?\\s*)*?(?:${roleWords})(?:\\s*/\\s*[A-Z][\\w ]*?(?:${roleWords}))?)\\s+(?:at|on)\\s+([A-Z][\\w.-]*(?:[ -][A-Z][\\w.-]*)*)`,
  "g",
)
const personalPatterns: { name: (match: RegExpMatchArray) => string; pattern: RegExp }[] = [
  { name: (m) => `${m[1]} years of experience`, pattern: /(\d+\+?) years of experience/i },
  { name: (m) => `Speaks ${m[1]}`, pattern: /\b(?:speaks?|fluent in|native)\s+([A-Z][a-z]+)/ },
  {
    name: () => "Work eligibility",
    pattern: /\b(?:authori[sz]ed to work|work permit|visa|citizenship|eligible to work)\b/i,
  },
]

const keyOf = (kind: NodeKind, name: string) => `${kind}:${name.toLowerCase()}`

/** Groups facts under a name found in them, keeping the first way the name was written. */
function grouped(found: { name: string; factId: string }[], kind: NodeKind, cluster: string) {
  const byKey = new Map<string, Candidate>()
  for (const { name, factId } of found) {
    const key = keyOf(kind, name)
    const candidate = byKey.get(key) ?? {
      key,
      name,
      kind,
      cluster,
      spellings: [name],
      matched: [],
      linked: [],
    }
    if (!candidate.linked.includes(factId)) candidate.linked.push(factId)
    byKey.set(key, candidate)
  }
  return [...byKey.values()]
}

/** Every node the facts could make: each term of the list, each repository, each role and personal detail. */
function candidates(facts: MapFact[]): Candidate[] {
  const terms = technologies.map((tech): Candidate => {
    const spellings = [tech.name, ...tech.spellings]
    return {
      key: keyOf(tech.kind, tech.name),
      name: tech.name,
      kind: tech.kind,
      cluster: tech.category,
      spellings,
      matched: spellings,
      linked: [],
    }
  })
  // A repository's facts name only its short name, if anything, so they are joined by their document.
  const projects = new Map<string, Candidate>()
  for (const fact of facts) {
    if (fact.collection !== "github" || !fact.document.includes("/")) continue
    const key = `project:${fact.document.toLowerCase()}`
    const short = fact.document.split("/")[1]
    const project = projects.get(key) ?? {
      key,
      name: short,
      kind: "project" as const,
      cluster: "Projects",
      spellings: [short, fact.document],
      matched: [],
      linked: [],
    }
    project.linked.push(fact.id)
    projects.set(key, project)
  }
  const roles = facts
    .filter((fact) => fact.collection === "resume")
    .flatMap((fact) =>
      [...fact.text.matchAll(rolePattern)].map((match) => ({
        name: `${match[1].trim()} at ${match[2].trim()}`,
        factId: fact.id,
      })),
    )
  const personal = facts.flatMap((fact) =>
    personalPatterns.flatMap(({ name, pattern }) => {
      const match = fact.text.match(pattern)
      return match ? [{ name: name(match), factId: fact.id }] : []
    }),
  )
  return [
    ...terms,
    ...projects.values(),
    ...grouped(roles, "role", "Roles"),
    ...grouped(personal, "personal", "About"),
  ]
}

/** The map the facts make: the nodes that have facts, each with the facts about it and a gist. */
function buildMap(facts: MapFact[]): Node[] {
  const ordered = [...facts].sort((a, b) => a.id.localeCompare(b.id))
  const nodes = candidates(ordered)
    .map(({ matched, linked, ...candidate }) => {
      const factIds = new Set(linked)
      for (const fact of ordered)
        if (matched.some((spelling) => names(fact.text, spelling))) factIds.add(fact.id)
      return {
        ...candidate,
        gist: "",
        hidden: false,
        factIds: [...factIds].sort((a, b) => a.localeCompare(b)),
      }
    })
    .filter((node) => node.factIds.length)
    .sort((a, b) => a.key.localeCompare(b.key))

  const text = new Map(ordered.map((fact) => [fact.id, fact.text]))
  const nodesOn = new Map<string, number>()
  for (const node of nodes)
    for (const id of node.factIds) nodesOn.set(id, (nodesOn.get(id) ?? 0) + 1)
  // The fact that names the most of the nodes it shares facts with says best where the node sits.
  for (const node of nodes)
    node.gist = text.get(
      [...node.factIds].sort(
        (a, b) =>
          nodesOn.get(b)! - nodesOn.get(a)! ||
          text.get(a)!.length - text.get(b)!.length ||
          a.localeCompare(b),
      )[0],
    )!
  return nodes
}

const lockKey = 75860086

// A change to the term list changes what a build makes, so it counts as a change to what the build reads.
const termsHash = createHash("md5").update(JSON.stringify(technologies)).digest("hex")

const readHash = /* sql */ `
  select (select hash from map_build) as stored,
         md5(coalesce(string_agg(json_build_array(c.id, d.name)::text, ',' order by c.id), '')) as facts
  from chunks c join documents d on d.id = c.document_id
  where c.retired_at is null`

const hashOf = (row: { facts: string }) =>
  createHash("md5").update(`${row.facts}|${termsHash}`).digest("hex")

async function write(client: PoolClient, nodes: Node[], hash: string) {
  await client.query("delete from map_nodes")
  await client.query(
    `insert into map_nodes (key, kind, name, cluster, spellings, gist, hidden)
     select key, kind, name, cluster, array(select jsonb_array_elements_text(spellings)), gist, hidden
     from jsonb_to_recordset($1::jsonb)
       as v(key text, kind text, name text, cluster text, spellings jsonb, gist text, hidden boolean)`,
    [JSON.stringify(nodes)],
  )
  await client.query(
    `insert into map_node_facts (node_key, fact_id)
     select * from unnest($1::text[], $2::uuid[])`,
    [
      nodes.flatMap((node) => node.factIds.map(() => node.key)),
      nodes.flatMap((node) => node.factIds),
    ],
  )
  await client.query(
    `insert into map_build (hash, built_at) values ($1, now())
     on conflict (one) do update set hash = excluded.hash, built_at = excluded.built_at`,
    [hash],
  )
}

/**
 * Builds the map again when what it is built from has changed since the last build, and does nothing
 * otherwise. Builds run one at a time, each from one snapshot, and the hash stored is the hash of that
 * snapshot, so a fact that commits while a build runs is mapped by the next refresh.
 */
export async function refreshMap() {
  const [first] = await query<{ stored: string | null; facts: string }>(readHash)
  if (first.stored === hashOf(first)) return

  const client = await pool.connect()
  let broken: Error | undefined
  try {
    // A session lock, not a transaction one, so the snapshot is taken only once the lock is held.
    await client.query("select pg_advisory_lock($1)", [lockKey])
    try {
      await client.query("begin isolation level repeatable read")
      const { rows } = await client.query<{ stored: string | null; facts: string }>(readHash)
      const hash = hashOf(rows[0])
      if (rows[0].stored === hash) {
        await client.query("commit")
        return
      }
      const started = performance.now()
      const facts = await client.query<MapFact>(
        `select c.id, c.text, c.collection, d.name as document
         from chunks c join documents d on d.id = c.document_id
         where c.retired_at is null`,
      )
      const nodes = buildMap(facts.rows)
      await write(client, nodes, hash)
      await client.query("commit")
      console.log(
        `Built the profile map: ${nodes.length} nodes from ${facts.rows.length} facts in ${Math.round(performance.now() - started)} ms`,
      )
    } catch (error) {
      await client.query("rollback")
      throw error
    } finally {
      await client.query("select pg_advisory_unlock($1)", [lockKey])
    }
  } catch (error) {
    // A connection whose unlock may not have run is closed, which lets the lock go with it.
    broken = error instanceof Error ? error : new Error(String(error))
    throw error
  } finally {
    client.release(broken)
  }
}
