import { z } from "zod"

import { chooseRepositoriesUrl, startGithubSignIn } from "@/lib/github/app"

import { defineSkill } from "./define"
import type { connectGithubResult } from "./results"

export const connectGithub = defineSkill({
  name: "connect_github",
  description:
    "Start signing the user in to GitHub so their private repositories can be read. It shows them a code to enter on GitHub. Use it when they ask to connect GitHub or to include private repositories. It asks no model.",
  input: z.object({}),
  run: async (): Promise<z.infer<typeof connectGithubResult>> => ({
    kind: "connect_github",
    ...(await startGithubSignIn()),
    chooseUrl: chooseRepositoriesUrl(),
  }),
})
