import { z } from "zod"

import { PlainError } from "@/lib/ai/plain"
import { chooseRepositoriesUrl, startGithubSignIn } from "@/lib/github/app"
import { GitHubError } from "@/lib/github/token"

import { defineSkill } from "./define"
import type { connectGithubResult } from "./results"

export const connectGithub = defineSkill({
  name: "connect_github",
  description:
    "Start signing the user in to GitHub so their private repositories can be read. It shows them a code to enter on GitHub. Use it when they ask to connect GitHub or to include private repositories. It asks no model.",
  input: z.object({}),
  run: async (): Promise<z.infer<typeof connectGithubResult>> => {
    try {
      return {
        kind: "connect_github",
        ...(await startGithubSignIn()),
        chooseUrl: chooseRepositoriesUrl(),
      }
    } catch (error) {
      // It asks no model, so a request that went nowhere went nowhere at GitHub, and is said so.
      if (error instanceof PlainError) throw error
      throw new GitHubError("GitHub could not be reached.", { cause: error })
    }
  },
})
