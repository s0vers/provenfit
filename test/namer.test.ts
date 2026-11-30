import { readFileSync } from "node:fs"

import { beforeEach, expect, test } from "vitest"

import { query } from "@/lib/db/client"
import { technologies } from "@/lib/jobs/technologies"
import { mentions, prepare } from "@/lib/jobs/terms"
import { namer, skillCover } from "@/lib/knowledge/map"

const plain = (text: string) =>
  ` ${text
    .toLowerCase()
    .replace(/\.js\b/g, "")
    .replace(/([a-z0-9]{2,})js\b/g, "$1")
    .replace(/[^a-z0-9+#]+/g, " ")
    .trim()} `

function mentionedBefore(text: string) {
  const haystack = plain(text)
  return (term: string) => {
    const needle = plain(term)
    if (!needle.trim()) return false
    return haystack.includes(needle) || haystack.includes(`${needle.trimEnd()}s `)
  }
}

const generic = ["site", "app", "web", "website", "portfolio", "template", "demo", "test", "api"]
const common = new Set(
  [
    ...technologies.filter((tech) => tech.common).flatMap((tech) => [tech.name, ...tech.spellings]),
    ...generic,
  ].map((spelling) => spelling.toLowerCase()),
)

function namedBefore(text: string) {
  const mentioned = mentionedBefore(text)
  return (spelling: string) => {
    const literal = `(?<![\\w.])${spelling.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`
    if (/js$/i.test(spelling)) return new RegExp(literal, "i").test(text)
    if (!common.has(spelling.toLowerCase())) return mentioned(spelling)
    if (!/^[A-Za-z]+$/.test(spelling)) return new RegExp(literal, "i").test(text)
    for (const match of text.matchAll(new RegExp(literal, "g"))) {
      const before = text.slice(0, match.index).trimEnd()
      if (before && !/[.!?:;•\n-]$/.test(before)) return true
    }
    return false
  }
}

const spellings = [
  ...technologies.flatMap((tech) => [tech.name, ...tech.spellings]),
  ...generic,
  "Three.js",
  "C++",
  "C#",
  ".NET",
  "Node.js",
  "React Native",
  "Kubernetes clusters",
  "",
  "   ",
  "a.b*c",
]

const texts = [
  readFileSync("test/fixtures/resume.txt", "utf8"),
  "Go is required. We write services in Go and golang tooling; GO home.",
  "Built the app. Shipped an app\nApp store releases; web: the website, a demo site and test APIs.",
  "React Native and React, NodeJS, Node.js, nextjs, Next.JS, Vue.js 3, three.js scenes and Threejs.",
  "C++ and C#, .NET 8, F#, PostgreSQL (Postgres), k8s, AWS/GCP, CI/CD, REST APIs, GraphQL.",
  "• Go\n- Rust\n: Java. Javascript, TypeScript; Swift! Kotlin? Dart",
  "Experience with docker-compose, Terraform, Kubernetes clusters, Kafka streams and Redis caches.",
  "",
]

test("a spelling is named exactly as before, for every spelling the map can hold", () => {
  for (const text of texts) {
    const named = namer(text)
    const before = namedBefore(text)
    for (const spelling of spellings)
      expect([text.slice(0, 30), spelling, named(spelling)]).toEqual([
        text.slice(0, 30),
        spelling,
        before(spelling),
      ])
  }
})

test("a term is mentioned exactly as before", () => {
  for (const text of texts)
    for (const term of spellings)
      expect([term, mentions(text, term)]).toEqual([term, mentionedBefore(text)(term)])
})

beforeEach(async () => {
  await query("truncate map_nodes cascade")
})

const node = (name: string, spellings: string[]) =>
  query(
    `insert into map_nodes (key, kind, name, cluster, spellings, gist, hidden)
     values ($1, 'tool', $2, 'Frontend', $3, '', false)`,
    [`tool:${name.toLowerCase()}`, name, spellings],
  )

test("the cover follows the map when its spellings change", async () => {
  const text = "We use React and Rust every day."
  await node("React", ["React"])
  expect((await skillCover())(prepare(text))).toBe(0.5)

  await node("Rust", ["Rust"])
  expect((await skillCover())(prepare(text))).toBe(1)

  await query("update map_nodes set spellings = '{ReactJS}' where name = 'React'")
  expect((await skillCover())(prepare(text))).toBe(0.5)
})
