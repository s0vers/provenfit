import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"

import { z } from "zod"

import type { Site } from "@/lib/knowledge/use"

export type Kind = Extract<Site, "chat" | "requirement" | "writer">
export type Half = "learn" | "held"

export const limits: Record<Kind, number> = { chat: 6, requirement: 4, writer: 40 }
export const learnShare = 0.6

const id = z.string().min(1)

const facts = z.array(z.object({ id, document: z.string(), text: z.string() }))
const postings = z.array(
  z.object({ id, title: z.string(), company: z.string(), description: z.string() }),
)
const evalSet = z.object({
  scripts: z.array(
    z.object({
      id,
      turns: z.array(z.object({ user: z.string().min(1) })).min(1),
    }),
  ),
  requirementLists: z.array(
    z.object({ jobId: id, requirements: z.array(z.object({ text: z.string().min(1) })) }),
  ),
})
const labels = z.object({
  turns: z.array(z.object({ conversation: z.string(), turn: z.number(), factIds: z.array(id) })),
  requirements: z.array(
    z.object({
      jobId: id,
      requirement: z.number(),
      expected: z.string(),
      factIds: z.array(id),
    }),
  ),
  twins: z.array(z.tuple([id, id])),
})

export type Case = {
  kind: Kind
  key: string
  subject: string
  half: Half
  order: number
  question: string
  needed: string[]
}

export type Profile = {
  name: string
  facts: z.infer<typeof facts>
  cases: Case[]
  same: (fact: string) => string
}

export const profilesDir = path.join(import.meta.dirname, "profiles")

const read = (name: string, file: string) =>
  JSON.parse(readFileSync(path.join(profilesDir, name, file), "utf8"))

const halves = (ids: string[]) => {
  const sorted = [...ids].sort()
  const learn = new Set(sorted.slice(0, Math.round(sorted.length * learnShare)))
  return (subject: string): Half => (learn.has(subject) ? "learn" : "held")
}

export function readProfile(name: string): Profile {
  const set = evalSet.parse(read(name, "eval-set.json"))
  const given = labels.parse(read(name, "labels.json"))
  const posted = postings.parse(read(name, "postings.json"))
  const twin = new Map(given.twins.flatMap(([a, b]) => [[a, a] as const, [b, a] as const]))
  const same = (fact: string) => twin.get(fact) ?? fact
  const unique = (ids: string[]) => [...new Set(ids.map(same))]
  const conversationHalf = halves(set.scripts.map((script) => script.id))
  const postingHalf = halves(posted.map((posting) => posting.id))

  const cases: Case[] = []
  const add = (one: Omit<Case, "order">) => cases.push({ ...one, order: cases.length })
  for (const script of [...set.scripts].sort((a, b) => a.id.localeCompare(b.id)))
    script.turns.forEach((turn, at) =>
      add({
        kind: "chat",
        key: `${script.id}/${at + 1}`,
        subject: script.id,
        half: conversationHalf(script.id),
        question: turn.user.slice(0, 2000),
        needed: unique(
          given.turns.find((one) => one.conversation === script.id && one.turn === at + 1)
            ?.factIds ?? [],
        ),
      }),
    )
  for (const posting of [...posted].sort((a, b) => a.id.localeCompare(b.id))) {
    const proven = given.requirements.filter(
      (one) => one.jobId === posting.id && one.expected === "proven",
    )
    const list = set.requirementLists.find((one) => one.jobId === posting.id)
    list?.requirements.forEach((requirement, at) =>
      add({
        kind: "requirement",
        key: `${posting.id}/${at + 1}`,
        subject: posting.id,
        half: postingHalf(posting.id),
        question: requirement.text,
        needed: unique(proven.find((one) => one.requirement === at + 1)?.factIds ?? []),
      }),
    )
    add({
      kind: "writer",
      key: posting.id,
      subject: posting.id,
      half: postingHalf(posting.id),
      question: `${posting.title}\n${posting.description}`.slice(0, 2000),
      needed: unique(proven.flatMap((one) => one.factIds)),
    })
  }
  return { name, facts: facts.parse(read(name, "facts.json")), cases, same }
}

export const profileNames = () => readdirSync(profilesDir).sort()
