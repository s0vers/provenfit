import { z } from "zod"

import { readRepos } from "@/lib/github/read"

import { defineTool } from "./define"

export const readGithub = defineTool({
  name: "read_github",
  description:
    "Read a GitHub user's own public repositories, most recently active first: each one's description, main language, topics, stars and the top of its README.",
  input: z.object({ username: z.string().min(1) }),
  output: z.object({
    repos: z.array(
      z.object({
        fullName: z.string(),
        description: z.string(),
        language: z.string(),
        topics: z.array(z.string()),
        stars: z.number(),
        url: z.string(),
        readme: z.string(),
      }),
    ),
  }),
  run: async ({ username }) => ({ repos: await readRepos(username) }),
})
