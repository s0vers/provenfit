import { z } from "zod"

import { connectBoard } from "@/lib/jobs/boards/connect"
import { systems } from "@/lib/jobs/boards/systems"

import { defineTool } from "./define"

export const connectBoardTool = defineTool({
  name: "connect_board",
  description:
    "Connect a company's jobs from any address of the company: its website, its careers page, or one of its postings. Finds the Greenhouse, Lever or Ashby board the company uses, or reads the jobs its own careers page declares, so they are included in searches.",
  input: z.object({ link: z.string().min(1) }),
  output: z.object({
    system: z.enum(systems),
    slug: z.string(),
    name: z.string(),
    postings: z.number(),
  }),
  run: ({ link }) => connectBoard(link),
})
