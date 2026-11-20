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

const repoName = /^(?!\.+$)[\w.-]{1,100}$/
const notGithub = "That is not the address of a GitHub account or repository."

export type GithubTarget = { username: string } | { repository: string } | { refused: string }

export function githubTarget(url: string): GithubTarget {
  const at = address(url)
  const host = at?.hostname.toLowerCase().replace(/\.$/, "")
  if (host === "gist.github.com")
    return { refused: "A gist is not an account or a repository. Read it as a website instead." }
  if (!at || (host !== "github.com" && host !== "www.github.com")) return { refused: notGithub }
  const [owner, name, ...rest] = at.pathname.split("/").filter(Boolean)
  if (owner === "orgs" && name && usernameShape.test(name))
    return {
      refused: `github.com/orgs/${name} is an organisation, which is not read whole. Give the address of one of its repositories, such as github.com/${name}/<name>.`,
    }
  if (!owner || !usernameShape.test(owner)) return { refused: notGithub }
  if (!name) return { username: owner }
  const repo = name.replace(/\.git$/i, "")
  if (!repoName.test(repo) || (rest.length > 0 && (rest[0] !== "tree" || rest.length < 2)))
    return { refused: notGithub }
  return { repository: `${owner}/${repo}` }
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
  return "refused" in githubTarget(url) ? "site" : "github"
}

export const linkCore = (url: string) =>
  url
    .trim()
    .toLowerCase()
    .replace(hasScheme, "")
    .replace(/^www\./, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")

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
