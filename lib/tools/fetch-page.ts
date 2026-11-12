import { z } from "zod"

import { pageText } from "@/lib/web/html"
import { readPage } from "@/lib/web/read"

import { defineTool } from "./define"

// Enough for a long posting, and small enough that one page cannot fill a prompt.
const textLimit = 20_000

export const fetchPage = defineTool({
  name: "fetch_page",
  description:
    "Fetch a public web page and return the text a person would read on it. A page that needs JavaScript, or that refuses a plain download, is loaded in a browser engine.",
  input: z.object({ url: z.string() }),
  output: z.object({ url: z.string(), text: z.string() }),
  run: async ({ url }) => {
    const page = await readPage(url)
    return { url: page.url.href, text: pageText(page.html, textLimit) }
  },
})
