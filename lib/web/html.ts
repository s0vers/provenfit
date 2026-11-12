const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
}

/** Decodes the named and numeric HTML entities job boards use. An entity it cannot decode is left as written. */
export function decodeEntities(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] !== "#") return entities[entity.toLowerCase()] ?? match
    const code =
      entity[1] === "x" || entity[1] === "X"
        ? parseInt(entity.slice(2), 16)
        : parseInt(entity.slice(1), 10)
    return code <= 0x10ffff ? String.fromCodePoint(code) : match
  })
}

// Every pattern here stops at the next "<" as well as at ">", so a page full of unclosed "<" is scanned once.
// A pattern such as /<[^>]+>/ restarts at each "<" and reads to the end, which took 12 s on 160,000 of them.
const stripTags = (html: string) => html.replace(/<[^<>]+>/g, " ")

/** Plain text from a posting's HTML: block ends become line breaks, list items get a dash, other tags go. */
export function htmlToText(html: string): string {
  return decodeEntities(
    stripTags(
      html.replace(/<\s*(br|\/p|\/li|\/h\d|\/div)\s*\/?>/gi, "\n").replace(/<li\b[^<>]*>/gi, "- "),
    ),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n+/g, "\n")
    .trim()
}

type Element = { start: number; end: number; open: string; body: string }

/**
 * The `<tag ...>...</tag>` elements of the given tags, left to right. Each search starts where the last element
 * ended, so the page is read once. An element with no closing tag runs to the end of the page.
 */
export function* elements(html: string, tags: string[]): Generator<Element> {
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
  for (const element of elements(html, tags)) {
    out += `${html.slice(from, element.start)} `
    from = element.end
  }
  return out + html.slice(from)
}

/** Drops HTML comments in one pass. An unclosed comment is left as text, since what follows may be the page. */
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

const unread = ["script", "style", "noscript", "template", "svg", "nav", "footer"]

/** The text a person would read on a fetched page, cut to a limit so one page cannot fill a prompt. */
export function pageText(html: string, limit: number) {
  const body = stripTags(
    withoutElements(withoutComments(html), unread).replace(
      /<\/?(p|div|li|ul|ol|h[1-6]|br|tr|section|article)\b[^<>]*>/gi,
      "\n",
    ),
  )
  return decodeEntities(body)
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n+/g, "\n")
    .trim()
    .slice(0, limit)
}
