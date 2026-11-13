import { z } from "zod"

import { generate } from "@/lib/ai/generate"
import { ungrounded } from "@/lib/ai/grounding"
import { readRepos, type Repo } from "@/lib/github/read"
import { ingest, storedCollection } from "@/lib/knowledge/ingest"
import { afterFactsChanged } from "@/lib/learning/questions"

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

// How many repositories are read at the same moment. More than a few and a shared provider starts refusing.
const atOnce = 3

/** The model step on its own, which is what the skill's eval measures. It stores no facts. */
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

export const importGithub = defineSkill({
  name: "import_github",
  description:
    "Read a GitHub user's repositories and save what they show the user has built as facts. Private ones are read too once GitHub is connected.",
  input: z.object({ username: z.string().min(1) }),
  run: async ({ username }, context): Promise<z.infer<typeof importGithubResult>> => {
    const repos = await readRepos(username)
    if (!repos.length) return { kind: "import_github", username, repos: [], failed: [] }
    // A repository that reads the same as last time is already stored, so the model is not shown it again.
    const changed = []
    for (const repo of repos) if (!(await storedCollection(describe(repo)))) changed.push(repo)
    if (!changed.length) return { kind: "import_github", username, repos: [], failed: [] }

    const saved: z.infer<typeof importGithubResult>["repos"] = []
    const failed: string[] = []
    let read = 0
    let lastError: unknown
    // One repository to a model call, a few at a time. A dozen in one call is a prompt of twelve thousand
    // tokens, which a slow provider takes minutes to start answering and which loses every repository when it
    // fails. This way each is saved as it is read, the user sees which one is being read, and a failure costs one.
    const readOne = async (repo: Repo) => {
      context.progress?.(`${repo.fullName.split("/").at(-1)}, ${++read} of ${changed.length}`)
      let written: string[]
      try {
        written = (await extractRepoFacts([repo], context)).get(repo.fullName.toLowerCase()) ?? []
      } catch (error) {
        if (context.signal?.aborted) throw error
        lastError = error
        failed.push(repo.fullName)
        return
      }
      const facts: string[] = []
      const leftOut: { text: string; missing: string[] }[] = []
      // A fact may only say what the repository shows, so one naming anything else is left out.
      for (const fact of written) {
        const missing = ungrounded(fact, [describe(repo)])
        if (missing.length) leftOut.push({ text: fact, missing })
        else facts.push(fact)
      }
      // The description of the repository is the document. It is stored even with no facts, so a repository
      // with nothing to say is remembered as read and not sent to the model again.
      const { added, duplicate } = await ingest({
        collection: "github",
        origin: "github",
        name: repo.fullName,
        content: describe(repo),
        facts,
      })
      if (facts.length || leftOut.length)
        saved.push({ fullName: repo.fullName, url: repo.url, facts, added, duplicate, leftOut })
    }
    const waiting = [...changed]
    await Promise.all(
      Array.from({ length: Math.min(atOnce, waiting.length) }, async () => {
        for (let repo = waiting.shift(); repo; repo = waiting.shift()) await readOne(repo)
      }),
    )
    // Nothing could be read at all: that is the provider failing, and the user is told so in its words.
    if (failed.length === changed.length) throw lastError
    // Shown in the order GitHub gave them, most recently worked on first, whichever finished first.
    const order = new Map(changed.map((repo, index) => [repo.fullName, index]))
    saved.sort((one, other) => order.get(one.fullName)! - order.get(other.fullName)!)
    if (saved.some((repo) => repo.added)) await afterFactsChanged()
    return { kind: "import_github", username, repos: saved, failed }
  },
})
