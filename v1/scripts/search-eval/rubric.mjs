// The frozen relevance judge for the search eval. Every label in the ground truth and every unlabeled posting a
// measured run surfaces goes through this one prompt, so labels stay comparable across runs.
import { appendFile, readFile } from "node:fs/promises"

import { z } from "zod"

import { homeFrom } from "../../lib/eligibility.ts"
import { generateJson } from "../../lib/llm.ts"
import { neutralizeTags } from "../../lib/text.ts"

export const LABELS_FILE = ".audit/search-eval/labels.jsonl"

const LabelSchema = z.object({
  labels: z.array(
    z.object({
      id: z.string(),
      label: z.number().int().min(0).max(2),
      hires: z.enum(["home", "worldwide", "unclear", "excluded"]),
      reason: z.string().describe("Under 20 words"),
    })
  ),
})

const ACRONYM = /^(apac|emea|latam|mena|anz)$/
const titleCase = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase())

/** The rubric for where the candidate lives: their country and city, and the region names that admit them. */
export function rubric(home) {
  const country = titleCase(home.country)
  const places = [home.country, ...home.places.filter((p) => p !== home.country)].slice(0, 2).map(titleCase).join(" or ")
  const regions = home.regions
    .filter((r) => /^[a-z]+$/.test(r))
    .sort((a, b) => Number(ACRONYM.test(b)) - Number(ACRONYM.test(a)))
    .slice(0, 2)
    .map((r) => (ACRONYM.test(r) ? r.toUpperCase() : titleCase(r)))
    .join(" or ")
  return `You label job postings for one candidate, for a search engine's ground truth. Be strict and literal: read the posting text, never assume.
label 2 (should be found): a software engineering role whose core work is web or app product engineering in the candidate's stack (TypeScript or JavaScript with React, Next.js, or Node.js; full-stack, frontend, Node backend, product engineer, React Native), at a level they can reach (asks 5 years or fewer, or does not say; "Senior" counts only when its stated years are 5 or fewer), and the posting hires in ${country} (names ${places}, says worldwide or anywhere, names ${regions}, or is a contract open to any country).
label 1 (acceptable): a software role that fits in part: their stack is used but the main language is another, or it asks 6 to 7 years, or it is remote and never says where it hires.
label 0 (weak): anything else, such as another field, staff, principal, or manager level, 8 or more years, a stack they do not use, or a posting that limits hiring to places that exclude ${country}.
hires: home when the text names ${places}, worldwide when it says anywhere, worldwide, global, ${regions}, unclear when it never says, excluded when it limits hiring to places that leave ${country} out.`
}

export function candidateBlock({ profile, preferences }) {
  return [
    `${profile.name}, ${profile.headline}. Lives in ${profile.location}.`,
    profile.summary,
    `Roles: ${profile.experience.map((e) => `${e.title} at ${e.company} (${e.start} to ${e.end})`).join("; ")}`,
    `Skills: ${profile.skills.flatMap((g) => g.items).join(", ")}`,
    `Wants: ${preferences.desiredRoles.join(", ")}`,
    `Seniority: ${preferences.seniority}`,
    `Work authorization: ${preferences.workAuthorization}`,
  ].join("\n")
}

const postingBlock = (p, chars) =>
  `<posting id="${p.id}">${neutralizeTags(`${p.title} at ${p.company} | ${p.location} | ${p.url}\n${p.description.slice(0, chars)}`)}</posting>`

/** Labels postings in batches with the given purpose's model; returns id -> label. Does not touch the cache. */
export async function judgePostings(kb, postings, { purpose = "judge", batch = 8, chars = 3500, runId } = {}) {
  const out = new Map()
  const batches = []
  for (let i = 0; i < postings.length; i += batch) batches.push(postings.slice(i, i + batch))
  let next = 0
  const worker = async () => {
    while (next < batches.length) {
      const group = batches[next++]
      try {
        const { value } = await generateJson(LabelSchema, {
          purpose,
          runId,
          context: `CANDIDATE\n${candidateBlock(kb)}`,
          system: rubric(homeFrom(kb.profile, kb.preferences)),
          parts: [{ type: "text", text: `POSTINGS\n${group.map((p) => postingBlock(p, chars)).join("\n")}\n\nLabel every posting id.` }],
        })
        for (const l of value.labels) out.set(l.id, l)
      } catch (e) {
        console.warn(`judge batch failed: ${e.message}`)
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  return out
}

export async function readLabels() {
  const text = await readFile(LABELS_FILE, "utf8").catch(() => "")
  const labels = new Map()
  for (const line of text.split("\n").filter(Boolean)) {
    const l = JSON.parse(line)
    labels.set(l.key, l)
  }
  return labels
}

export const appendLabels = (rows) =>
  rows.length ? appendFile(LABELS_FILE, rows.map((r) => JSON.stringify(r)).join("\n") + "\n") : undefined
