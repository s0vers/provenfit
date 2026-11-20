import { execFileSync } from "node:child_process"
import { readdirSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"

import { test } from "vitest"

import { casesOf, readProfiles, writeResult } from "./cases"
import { dataDir } from "./labels"
import { modelIds, picked, rerankers } from "./models"

const kinds: Record<string, string> = {
  "nomic-embed-text-v1.5": "pipeline-mean",
  "embeddinggemma-300m": "sentence-embedding",
  "mxbai-embed-large-v1": "pipeline-cls",
  "qwen3-embedding-0.6b": "pipeline-last",
  "embeddinggemma-2": "pipeline-mean",
  "harrier-oss-v1-270m": "sentence-embedding",
  "harrier-oss-v1-0.6b": "sentence-embedding",
  "octen-embedding-0.6b": "pipeline-last",
  "snowflake-arctic-embed-m-v2.0": "pipeline-cls",
  "gte-modernbert-base": "pipeline-cls",
}

const sizeOf = (at: string): number =>
  statSync(at).isDirectory()
    ? readdirSync(at).reduce((sum, name) => sum + sizeOf(path.join(at, name)), 0)
    : statSync(at).size

test("each model's first load, memory, time per query and download size, in a process of its own", async () => {
  const [profile] = await readProfiles()
  const { cases } = casesOf(profile)
  const facts = profile.facts
  const questionsFile = path.join(dataDir, "footprint-questions.json")
  writeFileSync(
    questionsFile,
    JSON.stringify({
      asked: cases
        .filter((item) => item.kind !== "writer")
        .slice(0, 20)
        .map((item) => item.question),
      posting: cases.find((item) => item.kind === "writer")!.question,
      facts: facts.map((fact) => fact.text),
    }),
  )
  const rows = []
  const models = [
    ...Object.entries(kinds).map(([name, kind]) => ({ name, kind, id: modelIds[name] })),
    ...rerankers.map(({ name, id }) => ({ name, kind: "reranker", id })),
  ].filter(({ name }) => picked(name))
  for (const { name, kind, id } of models) {
    const measured = JSON.parse(
      execFileSync(process.execPath, ["evals/retrieval/footprint.mjs", id, kind, questionsFile], {
        encoding: "utf8",
        maxBuffer: 1e8,
      })
        .trim()
        .split("\n")
        .at(-1)!,
    )
    rows.push({
      name,
      ...measured,
      downloadMb: Math.round(sizeOf(path.join(".cache", "models", ...id.split("/"))) / 1e6),
    })
  }
  writeResult("footprint.json", rows)
  console.log(JSON.stringify(rows, null, 1))
})
