import "server-only"

import {
  generateText,
  NoObjectGeneratedError,
  Output,
  type ModelMessage,
} from "ai"
import { z } from "zod"

import { modelFor, providerLabels, type Steps } from "@/lib/ai"
import type { JobPosting } from "@/lib/domain"
import { titleWords } from "@/lib/jobs/search-plan"
import type { Search } from "@/lib/jobs/sources"
import {
  explainFailure,
  markLast,
  traceAttempt,
  usageOf,
  withRetry,
} from "@/lib/llm"

const MAX_SEARCHES = 5
const MAX_FETCHES = 6
const MAX_ROUNDS = 3
/**
 * Titles one search asks for, best first. With all 12 of a plan's titles, 4 of 8 searches spent every search on
 * them and returned nothing; with one title, 1 of 18 did (Haiku calls in llm_calls, 2026-10-21 to 10-29).
 */
const MAX_TITLES = 3

const PostingsSchema = z.object({
  postings: z.array(
    z.object({
      title: z.string(),
      company: z.string(),
      location: z
        .string()
        .describe(
          "Where the job is, or where a remote job may hire, as the posting states it"
        ),
      remote: z.boolean(),
      url: z
        .string()
        .describe("The posting's URL, copied exactly from a search result"),
      description: z
        .string()
        .describe(
          "Three sentences: the role, its requirements, and anything about where it hires"
        ),
      postedAt: z
        .string()
        .describe("ISO date if the posting shows one, otherwise empty"),
    })
  ),
})

const SYSTEM = `You find currently open job postings on the web for one candidate. Search company career pages, applicant tracking systems (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Workday, and similar), and job boards.
Return only individual job postings, one job per URL. Search and listing pages are not postings: open the promising ones and take the individual postings from them.
Each URL must be the employer's own posting, where the candidate can apply for free without an account on a third-party site. When a board or aggregator lists a job, open it and return the employer's link it points to; if it shows none, skip the job.
Copy every URL exactly from a search result or a page you opened. Never invent or guess a URL, a company, or a posting.
Skip anything closed, expired, or older than about 60 days, and anything that clearly cannot hire where the candidate lives.
You have ${MAX_SEARCHES} searches and ${MAX_FETCHES} page reads. Search the titles in the order given. When they run out, return every posting you found so far.`

/** The configured provider has no built-in web search, so the search runs on the job boards alone. */
export class WebSearchUnavailable extends Error {}

const normalize = (url: string) => {
  try {
    const u = new URL(url)
    for (const key of [...u.searchParams.keys()])
      if (key.startsWith("utm_")) u.searchParams.delete(key)
    return `${u.host.replace(/^www\./, "")}${u.pathname.replace(/\/$/, "")}${u.search}`.toLowerCase()
  } catch {
    return url.toLowerCase()
  }
}

const isHttp = (url: string) => /^https?:\/\//i.test(url)

/** Aggregators that hide the employer's apply link behind their own sign-up or a paid plan. */
const GATED_HOSTS = [
  "dailyremote.com",
  "flexjobs.com",
  "jooble.org",
  "ziprecruiter.com",
  "talent.com",
  "lensa.com",
  "jobgether.com",
  "remoterocketship.com",
  "virtualvocations.com",
  "jobleads.com",
  "bebee.com",
  "simplyhired.com",
  "glassdoor.com",
]

/** Whether a link is a gated aggregator's copy of a job rather than a posting anyone can apply to. */
export const isGated = (url: string) => {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return GATED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))
  } catch {
    return false
  }
}

