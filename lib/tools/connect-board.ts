import { z } from "zod"

import { connectBoard } from "@/lib/jobs/boards/connect"
import { systems } from "@/lib/jobs/boards/systems"

import { defineTool } from "./define"

export const connectBoardTool = defineTool({
  name: "connect_board",
  description:
    "Connect a company's job board from a link to its careers page or to one of its postings, so its jobs are included in searches. Works for boards on Greenhouse, Lever and Ashby.",
  input: z.object({ link: z.string().min(1) }),
  output: z.object({
    system: z.enum(systems),
    slug: z.string(),
    name: z.string(),
    postings: z.number(),
  }),
  run: ({ link }) => connectBoard(link),
})
