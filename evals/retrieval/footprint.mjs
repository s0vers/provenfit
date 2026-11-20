import { readFileSync } from "node:fs"
import path from "node:path"

import {
  AutoModel,
  AutoModelForSequenceClassification,
  AutoTokenizer,
  env,
  pipeline,
} from "@huggingface/transformers"

const [id, kind, questionsFile] = process.argv.slice(2)
env.cacheDir = path.join(process.cwd(), ".cache", "models")
const questions = JSON.parse(readFileSync(questionsFile, "utf8"))
const facts = questions.facts

const quiet = { dtype: "q8", session_options: { intraOpNumThreads: 4, interOpNumThreads: 1 } }
const megabytes = (bytes) => Math.round(bytes / 1e6)
const before = process.memoryUsage().rss
const loading = performance.now()

let run
const poolings = { "pipeline-mean": "mean", "pipeline-cls": "cls", "pipeline-last": "last_token" }
if (kind in poolings) {
  const extractor = await pipeline("feature-extraction", id, quiet)
  const pooling = poolings[kind]
  run = (text) => extractor([text], { pooling, normalize: true })
} else if (kind === "sentence-embedding") {
  const tokenizer = await AutoTokenizer.from_pretrained(id)
  const model = await AutoModel.from_pretrained(id, quiet)
  run = async (text) => model(await tokenizer([text], { padding: true, truncation: true }))
} else {
  const tokenizer = await AutoTokenizer.from_pretrained(id)
  const model = await AutoModelForSequenceClassification.from_pretrained(id, quiet)
  run = async (text) => {
    for (let at = 0; at < 80; at += 16) {
      const batch = facts.slice(at, Math.min(at + 16, 80))
      await model(
        await tokenizer(
          batch.map(() => text),
          { text_pair: batch, padding: true, truncation: true },
        ),
      )
    }
  }
}
const loadMs = performance.now() - loading
const loadedRss = process.memoryUsage().rss

const times = []
for (const question of questions.asked) {
  const started = performance.now()
  await run(question)
  times.push(performance.now() - started)
}
times.sort((a, b) => a - b)
const posting = performance.now()
await run(questions.posting)
const postingMs = performance.now() - posting

console.log(
  JSON.stringify({
    id,
    loadMs: Math.round(loadMs),
    loadedMb: megabytes(loadedRss - before),
    peakMb: megabytes(process.memoryUsage().rss - before),
    medianQueryMs: Math.round(times[Math.floor(times.length / 2)]),
    postingMs: Math.round(postingMs),
  }),
)
