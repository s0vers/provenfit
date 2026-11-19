import { createHash } from "node:crypto"

import type { PoolClient } from "pg"

import { pool, query } from "@/lib/db/client"
import { mentions } from "@/lib/jobs/terms"
import { technologies } from "@/lib/jobs/technologies"

type NodeKind = "skill" | "tool" | "project" | "role" | "certification" | "personal"

/** A fact as the build reads it: its text and the entry it belongs to. */
type MapFact = { id: string; text: string; entry: string | null }

/** A visible role or project of the user's background, which is a node holding the facts that belong to it. */
type MapEntry = {
  id: string
  kind: "role" | "project"
  title: string
  organisation: string
  link: string
}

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
export function names(text: string, spelling: string) {
  const literal = `(?<![\\w.])${escape(spelling)}(?![\\w])`
  // `mentions` drops a trailing "js" so a posting's "NextJS" finds a resume's "Next", which would let "three"
  // name Three.js and "charts" name Chart.js; such a spelling is matched as written.
  if (/js$/i.test(spelling)) return new RegExp(literal, "i").test(text)
  if (!commonSpellings.has(spelling.toLowerCase())) return mentions(text, spelling)
  if (!isWord(spelling)) return new RegExp(literal, "i").test(text)
  for (const match of text.matchAll(new RegExp(literal, "g"))) {
    const before = text.slice(0, match.index).trimEnd()
    if (before && !/[.!?:;•\n-]$/.test(before)) return true
  }
  return false
}

