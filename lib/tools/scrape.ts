import { z } from "zod"

import { jobPostingFromJsonLd } from "@/lib/jobs/json-ld"
import { postingFields } from "@/lib/jobs/posting"
import { fetchHtml } from "@/lib/web/page"

import { defineTool } from "./define"

export const scrape = defineTool({
  name: "scrape",
  description:
    "Read the job posting a public page declares in its structured data: title, company, location, salary, date and description. Returns no posting when the page declares none.",
  input: z.object({ url: z.string() }),
  output: z.object({ url: z.string(), posting: postingFields.nullable(), closed: z.boolean() }),
  run: async ({ url }) => {
    const page = await fetchHtml(url)
    const found = jobPostingFromJsonLd(page.html, page.url)
    return { url: page.url.href, posting: found?.posting ?? null, closed: found?.closed ?? false }
  },
})
