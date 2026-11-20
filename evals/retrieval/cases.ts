import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

import { z } from "zod"

import { query } from "@/lib/db/client"

import { dataDir, evalSet, labels, sameFact, type EvalSet, type Labels } from "./labels"
import { bulk, shipped, type Candidate } from "./models"

export type Kind = "chat" | "requirement" | "writer"
export type Half = "fit" | "held"
export type Case = {
  profile: string
  kind: Kind
  key: string
  half: Half
  question: string
  needed: string[]
}
export type Fact = { id: string; text: string }
export type Posting = { id: string; title: string; company: string; description: string }

export type Profile = {
  name: string
  facts: Fact[]
  postings: Posting[]
  set: EvalSet
  labels: Labels
}

export const limits: Record<Kind, number> = { chat: 6, requirement: 4, writer: 40 }

export const fixturesDir = path.join(import.meta.dirname, "profiles")

const readJson = (at: string) => JSON.parse(readFileSync(at, "utf8"))

const fixtureFacts = z.array(z.object({ id: z.string(), document: z.string(), text: z.string() }))
const postings = z.array(
  z.object({ id: z.string(), title: z.string(), company: z.string(), description: z.string() }),
)

export const readUserFacts = () =>
  query<Fact>("select id, text from chunks where retired_at is null order by id")

async function userProfile(): Promise<Profile | null> {
  if (!existsSync(path.join(dataDir, "labels.json"))) return null
  return {
    name: "user",
    facts: await readUserFacts(),
    postings: postings.parse(readJson(path.join(dataDir, "inputs", "postings.json"))),
    set: evalSet.parse(readJson(path.join(dataDir, "eval-set.json"))),
    labels: labels.parse(readJson(path.join(dataDir, "labels.json"))),
  }
}

function fixtureProfile(name: string): Profile {
  const at = (file: string) => readJson(path.join(fixturesDir, name, file))
  return {
    name,
    facts: fixtureFacts.parse(at("facts.json")).map(({ id, text }) => ({ id, text })),
    postings: postings.parse(at("postings.json")),
    set: evalSet.parse(at("eval-set.json")),
    labels: labels.parse(at("labels.json")),
  }
}

export async function readProfiles(): Promise<Profile[]> {
  const fixtures = existsSync(fixturesDir)
    ? readdirSync(fixturesDir)
        .filter((name) => existsSync(path.join(fixturesDir, name, "labels.json")))
        .sort()
        .map(fixtureProfile)
    : []
  const user = await userProfile()
  return user ? [user, ...fixtures] : fixtures
}

const halfOf = (ids: string[]) => {
  const sorted = [...ids].sort()
  const fit = new Set(sorted.slice(0, Math.ceil(sorted.length / 2)))
  return (id: string): Half => (fit.has(id) ? "fit" : "held")
}

export function casesOf(profile: Profile) {
  const { set, labels: given } = profile
  const one = sameFact(given)
  const unique = (ids: string[]) => [...new Set(ids.map(one))]
  const conversationHalf = halfOf(set.scripts.map((script) => script.id))
  const postingHalf = halfOf(profile.postings.map((posting) => posting.id))
  const base = { profile: profile.name }

  const cases: Case[] = []
  for (const script of set.scripts)
    script.turns.forEach((turn, at) => {
      const label = given.turns.find(
        (found) => found.conversation === script.id && found.turn === at + 1,
      )!
      cases.push({
        ...base,
        kind: "chat",
        key: `${profile.name}/${script.id}/${at + 1}`,
        half: conversationHalf(script.id),
        question: turn.user.slice(0, 2000),
        needed: unique(label.factIds),
      })
    })
  for (const list of set.requirementLists)
    list.requirements.forEach((requirement, at) => {
      const label = given.requirements.find(
        (found) => found.jobId === list.jobId && found.requirement === at + 1,
      )!
      cases.push({
        ...base,
        kind: "requirement",
        key: `${profile.name}/${list.jobId}/${at + 1}`,
        half: postingHalf(list.jobId),
        question: requirement.text,
        needed: label.expected === "proven" ? unique(label.factIds) : [],
      })
    })
  for (const posting of profile.postings)
    cases.push({
      ...base,
      kind: "writer",
      key: `${profile.name}/${posting.id}`,
      half: postingHalf(posting.id),
      question: `${posting.title}\n${posting.description}`.slice(0, 2000),
      needed: unique(
        given.requirements
          .filter((label) => label.jobId === posting.id && label.expected === "proven")
          .flatMap((label) => label.factIds),
      ),
    })
  return { cases, one }
}

const runtimeDir =
  bulk.device === shipped.device && bulk.dtype === shipped.dtype
    ? ""
    : `${bulk.device}-${bulk.dtype}`

export function cached<T>(file: string, make: () => Promise<T>): Promise<T> {
  const at = path.join(dataDir, "cache", runtimeDir, file)
  if (existsSync(at)) return Promise.resolve(readJson(at) as T)
  return make().then((value) => {
    mkdirSync(path.dirname(at), { recursive: true })
    writeFileSync(at, JSON.stringify(value))
    return value
  })
}

export function writeResult(file: string, value: unknown) {
  const dir = path.join(dataDir, "results", runtimeDir)
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, file), JSON.stringify(value, null, 2))
}

export const factVectors = (candidate: Candidate, profile: string, facts: Fact[]) =>
  cached(`${candidate.name}-${profile}-facts.json`, async () => {
    const vectors = await candidate.on(bulk)(
      facts.map((fact) => fact.text),
      "document",
    )
    return Object.fromEntries(facts.map((fact, at) => [fact.id, vectors[at]]))
  })

export const dot = (a: number[], b: number[]) =>
  a.reduce((sum, value, at) => sum + value * b[at], 0)