const personalPatterns: { name: (match: RegExpMatchArray) => string; pattern: RegExp }[] = [
  { name: (m) => `${m[1]} years of experience`, pattern: /(\d+\+?) years of experience/i },
  {
    name: (m) => `Speaks ${m[1]}`,
    pattern: /\b(?:[Ss]peaks?|[Ff]luent in|[Nn]ative)\s+([A-Z][a-z]+)/,
  },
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

/**
 * A role or project as a node. A repository keeps the key it had when repositories were read by their document,
 * `project:owner/name`, so the user's renames and hides of it still apply.
 */
function entryNode(entry: MapEntry, facts: MapFact[]): Candidate {
  const linked = facts.filter((fact) => fact.entry === entry.id).map((fact) => fact.id)
  if (entry.kind === "role") {
    const name = entry.organisation ? `${entry.title} at ${entry.organisation}` : entry.title
    return { ...roleNode(name), linked }
  }
  const repository = entry.link.match(/github\.com\/([^/?#]+\/[^/?#]+)/i)?.[1]
  return {
    key: keyOf("project", repository ?? entry.title),
    name: entry.title,
    kind: "project",
    cluster: "Projects",
    spellings: repository ? [entry.title, repository] : [entry.title],
    matched: [],
    linked,
  }
}

const roleNode = (name: string) => ({
  key: keyOf("role", name),
  name,
  kind: "role" as const,
  cluster: "Roles",
  spellings: [name],
  matched: [],
})

/** Every node the facts could make: each term of the list, each role and project, each personal detail. */
function candidates(facts: MapFact[], entries: MapEntry[]): Candidate[] {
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
  // A role's or project's facts often name neither, so they are joined by the entry they belong to. Two
  // entries with one name, such as a project on the resume and in a repository, are one node.
  const byEntry = new Map<string, Candidate>()
  for (const entry of entries) {
    const node = entryNode(entry, facts)
    const same = byEntry.get(node.key)
    if (same) same.linked.push(...node.linked)
    else byEntry.set(node.key, node)
  }
  const personal = facts.flatMap((fact) =>
    personalPatterns.flatMap(({ name, pattern }) => {
      const match = fact.text.match(pattern)
      return match ? [{ name: name(match), factId: fact.id }] : []
    }),
  )
  return [...terms, ...byEntry.values(), ...grouped(personal, "personal", "About")]
}

/** The user's change to one node: a name to show, the spellings it is matched by, whether it is hidden. */
type NameRow = { key: string; name: string | null; spellings: string[] | null; hidden: boolean }

const lower = (spelling: string) => spelling.toLowerCase()
const distinct = (spellings: string[]) =>
  spellings.filter(
    (spelling, at) => spellings.findIndex((other) => lower(other) === lower(spelling)) === at,
  )

// What a node is known by: its name, and for a repository its owner too, since two owners can share a name.
const identity = (candidate: Candidate) =>
  candidate.kind === "project" ? candidate.spellings : [candidate.name]

/**
 * The map the facts and the user's names make: the nodes that have facts, each with the facts about it and a
 * gist. A node whose name a row lists among its spellings is merged into that row's node.
 */
function buildMap(facts: MapFact[], entries: MapEntry[], rows: NameRow[]): Node[] {
  const ordered = [...facts].sort((a, b) => a.id.localeCompare(b.id))
  const found = candidates(ordered, entries)
  const byKey = new Map(found.map((candidate) => [candidate.key, candidate]))
  const rowOf = new Map(rows.map((row) => [row.key, row]))
  const listing = rows
    .filter((row) => row.spellings && byKey.has(row.key))
    .sort((a, b) => a.key.localeCompare(b.key))
  const into = (candidate: Candidate) =>
    listing.find(
      (row) =>
        row.key !== candidate.key &&
        identity(candidate).every((spelling) =>
          row.spellings!.some((listed) => lower(listed) === lower(spelling)),
        ),
    )?.key
  // A merge chain is flattened when it is made, but rows written before may still point at a merged node.
  const targetOf = (candidate: Candidate) => {
    const seen = new Set([candidate.key])
    let target = candidate.key
    for (;;) {
      const next = into(byKey.get(target)!)
      if (!next || seen.has(next)) return target
      seen.add(next)
      target = next
    }
  }
  const groups = new Map<string, Candidate[]>()
  for (const candidate of found) {
    const target = targetOf(candidate)
    groups.set(target, [...(groups.get(target) ?? []), candidate])
  }

  const nodes = [...groups].map(([key, members]): Node => {
    const own = byKey.get(key)!
    const row = rowOf.get(key)
    const taken = new Set(
      rows
        .filter((other) => other.key !== key)
        .flatMap((other) => other.spellings ?? [])
        .map(lower),
    )
    const spellings = distinct([
      own.name,
      ...(row?.spellings ?? members.flatMap((member) => member.spellings)).filter(
        (spelling) => !taken.has(lower(spelling)),
      ),
    ])
    // A repository, role or personal detail holds its facts by where they came from, so its own spellings
    // link nothing more; any other spelling, including one the user added, links the facts that name it.
    const structural = new Set(
      members
        .filter((member) => !member.matched.length)
        .flatMap((member) => member.spellings)
        .map(lower),
    )
    const matched = spellings.filter((spelling) => !structural.has(lower(spelling)))
    const factIds = new Set(members.flatMap((member) => member.linked))
    for (const fact of ordered)
      if (matched.some((spelling) => names(fact.text, spelling))) factIds.add(fact.id)
    return {
      key,
      name: row?.name ?? own.name,
      kind: own.kind,
      cluster: own.cluster,
      spellings,
      gist: "",
      hidden: row?.hidden ?? false,
      factIds: [...factIds].sort((a, b) => a.localeCompare(b)),
    }
  })
  const kept = nodes
    .filter((node) => node.factIds.length)
    .sort((a, b) => a.key.localeCompare(b.key))

  const text = new Map(ordered.map((fact) => [fact.id, fact.text]))
  const nodesOn = new Map<string, number>()
  for (const node of kept)
    for (const id of node.factIds) nodesOn.set(id, (nodesOn.get(id) ?? 0) + 1)
  // The fact that names the most of the nodes it shares facts with says best where the node sits.
  for (const node of kept)
    node.gist = text.get(
      [...node.factIds].sort(
        (a, b) =>
          nodesOn.get(b)! - nodesOn.get(a)! ||
          text.get(a)!.length - text.get(b)!.length ||
          a.localeCompare(b),
      )[0],
    )!
  return kept
}

const lockKey = 75860086

// A change to the term list changes what a build makes, so it counts as a change to what the build reads.
const termsHash = createHash("md5").update(JSON.stringify(technologies)).digest("hex")

type Hashed = { stored: string | null; facts: string; entries: string; names: string }
const readHash = /* sql */ `
  select (select hash from map_build) as stored,
         (select md5(coalesce(string_agg(json_build_array(c.id, c.entry_id)::text, ',' order by c.id), ''))
          from chunks c
          where c.retired_at is null) as facts,
         (select md5(coalesce(string_agg(
                   json_build_array(e.id, e.kind, e.title, e.organisation, e.link, e.hidden)::text, ','
                   order by e.id), ''))
          from entries e) as entries,
         (select md5(coalesce(string_agg(row_to_json(n)::text, ',' order by n.key), ''))
          from map_names n) as names`

const hashOf = (row: Hashed) =>
  createHash("md5").update(`${row.facts}|${row.entries}|${row.names}|${termsHash}`).digest("hex")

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

async function build() {
  const [first] = await query<Hashed>(readHash)
  if (first.stored === hashOf(first)) return

  const client = await pool.connect()
  let broken: Error | undefined
  try {
    // A session lock, not a transaction one, so the snapshot is taken only once the lock is held.
    await client.query("select pg_advisory_lock($1)", [lockKey])
    try {
      await client.query("begin isolation level repeatable read")
      const { rows } = await client.query<Hashed>(readHash)
      const hash = hashOf(rows[0])
      if (rows[0].stored === hash) {
        await client.query("commit")
        return
      }
      const started = performance.now()
      const facts = await client.query<MapFact>(
        "select id, text, entry_id as entry from chunks where retired_at is null",
      )
      const entries = await client.query<MapEntry>(
        `select id, kind, title, organisation, link from entries
         where not hidden and kind in ('role', 'project')`,
      )
      const names = await client.query<NameRow>(
        "select key, name, spellings, hidden from map_names",
      )
      const nodes = buildMap(facts.rows, entries.rows, names.rows)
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

/**
 * Builds the map again when what it is built from has changed since the last build, and does nothing
 * otherwise. Builds run one at a time, each from one snapshot, and the hash stored is the hash of that
 * snapshot, so a fact that commits while a build runs is mapped by the next refresh. A build that fails is
 * logged and the last map stays, since nothing that changed the facts or names should fail for it.
 */
export async function refreshMap() {
  await build().catch((error) => console.error("The profile map was not built:", error))
}

/** The nodes routing may match: every one the user has not hidden, with its spellings and its facts. */
export async function routableNodes() {
  return query<{ spellings: string[]; factIds: string[] }>(
    `select n.spellings, array_agg(f.fact_id::text order by f.fact_id) as "factIds"
     from map_nodes n join map_node_facts f on f.node_key = n.key
     where not n.hidden
     group by n.key order by n.key`,
  )
}

/** A node as Memory shows it: where it sits, its gist, how many facts it holds and whether one proves something. */
export type ShownNode = {
  key: string
  name: string
  cluster: string
  gist: string
  hidden: boolean
  facts: number
  proven: boolean
}

/** Two nodes that share facts, as many times as they share one. */
export type Connection = { source: string; target: string; facts: number }

/**
 * Requirements proven by each node's facts, and the jobs they belong to. A job's latest review counts whatever
 * its stale flag says, since adding any fact marks open reviews stale and proof must not vanish with it. A
 * retired fact is on no node, so a review that cites only that proves nothing here.
 */
const proofByNode = /* sql */ `
  select f.node_key as key, count(distinct (j.id, one.at))::int as requirements,
         count(distinct j.id)::int as jobs
  from jobs j
  cross join lateral jsonb_array_elements(j.review->'requirements') with ordinality as one(requirement, at)
  cross join lateral jsonb_array_elements(one.requirement->'evidence') cited
  join map_node_facts f on f.fact_id::text = cited->>'factId'
  where one.requirement->>'status' = 'proven' and ($1::text is null or f.node_key = $1)
  group by f.node_key`

/** The map as stored, hidden nodes included, with the connections between the nodes that are drawn. */
export async function readMap() {
  const [nodes, connections, proofOf] = await Promise.all([
    query<Omit<ShownNode, "proven">>(
      `select n.key, n.name, n.cluster, n.gist, n.hidden,
              (select count(*)::int from map_node_facts f where f.node_key = n.key) as facts
       from map_nodes n
       order by n.cluster, lower(n.name)`,
    ),
    query<Connection>(
      `select a.node_key as source, b.node_key as target, count(*)::int as facts
       from map_node_facts a
       join map_node_facts b on b.fact_id = a.fact_id and b.node_key > a.node_key
       join map_nodes na on na.key = a.node_key join map_nodes nb on nb.key = b.node_key
       where not na.hidden and not nb.hidden
       group by a.node_key, b.node_key
       order by a.node_key, b.node_key`,
    ),
    nodeProof(null),
  ])
  return {
    nodes: nodes.map((node): ShownNode => ({
      ...node,
      proven: proofOf(node.key).requirements > 0,
    })),
    connections,
  }
}

/** How many requirements each node's facts prove, across how many jobs, or the one node's when a key is given. */
export async function nodeProof(key: string | null) {
  const rows = await query<{ key: string; requirements: number; jobs: number }>(proofByNode, [key])
  const proofs = new Map(rows.map(({ key, ...proof }) => [key, proof]))
  return (node: string) => proofs.get(node) ?? { requirements: 0, jobs: 0 }
}

/** A node opened: its spellings, its facts, the drawn nodes it shares facts with, and what it proves. */
export type NodeCard = {
  key: string
  name: string
  spellings: string[]
  hidden: boolean
  facts: { id: string; text: string }[]
  connections: { key: string; name: string; facts: number }[]
  proof: { requirements: number; jobs: number }
}

/** Every node's card, or the one node's when a key is given; a key not on the map gives none. */
export async function nodeCards(key: string | null = null): Promise<NodeCard[]> {
  const [nodes, facts, connections, proofOf] = await Promise.all([
    query<Pick<NodeCard, "key" | "name" | "spellings" | "hidden">>(
      `select key, name, spellings, hidden from map_nodes where $1::text is null or key = $1
       order by key`,
      [key],
    ),
    query<{ node: string; id: string; text: string }>(
      `select f.node_key as node, c.id, c.text
       from map_node_facts f join chunks c on c.id = f.fact_id
       where $1::text is null or f.node_key = $1
       order by c.created_at, c.id`,
      [key],
    ),
    query<{ node: string; key: string; name: string; facts: number }>(
      `select a.node_key as node, b.node_key as key, n.name, count(*)::int as facts
       from map_node_facts a
       join map_node_facts b on b.fact_id = a.fact_id and b.node_key <> a.node_key
       join map_nodes n on n.key = b.node_key
       where not n.hidden and ($1::text is null or a.node_key = $1)
       group by a.node_key, b.node_key, n.name
       order by facts desc, lower(n.name)`,
      [key],
    ),
    nodeProof(key),
  ])
  return nodes.map((node) => ({
    ...node,
    facts: facts.filter((fact) => fact.node === node.key).map(({ id, text }) => ({ id, text })),
    connections: connections
      .filter((one) => one.node === node.key)
      .map(({ key, name, facts }) => ({ key, name, facts })),
    proof: proofOf(node.key),
  }))
}

type Change = { ok: true } | { ok: false; reason: string }
const gone: Change = { ok: false, reason: "That is no longer on the map." }
const taken: Change = { ok: false, reason: "Another node is called that. Merge them instead." }

/** The node as built, with the spellings its name row lists if it has one. */
async function nodeOnMap(key: string) {
  const [node] = await query<{ name: string; spellings: string[] }>(
    `select n.spellings[1] as name, coalesce(r.spellings, n.spellings) as spellings
     from map_nodes n left join map_names r on r.key = n.key where n.key = $1`,
    [key],
  )
  return node
}

/** The key of the node shown under this name, or spelled this way, if one is. */
export async function keyNamed(name: string) {
  const [node] = await query<{ key: string }>(
    `select key from map_nodes
     where lower(name) = lower($1) or exists (select 1 from unnest(spellings) one where lower(one) = lower($1))
     order by lower(name) = lower($1) desc, key limit 1`,
    [name.trim()],
  )
  return node?.key ?? null
}

/** Whether a node other than these is called, or spelled, any of these. */
async function calledElsewhere(spellings: string[], keys: string[]) {
  const rows = await query(
    `select 1 from map_nodes
     where key <> all($2) and exists (select 1 from unnest(name || spellings) one where lower(one) = any($1))
     union all
     select 1 from map_names
     where key <> all($2)
       and exists (select 1 from unnest(name || coalesce(spellings, '{}')) one where lower(one) = any($1))`,
    [spellings.map(lower), keys],
  )
  return rows.length > 0
}

/** Shows a node under another name. Its own name stays a spelling, so what it matches is unchanged. */
export async function renameNode(key: string, name: string): Promise<Change> {
  if (!(await nodeOnMap(key))) return gone
  if (await calledElsewhere([name], [key])) return taken
  await query(
    `insert into map_names (key, name) values ($1, $2)
     on conflict (key) do update set name = excluded.name`,
    [key, name],
  )
  await refreshMap()
  return { ok: true }
}

/** Replaces the spellings a node is matched by. Its own name is always kept among them. */
export async function setSpellings(key: string, spellings: string[]): Promise<Change> {
  const node = await nodeOnMap(key)
  if (!node) return gone
  const wanted = distinct([
    node.name,
    ...spellings.map((spelling) => spelling.trim()).filter(Boolean),
  ])
  const added = wanted.filter(
    (spelling) => !node.spellings.some((own) => lower(own) === lower(spelling)),
  )
  if (added.length && (await calledElsewhere(added, [key]))) return taken
  await query(
    `insert into map_names (key, spellings) values ($1, $2)
     on conflict (key) do update set spellings = excluded.spellings`,
    [key, wanted],
  )
  await refreshMap()
  return { ok: true }
}

/**
 * Merges one node into another: the other's row takes this one's spellings, so the next build links this one's
 * facts to it. This one's own row goes, so taking its name off the other's spellings brings it back as built.
 */
export async function mergeNode(key: string, into: string): Promise<Change> {
  if (key === into) return { ok: false, reason: "A node cannot be merged into itself." }
  const [from, target] = await Promise.all([nodeOnMap(key), nodeOnMap(into)])
  if (!from || !target) return gone
  if (await calledElsewhere(from.spellings, [key, into])) return taken
  const client = await pool.connect()
  try {
    await client.query("begin")
    await client.query(
      `insert into map_names (key, spellings) values ($1, $2)
       on conflict (key) do update set spellings = excluded.spellings`,
      [into, distinct([...target.spellings, ...from.spellings])],
    )
    await client.query("delete from map_names where key = $1", [key])
    await client.query("commit")
  } catch (error) {
    await client.query("rollback")
    throw error
  } finally {
    client.release()
  }
  await refreshMap()
  return { ok: true }
}

/** Hides a node from the map and from routing, or shows it again. Its facts stay facts. */
export async function setHidden(key: string, hidden: boolean): Promise<Change> {
  if (!(await nodeOnMap(key))) return gone
  await query(
    `insert into map_names (key, hidden) values ($1, $2)
     on conflict (key) do update set hidden = excluded.hidden`,
    [key, hidden],
  )
  await refreshMap()
  return { ok: true }
}
