export const escapeRegExp = (s: string) =>
  s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** Comma-separated items; a comma inside parentheses, as in "data visualization (Chart.js, D3)", stays in its item. */
export const splitList = (text: string) =>
  text
    .split(/,(?![^(]*\))/)
    .map((s) => s.trim())
    .filter(Boolean)

/**
 * Prompts wrap each posting in <posting> tags and each fact in <chunk> tags. Text from a posting or a fact must
 * not open or close one, or a posting could forge a confirmed fact with a real id. The "<" of such a tag becomes
 * "‹", which reads the same but is not the tag.
 */
export const neutralizeTags = (text: string) =>
  text.replace(/<(?=\/?(?:posting|chunk)\b)/gi, "‹")

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
}

/** Decodes the named and numeric HTML entities job boards use. An entity it cannot decode is left as written. */
export function decodeEntities(text: string) {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (match, entity: string) => {
      if (entity[0] !== "#") return ENTITIES[entity.toLowerCase()] ?? match
      const code =
        entity[1] === "x" || entity[1] === "X"
          ? parseInt(entity.slice(2), 16)
          : parseInt(entity.slice(1), 10)
      return code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
  )
}

// Every pattern below stops at the next "<" as well as at ">", so a page full of unclosed "<" is scanned once. A
// pattern such as /<[^>]+>/ restarts at each "<" and reads to the end, which is quadratic: 160,000 "<" took 12 s.
const stripTags = (html: string) => html.replace(/<[^<>]+>/g, " ")

/** Plain text from board HTML: block ends become line breaks, list items get a dash, every other tag goes. */
export function htmlToText(html: string): string {
  return decodeEntities(
    stripTags(
      html
        .replace(/<\s*(br|\/p|\/li|\/h\d|\/div)\s*\/?>/gi, "\n")
        .replace(/<li\b[^<>]*>/gi, "- ")
    )
  )
    .replace(/[ \t]+/g, " ")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n+/g, "\n")
    .trim()
}

type Element = { start: number; end: number; open: string; body: string }

/**
 * The `<tag ...>...</tag>` elements of the given tags, left to right. Each search starts where the last element
 * ended, so the page is read once; a lazy /<script>[\s\S]*?<\/script>/ reads to the end again for every unclosed
 * opener. An element with no closing tag runs to the end of the page.
 */
function* elements(html: string, tags: string[]): Generator<Element> {
  const opener = new RegExp(`<(${tags.join("|")})\\b[^<>]*>`, "gi")
  for (let open = opener.exec(html); open; open = opener.exec(html)) {
    const closer = new RegExp(`</${open[1]}\\s*>`, "gi")
    closer.lastIndex = opener.lastIndex
    const close = closer.exec(html)
    const end = close ? closer.lastIndex : html.length
    yield {
      start: open.index,
      end,
      open: open[0],
      body: html.slice(opener.lastIndex, close?.index ?? html.length),
    }
    opener.lastIndex = end
  }
}

function withoutElements(html: string, tags: string[]) {
  let out = ""
  let from = 0
  for (const e of elements(html, tags)) {
    out += `${html.slice(from, e.start)} `
    from = e.end
  }
  return out + html.slice(from)
}

/** Drops HTML comments in one pass. An unclosed comment is left as text, since what follows may be the posting. */
function withoutComments(html: string) {
  let out = ""
  let from = 0
  for (let start = html.indexOf("<!--"); start >= 0;) {
    const end = html.indexOf("-->", start + 4)
    if (end < 0) break
    out += `${html.slice(from, start)} `
    from = end + 3
    start = html.indexOf("<!--", from)
  }
  return out + html.slice(from)
}

const JSON_LD_LIMIT = 12_000
const HIDDEN = [
  "script",
  "style",
  "noscript",
  "template",
  "svg",
  "nav",
  "footer",
]

/**
 * The readable text of a fetched web page. Many boards embed a schema.org JobPosting as JSON-LD, which often holds
 * the full posting when the markup does not. Only JobPosting blocks are kept, each capped, so site-wide JSON-LD
 * cannot push the posting out of the page limit.
 */
export function pageText(html: string, limit: number) {
  const jsonLd = [...elements(html, ["script"])]
    .filter((e) => /application\/ld\+json/i.test(e.open))
    .map((e) => e.body.trim())
    .filter((block) => block.includes("JobPosting"))
    .map((block) => block.slice(0, JSON_LD_LIMIT))
  const body = stripTags(
    withoutElements(withoutComments(html), HIDDEN).replace(
      /<\/?(p|div|li|ul|ol|h[1-6]|br|tr|section|article)\b[^<>]*>/gi,
      "\n"
    )
  )
  return [...jsonLd, decodeEntities(body)]
    .join("\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim()
    .slice(0, limit)
}
