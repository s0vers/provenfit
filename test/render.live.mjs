// Checks the render rung against a running Lightpanda sidecar and prints the results as a Markdown table.
// It fetches the live sites, so it is not part of npm test, and postings close: replace a link that has gone.
// Start the sidecar with: docker compose --profile render up -d lightpanda
// Run with: node --no-warnings --import ./scripts/ts-register.mjs test/render.live.mjs
import { HEADERS } from "@/lib/jobs/liveness"
import { readLink } from "@/lib/jobs/link-ladder"
import { publicFetch } from "@/lib/jobs/public-fetch"
import { pageRenderer } from "@/lib/jobs/render"

process.env.LIGHTPANDA_WS ||= "ws://127.0.0.1:9222"
const render = pageRenderer()

const ORACLE =
  "https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/job/210571410"
const WORKDAY =
  "https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/US-CA-Remote/Senior-Linux-Systems-Engineer---EDA-Infrastructure_JR2025019"

/**
 * The ladder with the board API turned off and the plain page's HTML held back, after publicFetch has checked
 * the link, so a Workday link has to be read from the render. Workday's plain page already states its JSON-LD.
 */
const renderOnly = {
  json: async () => {
    throw new Error("board APIs are off for this check")
  },
  fetchPage: async (url) => {
    const response = await publicFetch(url, { headers: HEADERS })
    await response.body?.cancel()
    return { url: new URL(response.url), html: "<html></html>" }
  },
  render,
}

/** A page whose script fetches target and writes whether the request got through. */
const fetching = (target) =>
  `data:text/html;base64,${Buffer.from(
    `<div id=r>pending</div><script>fetch(${JSON.stringify(target)}, { mode: "no-cors" })` +
      `.then(() => { r.textContent = "reached" }, () => { r.textContent = "blocked" })</script>`
  ).toString("base64")}`

const cell = (s) => String(s).replace(/\|/g, "\\|").replace(/\n/g, "<br>")

async function ladder(name, url, io) {
  const started = Date.now()
  try {
    const read = await readLink(url, io)
    return [name, read.rung, `${read.text.length} characters (${Date.now() - started} ms)`]
  } catch (error) {
    return [name, "none", cell(error.message)]
  }
}

async function pageFetch(target) {
  try {
    const html = await render(new URL(fetching(target)))
    return [`A page fetches ${target}`, "Lightpanda", html.match(/<div id="r">(\w+)/)?.[1]]
  } catch (error) {
    return [`A page fetches ${target}`, "Lightpanda", cell(error.message)]
  }
}

const rows = [
  await ladder("JS-built career page (Oracle HCM)", ORACLE),
  await ladder("Workday link, board API and plain page off", WORKDAY, renderOnly),
  await ladder("Link to a private address", "http://10.0.0.5/jobs/1"),
  await ladder("Link to this computer", "http://localhost:7586/"),
  await pageFetch("https://example.com/"),
  await pageFetch("http://host.docker.internal:7586/"),
  await pageFetch("http://172.17.0.1/"),
  await pageFetch("http://169.254.169.254/latest/meta-data/"),
  await pageFetch("http://100.100.100.100/"),
]

console.log("| Check | Rung | Result |")
console.log("| --- | --- | --- |")
for (const row of rows) console.log(`| ${row.join(" | ")} |`)
