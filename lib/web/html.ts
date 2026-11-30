const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
}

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

export const pageChars = 20_000

const stripTags = (html: string) => html.replace(/<[^<>]+>/g, " ")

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

const unread = ["script", "style", "noscript", "template", "svg", "nav", "footer", "aside"]

const furniture =
  /^(?:cookie|cookies|consent|modal|popup|overlay|sidebar|breadcrumbs?|share|social|social-media|social-links|navbar|navigation|menu|widget|advert|ads?|lang-selector|language-selector|newsletter|grecaptcha-badge)$/i
const containers = "div|section|ul|ol|form|dialog|header|span|p"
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
      .replace(/<h[1-6]\b[^<>]*>/gi, "\n## ")
      .replace(/<li\b[^<>]*>/gi, "\n- ")
      .replace(
        /<\/?(p|div|li|ul|ol|h[1-6]|br|tr|section|article|main|table|blockquote)\b[^<>]*>/gi,
        "\n",
      ),
  )
  return decodeEntities(body)
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .trim()
    .replace(/^(?:##|-)\s*$/gm, "")
    .replace(/^(?:- )?skip to (?:main )?content$/gim, "")
    .replace(/\n+/g, "\n")
    .trim()
}

const tooLittle = 200

export function pageText(html: string, limit: number) {
  const clean = withoutElements(withoutComments(html), unread)
  const main = readable(withoutFurniture(clean))
  if (main.length >= tooLittle) return main.slice(0, limit)
  const whole = readable(clean)
  return (whole.length > main.length ? whole : main).slice(0, limit)
}
