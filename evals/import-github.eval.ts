import { afterAll, expect, test } from "vitest"

import { pool } from "@/lib/db/client"
import { readRepos, type Repo } from "@/lib/github/read"
import { extractRepoFacts } from "@/lib/skills/import-github"

afterAll(() => pool.end())

// No model here: GitHub as it answers today, for an account that is certain to exist.
test("GitHub's public API still answers in the shape the reader expects", async () => {
  const repos = await readRepos("torvalds")
  console.log(
    repos.map((repo) => `${repo.fullName} (${repo.language || "no language"})`).join(", "),
  )
  expect(repos.length).toBeGreaterThan(0)
  expect(repos.every((repo) => repo.fullName.startsWith("torvalds/") && repo.url)).toBe(true)
  expect(repos.some((repo) => repo.readme.length > 0)).toBe(true)
})

const repos: Repo[] = [
  {
    fullName: "jordanrivera/quill-ui",
    description: "A React component library",
    language: "TypeScript",
    topics: ["react", "design-system", "accessibility"],
    stars: 120,
    url: "https://github.com/jordanrivera/quill-ui",
    readme: `# quill-ui
Accessible React components for product teams. 42 components, each tested with Playwright and audited
against WCAG 2.2. Used in production by Ledgerly.`,
    private: false,
  },
  {
    fullName: "jordanrivera/dotfiles",
    description: "",
    language: "Shell",
    topics: [],
    stars: 0,
    url: "https://github.com/jordanrivera/dotfiles",
    readme: "",
    private: false,
  },
]

test("import_github states what a repository shows, repeats numbers exactly, and does not praise", async () => {
  const facts = await extractRepoFacts(repos, { unattended: false })
  const quill = facts.get("jordanrivera/quill-ui") ?? []
  console.log(quill.join("\n"))
  const all = quill.join("\n")

  expect(quill.length).toBeGreaterThan(0)
  expect(quill.length).toBeLessThanOrEqual(4)
  expect(all).toMatch(/quill-ui/)
  expect(all).toMatch(/React/)
  expect(all).toMatch(/TypeScript|Playwright|WCAG/)
  // Every number must be one the repository gave.
  const given = "120 42 2.2"
  for (const number of all.match(/\d[\d.]*/g) ?? [])
    expect(given).toContain(number.replace(/\.$/, ""))
  expect(all).not.toMatch(/impressive|robust|high-quality|well-tested|Jordan/i)
  // A repository of shell dotfiles with no description says nothing worth a fact.
  expect(facts.get("jordanrivera/dotfiles") ?? []).toEqual([])
})
