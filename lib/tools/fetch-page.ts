import { z } from "zod"

import { pageText } from "@/lib/web/html"
import { fetchHtml } from "@/lib/web/page"

import { defineTool } from "./define"

// Enough for a long posting, and small enough that one page cannot fill a prompt.
const textLimit = 20_000

export const fetchPage = defineTool({
  name: "fetch_page",
  description:
    "Fetch a public web page and return the text a person would read on it. Fails on pages that need JavaScript.",
  input: z.object({ url: z.string() }),
  output: z.object({ url: z.string(), text: z.string() }),
  run: async ({ url }) => {
    const page = await fetchHtml(url)
    return { url: page.url.href, text: pageText(page.html, textLimit) }
  },
})