/** Every http(s) link the search tools returned, normalized, so a posting's link must equal one of them. */
const evidenceUrls = (evidence: string) =>
  new Set(
    (evidence.match(/https?:\/\/[^\s"'<>\\]+/g) ?? []).map((u) =>
      normalize(u.replace(/[.,;:)]+$/, ""))
    )
  )

const grounded = (url: string, urls: Set<string>) =>
  isHttp(url) && urls.has(normalize(url))

/** The first few titles that differ in their words, so a plan's 12 titles do not use up the searches. */
export function titlesToSearch(titles: string[]) {
  const seen = new Set<string>()
  return titles
    .filter((t) => {
      const words = titleWords(t).sort().join(" ")
      return !seen.has(words) && seen.add(words)
    })
    .slice(0, MAX_TITLES)
}

/** How a search used its rounds and tools, so a stored call tells running out of searches from finding nothing. */
function activity(steps: Steps, rounds: number) {
  const uses = new Map<string, number>()
  for (const part of steps.flatMap((s) => s.content))
    if (part.type === "tool-call")
      uses.set(part.toolName, (uses.get(part.toolName) ?? 0) + 1)
  const refused = (
    JSON.stringify(steps.map((s) => s.content)).match(/max_uses_exceeded/g) ??
    []
  ).length
  return [
    `${rounds} ${rounds === 1 ? "round" : "rounds"}, last stop ${steps.at(-1)?.rawFinishReason ?? "none"}`,
    uses.size &&
      `tools ${[...uses].map(([name, n]) => `${name} ${n}`).join(", ")}`,
    refused && `${refused} refused at the limit`,
  ]
    .filter(Boolean)
    .join("; ")
}

/**
 * A job source that searches the live web with the provider's own search tool, centered on where the candidate
 * lives, so it finds the local and regional listings the remote-job boards never carry.
 */
export async function searchWebForJobs({
  criteria,
  titles,
  home,
  runId,
}: Search): Promise<JobPosting[]> {
  const call = modelFor("web-search-jobs")
  const search = call.webSearch
  if (!search) {
    throw new WebSearchUnavailable(
      `${providerLabels[call.provider]} has no built-in web search, so this search used the job boards alone.`
    )
  }
  const where = home
    ? `The candidate lives in ${home.places.join(", ")}. Find roles based there, or remote roles that can hire someone there.`
    : "Find remote roles open to candidates worldwide."
  // Location stays in the prompt: the search tools' user location rejects many countries, Bangladesh among them.
  const quoted = titlesToSearch(titles).map((t) => `"${t}"`)
  const what =
    quoted.length === 1
      ? quoted[0]
      : `any of these titles: ${quoted.join(", ")}`
  const ask = `Find up to 12 currently open postings for ${what}${criteria.location ? ` in ${criteria.location}` : ""}${criteria.remoteOnly ? ", remote only" : ""}. ${where}`

  const record = traceAttempt({ purpose: "web-search-jobs", runId })
  const messages: ModelMessage[] = [{ role: "user", content: ask }]
  const steps: Steps = []
  const started = performance.now()
  let rounds = 0
  const trace = (ok: boolean, outcome: unknown) => {
    const usage = {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    }
    for (const step of steps)
      for (const [key, n] of Object.entries(usageOf(step.usage)))
        usage[key as keyof typeof usage] += n
    record({
      provider: call.provider,
      model: steps.at(-1)?.response.modelId ?? call.modelId,
      ok,
      latencyMs: performance.now() - started,
      ...usage,
      webSearches: search.count(steps),
      error: `${(outcome instanceof Error ? outcome.message : String(outcome)).replace(/\.$/, "")}. ${activity(steps, rounds)}`,
    })
  }

  while (rounds < MAX_ROUNDS) {
    rounds++
    let postings: z.infer<typeof PostingsSchema>["postings"]
    try {
      const result = await withRetry("web-search-jobs", (abortSignal) =>
        generateText({
          model: call.model,
          // Marked, so the provider caches the search results inside a round, and a resumed round reads the
          // paused one from cache.
          instructions: {
            role: "system",
            content: SYSTEM,
            providerOptions: call.cache,
          },
          messages: markLast(messages, call.cache),
          tools: search.tools(call.modelId, {
            searches: MAX_SEARCHES,
            fetches: MAX_FETCHES,
          }),
          output: Output.object({ schema: PostingsSchema }),
          maxOutputTokens: 8000,
          maxRetries: 0,
          abortSignal,
          ...call.settings,
          onStepEnd: (step) => {
            steps.push(step)
          },
        })
      )
      postings = result.output.postings
    } catch (error) {
      // Anthropic pauses a long server-side search turn; sending the paused turn back lets it carry on.
      const paused = steps.at(-1)
      if (
        NoObjectGeneratedError.isInstance(error) &&
        paused?.rawFinishReason === "pause_turn"
      ) {
        messages.push(...paused.response.messages)
        continue
      }
      const failure = explainFailure(error)
      trace(false, failure)
      throw failure
    }

    const evidence = await search.evidence(steps)
    const urls = evidenceUrls(evidence)
    const open = postings.filter((p) => !isGated(p.url))
    const gated = postings.length - open.length
    const kept = open.filter((p) => grounded(p.url, urls))
    const ungrounded = open.length - kept.length
    // Counts only: gated is a sign-up or paid aggregator, ungrounded a URL no search or opened page returned.
    trace(
      kept.length > 0,
      `Returned ${postings.length}, gated ${gated}, ungrounded ${ungrounded}, kept ${kept.length}`
    )
    if (!kept.length) {
      throw new Error(
        !postings.length
          ? "Web search found no open postings for this search."
          : `Web search found ${postings.length} postings, but none linked to a page it had read on a site that lets you apply for free, so all were dropped.`
      )
    }
    return kept.map((p) => ({
      id: `web:${normalize(p.url)}`,
      source: "web" as const,
      title: p.title,
      company: p.company,
      location: p.location,
      remote: p.remote,
      url: p.url,
      description: p.description,
      tags: [],
      salary: "",
      postedAt: /^\d{4}-\d{2}-\d{2}/.test(p.postedAt)
        ? p.postedAt.slice(0, 10)
        : "",
    }))
  }
  trace(false, "The search did not finish its turn.")
  throw new Error("Web search did not finish its turn.")
}
