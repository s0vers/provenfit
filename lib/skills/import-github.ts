import { z } from "zod"

import { generate } from "@/lib/ai/generate"
import { readRepos, type Repo } from "@/lib/github/read"
import { ingest } from "@/lib/knowledge/ingest"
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
    `Repository: ${repo.fullName}`,
    repo.description && `Description: ${repo.description}`,
    repo.language && `Main language: ${repo.language}`,
    repo.topics.length > 0 && `Topics: ${repo.topics.join(", ")}`,
    repo.stars > 0 && `Stars: ${repo.stars}`,
    repo.readme && `README:\n${repo.readme}`,
  ]
    .filter(Boolean)
    .join("\n")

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
    "Read a GitHub user's public repositories and save what they show the user has built as facts. Use it when the user gives their GitHub username or asks to add their GitHub.",
  input: z.object({ username: z.string().min(1) }),
  run: async ({ username }, context): Promise<z.infer<typeof importGithubResult>> => {
    const repos = await readRepos(username)
    if (!repos.length) return { kind: "import_github", username, repos: [] }
    const factsFor = await extractRepoFacts(repos, context)

    const saved = []
    for (const repo of repos) {
      const facts = factsFor.get(repo.fullName.toLowerCase()) ?? []
      if (!facts.length) continue
      // The description of the repository is the document, so one that has not changed is not stored again.
      const { added, duplicate } = await ingest({
        collection: "github",
        origin: "github",
        name: repo.fullName,
        content: describe(repo),
        facts,
      })
      saved.push({ fullName: repo.fullName, url: repo.url, facts, added, duplicate })
    }
    if (saved.some((repo) => repo.added)) await afterFactsChanged()
    return { kind: "import_github", username, repos: saved }
  },
})
