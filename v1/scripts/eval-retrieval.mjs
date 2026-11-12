// Retrieval eval against a running server loaded with the fixture resume (node scripts/seed-sample.mjs).
// Scores dense, lexical, and hybrid search at several lexical weights. Usage: node scripts/eval-retrieval.mjs [baseUrl]
import { mkdir, writeFile } from "node:fs/promises"

const base = process.argv[2] ?? "http://localhost:7586"

// Recruiter-style questions about the fixture resume and the chunks a correct answer must surface. Ids are
// positional (exp-0 is the first role, skills-4 the fifth skill group) and resolved to fact ids below.
const golden = [
  { q: "led a large frontend framework migration", relevant: ["exp-0"] },
  { q: "accessibility and WCAG compliance", relevant: ["exp-1", "skills-4"] },
  { q: "built and owned a design system component library", relevant: ["exp-0"] },
  { q: "real-time dashboards over websockets", relevant: ["exp-1", "skills-3"] },
  { q: "mentoring other engineers", relevant: ["exp-0"] },
  { q: "e-commerce storefronts on Shopify", relevant: ["exp-2"] },
  { q: "offline-first forms with local sync", relevant: ["project-0"] },
  { q: "has integrated an LLM API into a product", relevant: ["project-1"] },
  { q: "visual regression testing in CI", relevant: ["exp-0", "skills-2"] },
  { q: "computer science degree", relevant: ["education"] },
  { q: "cloud certification", relevant: ["certifications"] },
  { q: "made pages load faster", relevant: ["exp-0", "exp-2"] },
  { q: "data visualization with D3", relevant: ["exp-1", "skills-3"] },
  { q: "worked on financial products", relevant: ["exp-0", "summary", "about-0"] },
  { q: "authorized to work in the US and wants remote", relevant: ["preferences"] },
  { q: "GraphQL and PostgreSQL", relevant: ["skills-3"] },
  { q: "open source maintainer with community traction", relevant: ["project-0"] },
  { q: "rendering huge tables smoothly", relevant: ["exp-1"] },
  { q: "agency work across many client projects", relevant: ["exp-2"] },
  { q: "senior engineer who sets architecture direction", relevant: ["exp-0"] },
]

// Paraphrases that share almost no words with their target, so keyword overlap cannot carry them.
const paraphrased = [
  { q: "shepherded less experienced teammates", relevant: ["exp-0"] },
  { q: "made the product usable for people with disabilities", relevant: ["exp-1", "skills-4"] },
  { q: "university education in computing", relevant: ["education"] },
  { q: "ran a recurring forum where engineers reviewed system designs", relevant: ["exp-0"] },
  { q: "catches interface bugs before customers do", relevant: ["exp-0", "skills-2"] },
  { q: "built websites for a consultancy's customers", relevant: ["exp-2"] },
  { q: "keeps scrolling smooth with enormous grids of rows", relevant: ["exp-1"] },
  { q: "wants colleagues who sweat the details", relevant: ["about-0"] },
  { q: "shrank the bytes users download for images", relevant: ["exp-2"] },
  { q: "personal side project using generative AI", relevant: ["project-1"] },
]

async function post(path, body) {
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(`${path}: ${data.error}`)
  return data
}

const kb = await (await fetch(`${base}/api/profile`)).json()
if (kb?.profile.name !== "Jordan Rivera") throw new Error("Seed the fixture first: node scripts/seed-sample.mjs")
const byTitle = (kind, title) => kb.chunks.find((c) => c.kind === kind && c.title === title)?.id
function factFor(alias) {
  const [, kind, n] = alias.match(/^(exp|project|skills)-(\d+)$/) ?? []
  if (kind === "exp") return kb.chunks.find((c) => c.experienceIndex === Number(n))?.id
  if (kind === "project") return byTitle("project", kb.profile.projects[n]?.name)
  if (kind === "skills") return byTitle("skills", `${kb.profile.skills[n]?.category} skills`)
  return alias
}
const resolve = (set) => set.map(({ q, relevant }) => ({ q, relevant: relevant.map(factFor) }))

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function retrieveWithRetry(body) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await post("/api/retrieve", body)
    } catch (error) {
      if (attempt === 4 || !/quota/i.test(error.message)) throw error
      await sleep(30_000)
    }
  }
}

async function score({ mode, lexicalWeight }, set) {
  let hit1 = 0
  let recall3 = 0
  let mrr = 0
  for (const { q, relevant } of set) {
    const { hits } = await retrieveWithRetry({ query: q, mode, topK: 10, lexicalWeight })
    const ids = hits.map((h) => h.chunkId)
    const firstRelevant = ids.findIndex((id) => relevant.includes(id))
    if (firstRelevant === 0) hit1++
    if (firstRelevant >= 0) mrr += 1 / (firstRelevant + 1)
    recall3 += relevant.filter((id) => ids.slice(0, 3).includes(id)).length / relevant.length
  }
  const n = set.length
  return { hitAt1: hit1 / n, recallAt3: recall3 / n, mrr: mrr / n }
}

const configs = [
  { label: "dense", mode: "dense" },
  { label: "lexical", mode: "lexical" },
  { label: "hybrid w=1.0", mode: "hybrid", lexicalWeight: 1 },
  { label: "hybrid w=0.5", mode: "hybrid", lexicalWeight: 0.5 },
  { label: "hybrid w=0.3", mode: "hybrid", lexicalWeight: 0.3 },
]

const results = []
for (const [setName, set] of [["keyword", resolve(golden)], ["paraphrase", resolve(paraphrased)]]) {
  for (const config of configs) {
    const r = { set: setName, config: config.label, ...(await score(config, set)) }
    results.push(r)
    console.log(`${setName.padEnd(10)} ${config.label.padEnd(12)} hit@1 ${r.hitAt1.toFixed(2)}  recall@3 ${r.recallAt3.toFixed(2)}  MRR ${r.mrr.toFixed(3)}`)
  }
}
await mkdir(new URL("../.audit/", import.meta.url), { recursive: true })
await writeFile(
  new URL("../.audit/eval-retrieval.json", import.meta.url),
  JSON.stringify({ ranAt: new Date().toISOString(), queries: { keyword: golden.length, paraphrase: paraphrased.length }, results }, null, 2)
)
console.log(`\n${golden.length} keyword and ${paraphrased.length} paraphrase queries; results in .audit/eval-retrieval.json`)
