import "server-only"

import {
  generateText,
  NoObjectGeneratedError,
  Output,
  type ModelMessage,
} from "ai"
import { z } from "zod"

import { modelFor, providerLabels, type Steps } from "@/lib/ai"
import type { JobPosting, SearchCriteria } from "@/lib/domain"
import type { Home } from "@/lib/eligibility"
import { explainFailure, traceAttempt, usageOf } from "@/lib/llm"

const MAX_SEARCHES = 5
const MAX_FETCHES = 6
const MAX_ROUNDS = 3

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

const SYSTEM = `You find currently open job postings on the web for one candidate. Search job boards, company career pages, and professional networks.
Return only individual job postings, one job per URL. Search and listing pages are not postings: open the promising ones and take the individual postings from them.
Copy every URL exactly from a search result or a page you opened. Never invent or guess a URL, a company, or a posting.
Skip anything closed, expired, or older than about 60 days, and anything that clearly cannot hire where the candidate lives.`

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

/** Every http(s) link the search tools returned, normalized, so a posting's link must equal one of them. */
const evidenceUrls = (evidence: string) =>
  new Set(
    (evidence.match(/https?:\/\/[^\s"'<>\\]+/g) ?? []).map((u) =>
      normalize(u.replace(/[.,;:)]+$/, ""))
    )
  )

const grounded = (url: string, urls: Set<string>) =>
  isHttp(url) && urls.has(normalize(url))

/**
 * A job source that searches the live web with the provider's own search tool, centered on where the candidate
 * lives, so it finds the local and regional listings the remote-job boards never carry.
 */
export async function searchWebForJobs(
  criteria: SearchCriteria,
  home: Home | null,
  runId?: string
): Promise<JobPosting[]> {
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
  const ask = `Find up to 12 currently open postings for "${criteria.query}"${criteria.location ? ` in ${criteria.location}` : ""}${criteria.remoteOnly ? ", remote only" : ""}. ${where}`

  const record = traceAttempt({ purpose: "web-search-jobs", runId })
  const messages: ModelMessage[] = [{ role: "user", content: ask }]
  const steps: Steps = []
  const started = performance.now()
  const trace = (ok: boolean, error?: unknown) => {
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
      error,
    })
  }

  for (let round = 0; round < MAX_ROUNDS; round++) {
    let postings: z.infer<typeof PostingsSchema>["postings"]
    try {
      const result = await generateText({
        model: call.model,
        instructions: SYSTEM,
        messages,
        tools: search.tools(call.modelId, {
          searches: MAX_SEARCHES,
          fetches: MAX_FETCHES,
        }),
        output: Output.object({ schema: PostingsSchema }),
        maxOutputTokens: 8000,
        maxRetries: 3,
        ...call.settings,
        onStepEnd: (step) => {
          steps.push(step)
        },
      })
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
    const kept = postings.filter((p) => grounded(p.url, urls))
    const dropped = postings.length - kept.length
    trace(
      kept.length > 0,
      dropped
        ? `${dropped} of ${postings.length} postings had a URL no search or opened page returned`
        : undefined
    )
    if (!kept.length) {
      throw new Error(
        postings.length
          ? `Web search found ${postings.length} postings, but none linked to a page it had read, so all were dropped.`
          : "Web search found no open postings for this search."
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
