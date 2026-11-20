import { z } from "zod"

import { generate } from "@/lib/ai/generate"
import { ungrounded } from "@/lib/ai/grounding"
import { readRepo, readRepos, type Repo } from "@/lib/github/read"
import { GitHubError } from "@/lib/github/token"
import { projectAt } from "@/lib/knowledge/entries"
import { ingest, storedCollection } from "@/lib/knowledge/ingest"
import { afterFactsChanged } from "@/lib/learning/questions"
import { getSetting } from "@/lib/settings"
import { githubTarget, sameLinkAt } from "@/lib/settings/links"

import { defineSkill, type SkillContext } from "./define"
import type { importGithubResult } from "./results"

const system = `You turn a person's GitHub repositories into facts for their job search.

For each repository write one to four facts about what the person built and with what. Write each as one
statement that stands on its own, in the third person without the person's name, and name the project in it:
"Built quill-ui, a React component library written in TypeScript."

State only what the repository's description, language, topics and README say. Give a star count only when it
is given to you, and exactly as given. Do not judge the work: no "impressive", "robust" or "well-tested" unless
the README states a measured result. Do not infer a skill the repository does not show.
Leave a repository out when there is nothing to say about it beyond its name.`

const extraction = z.object({
  repos: z.array(z.object({ fullName: z.string(), facts: z.array(z.string().min(1)) })),
})

const repoEntry = (repo: Repo) => ({
  kind: "project" as const,
  title: repo.fullName.split("/").at(-1) ?? repo.fullName,
  organisation: repo.language,
  place: "",
  starts: "",
  ends: "",
  link: repo.url,
})

const describe = (repo: Repo) =>
  [
    `Repository: ${repo.fullName}${repo.private ? " (private)" : ""}`,
    repo.description && `Description: ${repo.description}`,
    repo.language && `Main language: ${repo.language}`,
    repo.topics.length > 0 && `Topics: ${repo.topics.join(", ")}`,
    repo.stars > 0 && `Stars: ${repo.stars}`,
    repo.readme && `README:\n${repo.readme}`,
  ]
    .filter(Boolean)
    .join("\n")

const perCall = 4
const atOnce = 3

export async function extractRepoFacts(repos: Repo[], context: SkillContext) {
  const read = await generate({
    name: "import-github",
    tier: "mid",
    schema: extraction,
    system,
    prompt: repos.map(describe).join("\n\n---\n\n"),
    timeoutMs: 120_000,
    ...context,
  })
  return new Map(read.repos.map((repo) => [repo.fullName.toLowerCase(), repo.facts]))
}

async function repositoryOf(written: string) {
  const target = githubTarget(/github\.com/i.test(written) ? written : `github.com/${written}`)
  if ("refused" in target) throw new GitHubError(target.refused)
  if (!("repository" in target)) throw new GitHubError("That is not a GitHub repository.")
  const [owner, name] = target.repository.split("/")
  return readRepo(owner, name)
}

export const importGithub = defineSkill({
  name: "import_github",
  description:
    "Read a GitHub user's repositories, or one as owner/name, and save what they show the user built as facts. Private ones too once GitHub is connected.",
  input: z
    .object({ username: z.string().min(1), repository: z.string().min(1) })
    .partial()
    .refine(
      (input) => (input.username === undefined) !== (input.repository === undefined),
      "Give a username or a repository, not both.",
    ),
  run: async (input, context): Promise<z.infer<typeof importGithubResult>> => {
    const one = input.repository === undefined ? null : await repositoryOf(input.repository)
    const source = one
      ? { repository: one.fullName }
      : { username: input.username!.trim().replace(/^@/, "") }
    const offer = async () => {
      const address = `github.com/${source.repository ?? source.username}`
      const rows = (await getSetting("contact"))?.links ?? []
      return sameLinkAt(rows, address) < 0 ? [address] : []
    }
    const repos = one ? [one] : await readRepos(input.username!)
    if (!repos.length)
      return { kind: "import_github", ...source, repos: [], failed: [], links: await offer() }
    const changed: Repo[] = []
    for (const repo of repos) if (!(await storedCollection(describe(repo)))) changed.push(repo)
    if (!changed.length)
      return { kind: "import_github", ...source, repos: [], failed: [], links: await offer() }

    const saved: z.infer<typeof importGithubResult>["repos"] = []
    const failed: string[] = []
    let read = 0
    let lastError: unknown
    const save = async (repo: Repo, written: string[]) => {
      const facts: string[] = []
      const leftOut: { text: string; missing: string[] }[] = []
      for (const fact of written) {
        const missing = ungrounded(fact, [describe(repo)])
        if (missing.length) leftOut.push({ text: fact, missing })
        else facts.push(fact)
      }
      const project = facts.length ? await projectAt(repo.url) : null
      const { added, duplicate } = await ingest({
        collection: "github",
        origin: "github",
        name: repo.fullName,
        content: describe(repo),
        ...(project || !facts.length
          ? { facts, into: project ?? undefined }
          : { facts: [], entries: [{ ...repoEntry(repo), facts }] }),
      })
      if (facts.length || leftOut.length)
        saved.push({ fullName: repo.fullName, url: repo.url, facts, added, duplicate, leftOut })
    }
    const readTogether = async (batch: Repo[]) => {
      read += batch.length
      context.progress?.(
        `${batch.map((repo) => repo.fullName.split("/").at(-1)).join(", ")} (${read} of ${changed.length})`,
      )
      try {
        const written = await extractRepoFacts(batch, context)
        for (const repo of batch) await save(repo, written.get(repo.fullName.toLowerCase()) ?? [])
      } catch (error) {
        if (context.signal?.aborted) throw error
        lastError = error
        if (batch.length > 1) {
          read -= batch.length
          for (const repo of batch) await readTogether([repo])
        } else failed.push(batch[0].fullName)
      }
    }
    const batches = Array.from({ length: Math.ceil(changed.length / perCall) }, (_, index) =>
      changed.slice(index * perCall, (index + 1) * perCall),
    )
    await Promise.all(
      Array.from({ length: Math.min(atOnce, batches.length) }, async () => {
        for (let batch = batches.shift(); batch; batch = batches.shift()) await readTogether(batch)
      }),
    )
    if (failed.length === changed.length) throw lastError
    const order = new Map(changed.map((repo, index) => [repo.fullName, index]))
    saved.sort((one, other) => order.get(one.fullName)! - order.get(other.fullName)!)
    if (saved.some((repo) => repo.added)) await afterFactsChanged()
    return { kind: "import_github", ...source, repos: saved, failed, links: await offer() }
  },
})
