import { z } from "zod"

import { connectBoard } from "@/lib/jobs/boards/connect"
import { systems } from "@/lib/jobs/boards/systems"

import { defineTool } from "./define"

export const connectBoardTool = defineTool({
  name: "connect_board",
  description:
    "Add a company's jobs to the user's searches from any address of the company: its website, careers page or one posting.",
  input: z.object({ link: z.string().min(1) }),
  output: z.object({
    system: z.enum(systems),
    slug: z.string(),
    name: z.string(),
    postings: z.number(),
  }),
  run: ({ link }) => connectBoard(link),
})
