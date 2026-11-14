import { z } from "zod"

// The user's links and every rule about their addresses. Nothing here touches the database, so the Profile
// page's form uses the same rules in the browser.

/** The kinds of link. Each is read its own way. */
export const linkKinds = ["linkedin", "github", "site"] as const
export type LinkKind = (typeof linkKinds)[number]

/** GitHub's rule for a username: letters, digits and dashes, starting with a letter or digit, at most 39. */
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

/** The account a `github.com/<user>` address names, or null for any other address. */
export function githubUser(url: string) {
  const at = address(url)
  if (!at || !["github.com", "www.github.com"].includes(at.hostname.toLowerCase())) return null
  const [, user, rest] = at.pathname.match(/^\/([^/]+)(\/?)$/) ?? []
  return user && rest !== undefined && usernameShape.test(user) ? user : null
}

/** The kind an address most likely is. The user can change it. */
export function linkKind(url: string): LinkKind {
  const at = address(url)
  if (!at) return "site"
  // A name may end in a dot and still reach the same site.
  const host = at.hostname.toLowerCase().replace(/\.$/, "")
  // /pub/ and /profile/view are how LinkedIn wrote profile addresses before /in/, and still forward them; the
  // mobile site puts /mwlite before the profile.
  if (
    (host === "linkedin.com" || host.endsWith(".linkedin.com")) &&
    /^(?:\/mwlite)?\/(?:(?:in|pub)\/[^/]|profile\/view)/i.test(at.pathname)
  )
    return "linkedin"
  return githubUser(url) ? "github" : "site"
}

/**
 * The part of an address that says which link it is: lower case, without its scheme, `www.`, query, fragment or
 * trailing slash. Two addresses are the same link when their cores are equal, which also makes a profile with a
 * tracking query the same link as the profile.
 */
export const linkCore = (url: string) =>
  url
    .trim()
    .toLowerCase()
    .replace(hasScheme, "")
    .replace(/^www\./, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")

/** Whether a link can be read as this kind. Only a `github.com/<user>` address names an account to read. */
export const kindFits = (url: string, kind: LinkKind) =>
  kind !== "github" || githubUser(url) !== null

/** What a new link must look like: a name with a dot in it, then any path, and no port. */
export const linkAddress = z
  .string()
  .trim()
  .regex(/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i, "A link looks like github.com/you.")

/** An address as a resume writes it: no scheme, no `www.`, no trailing slash. */
export const shownLink = (url: string) =>
  url
    .trim()
    .replace(hasScheme, "")
    .replace(/^www\./i, "")
    .replace(/\/+$/, "")

export const linkEntry = z.object({
  url: z.string().min(1),
  kind: z.enum(linkKinds),
  /** Whether the address is written in the header of the resume, the CV and the cover letter. */
  onResume: z.boolean(),
})
export type Link = z.infer<typeof linkEntry>

/** A row for an address the user just gave: its kind guessed, and on the resume. */
export const newLink = (url: string): Link => ({ url, kind: linkKind(url), onResume: true })

/**
 * The stored list. A list saved before links had kinds holds plain addresses, and each reads as a new row, so
 * every link stays on the resume. Such a list could hold one link twice in two spellings; the first is kept.
 */
export const linkList = z
  .array(z.preprocess((value) => (typeof value === "string" ? newLink(value) : value), linkEntry))
  .transform((links) => links.filter((link, index) => sameLinkAt(links, link.url) === index))

/** Where in the list the row with this address is, or -1. */
export const sameLinkAt = (links: Link[], url: string) =>
  links.findIndex((link) => linkCore(link.url) === linkCore(url))
