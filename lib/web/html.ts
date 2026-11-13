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

/** Every web link on a page with the words it shows, resolved against the page's own address. */
export function links(html: string, page: URL): { url: URL; text: string }[] {
  const found: { url: URL; text: string }[] = []
  for (const anchor of elements(html, ["a"])) {
    const href = anchor.open.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)
    const address = decodeEntities(href?.[1] ?? href?.[2] ?? href?.[3] ?? "").trim()
    if (!address || !URL.canParse(address, page)) continue
    const url = new URL(address, page)
    if (url.protocol !== "http:" && url.protocol !== "https:") continue
    url.hash = ""
    found.push({ url, text: htmlToText(anchor.body) })
  }
  return found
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

// What is never part of what a page says: code, styling, and the frame every page of a site repeats.
const unread = ["script", "style", "noscript", "template", "svg", "nav", "footer", "aside"]

// A block whose class or id carries one of these words is site furniture, not the page's content: a cookie
// notice, a pop-up, a share bar, a side column. The list is the commonly used names for them.
const furniture =
  /^(?:cookie|cookies|consent|modal|popup|overlay|sidebar|breadcrumbs?|share|social|social-media|social-links|navbar|navigation|menu|widget|advert|ads?|lang-selector|language-selector|newsletter|grecaptcha-badge)$/i
const containers = "div|section|ul|ol|form|dialog|header|span|p"
// A block that holds the page's main content is kept whatever it is called.
const holdsMain = /<main\b|\bid\s*=\s*["']?main\b|\brole\s*=\s*["']?main\b/i

const isFurniture = (open: string) => {
  const named = open.match(/\b(?:class|id)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi) ?? []
  const labelled = /\baria-label\s*=\s*["']?cookie consent/i.test(open)
  return (
    labelled ||
    named.some((attribute) =>
      attribute
        .replace(/^[^=]*=\s*["']?|["']$/g, "")
        .split(/\s+/)
        .some((word) => furniture.test(word)),
    )
  )
}

/**
 * The page without its furniture blocks. Each block is cut from its opening tag to the closing tag that matches
 * it, counting the same tag nested inside, in one pass over the page.
 */
function withoutFurniture(html: string) {
  const opener = new RegExp(`<(${containers})\\b[^<>]*>`, "gi")
  let out = ""
  let from = 0
  for (let open = opener.exec(html); open; open = opener.exec(html)) {
    if (!isFurniture(open[0])) continue
    const same = new RegExp(`<(/?)${open[1]}\\b[^<>]*>`, "gi")
    same.lastIndex = opener.lastIndex
    let depth = 1
    let end = html.length
    for (let tag = same.exec(html); tag; tag = same.exec(html)) {
      depth += tag[1] ? -1 : 1
      if (depth === 0) {
        end = same.lastIndex
        break
      }
    }
    if (holdsMain.test(html.slice(open.index, end))) continue
    out += `${html.slice(from, open.index)} `
    from = end
    opener.lastIndex = end
  }
  return out + html.slice(from)
}

function readable(html: string) {
  const body = stripTags(
    html
      // A heading says what the lines under it are, such as "Requirements", so it is kept as a heading.
      .replace(/<h[1-6]\b[^<>]*>/gi, "\n## ")
      .replace(/<li\b[^<>]*>/gi, "\n- ")
      .replace(
        /<\/?(p|div|li|ul|ol|h[1-6]|br|tr|section|article|main|table|blockquote)\b[^<>]*>/gi,
        "\n",
      ),
  )
  return (
    decodeEntities(body)
      .replace(/[^\S\n]+/g, " ")
      .replace(/ ?\n ?/g, "\n")
      // Before the rules below, which match whole lines: the first line may still start with a space.
      .trim()
      // A heading or a list item left with nothing in it.
      .replace(/^(?:##|-)\s*$/gm, "")
      // The link screen readers use to jump over a menu that is no longer there.
      .replace(/^(?:- )?skip to (?:main )?content$/gim, "")
      .replace(/\n+/g, "\n")
      .trim()
  )
}

// With less text than this left, the furniture rules took the page with them.
const tooLittle = 200

/**
 * What a person would read on a fetched page, as plain lines with headings and list items marked, cut to a limit
 * so one page cannot fill a prompt. Menus, footers, cookie notices and the like are left out. If leaving them
 * out leaves almost nothing, the names they were recognised by were this page's own content, so the page is
 * read whole instead.
 */
export function pageText(html: string, limit: number) {
  const clean = withoutElements(withoutComments(html), unread)
  const main = readable(withoutFurniture(clean))
  if (main.length >= tooLittle) return main.slice(0, limit)
  const whole = readable(clean)
  return (whole.length > main.length ? whole : main).slice(0, limit)
}
