import { z } from "zod"

import { jobPostingFromJsonLd } from "@/lib/jobs/json-ld"
import { postingFields } from "@/lib/jobs/posting"
import { readPage } from "@/lib/web/read"

import { defineTool } from "./define"

export const scrape = defineTool({
  name: "scrape",
  description:
    "Read the job posting a public page declares in its structured data: title, company, location, salary, date and description. Returns no posting when the page declares none.",
  input: z.object({ url: z.string() }),
  output: z.object({ url: z.string(), posting: postingFields.nullable(), closed: z.boolean() }),
  run: async ({ url }) => {
    // Structured data is often added by script, so a page that declares none as served is read in the browser.
    const page = await readPage(url, {
      enough: (html, at) => jobPostingFromJsonLd(html, at) !== null,
    })
    const found = jobPostingFromJsonLd(page.html, page.url)
    return { url: page.url.href, posting: found?.posting ?? null, closed: found?.closed ?? false }
  },
})
