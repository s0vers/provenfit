import type { z } from "zod"

import { PlainError } from "@/lib/ai/plain"

import { connectBoardTool } from "./connect-board"
import { editEntryTool } from "./edit-entry"
import { fetchPage } from "./fetch-page"
import { ingest } from "./ingest"
import { makePdf } from "./make-pdf"
import { notify } from "./notify"
import { readGithub } from "./read-github"
import { retrieve } from "./retrieve"
import { saveJobs } from "./save-jobs"
import { saveSettings } from "./save-settings"
import { scrape } from "./scrape"
import { searchJobs } from "./search-jobs"

/** Every tool, by the name the model calls it. A tool that is not listed here cannot be called. */
export const tools = {
  connect_board: connectBoardTool,
  edit_entry: editEntryTool,
  fetch_page: fetchPage,
  ingest,
  make_pdf: makePdf,
  notify,
  read_github: readGithub,
  retrieve,
  save_jobs: saveJobs,
  save_settings: saveSettings,
  scrape,
  search_jobs: searchJobs,
} as const

export type ToolName = keyof typeof tools

export class UnknownTool extends PlainError {}

/** Runs a tool by name, checking what goes in and what comes out. This is the only way a tool is run. */
export async function callTool<Name extends ToolName>(
  name: Name,
  input: z.input<(typeof tools)[Name]["input"]>,
): Promise<z.infer<(typeof tools)[Name]["output"]>>
export async function callTool(name: string, input: unknown): Promise<unknown>
export async function callTool(name: string, input: unknown): Promise<unknown> {
  const tool = (tools as Record<string, (typeof tools)[ToolName]>)[name]
  if (!tool) throw new UnknownTool(`There is no tool called "${name}".`)
  const run = tool.run as (input: unknown) => Promise<unknown>
  return tool.output.parse(await run(tool.input.parse(input)))
}
