import { guideMarkdown } from "../guide"
import { siteUrl } from "../site"

export const dynamic = "force-static"

export function GET() {
  return new Response(guideMarkdown(siteUrl), {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  })
}
