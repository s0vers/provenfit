import { z } from "zod"

export const linkKinds = ["linkedin", "github", "site"] as const
export type LinkKind = (typeof linkKinds)[number]

export const usernameShape = /^[a-z\d](?:[a-z\d-]{0,38})$/i

const hasScheme = /^[a-z][a-z\d+.-]*:\/\//i

const address = (url: string) => {
  const written = url.trim()
  try {
    return new URL(hasScheme.test(written) ? written : `https://${written}`)
  } catch {
    return null
  }
}

export function githubUser(url: string) {
  const at = address(url)
  if (!at || !["github.com", "www.github.com"].includes(at.hostname.toLowerCase())) return null
  const [, user, rest] = at.pathname.match(/^\/([^/]+)(\/?)$/) ?? []
  return user && rest !== undefined && usernameShape.test(user) ? user : null
}

export function linkKind(url: string): LinkKind {
  const at = address(url)
  if (!at) return "site"
  const host = at.hostname.toLowerCase().replace(/\.$/, "")
  if (
    (host === "linkedin.com" || host.endsWith(".linkedin.com")) &&
    /^(?:\/mwlite)?\/(?:(?:in|pub)\/[^/]|profile\/view)/i.test(at.pathname)
  )
    return "linkedin"
  return githubUser(url) ? "github" : "site"
}

export const linkCore = (url: string) =>
  url
    .trim()
    .toLowerCase()
    .replace(hasScheme, "")
    .replace(/^www\./, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")

export const kindFits = (url: string, kind: LinkKind) =>
  kind !== "github" || githubUser(url) !== null

export const linkAddress = z
  .string()
  .trim()
  .regex(/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i, "A link looks like github.com/you.")

export const shownLink = (url: string) =>
  url
    .trim()
    .replace(hasScheme, "")
    .replace(/^www\./i, "")
    .replace(/\/+$/, "")

export const linkEntry = z.object({
  url: z.string().min(1),
  kind: z.enum(linkKinds),
  onResume: z.boolean(),
})
export type Link = z.infer<typeof linkEntry>

export const newLink = (url: string): Link => ({ url, kind: linkKind(url), onResume: true })

export const linkList = z
  .array(z.preprocess((value) => (typeof value === "string" ? newLink(value) : value), linkEntry))
  .transform((links) => links.filter((link, index) => sameLinkAt(links, link.url) === index))

export const sameLinkAt = (links: Link[], url: string) =>
  links.findIndex((link) => linkCore(link.url) === linkCore(url))
