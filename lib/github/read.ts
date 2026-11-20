import { getSetting } from "@/lib/settings"
import { githubTarget, usernameShape } from "@/lib/settings/links"

import { chooseRepositoriesUrl, githubAccess } from "./app"
import { GitHubError } from "./token"

export type Repo = {
  fullName: string
  description: string
  language: string
  topics: string[]
  stars: number
  url: string
  readme: string
  private: boolean
}

const api = "https://api.github.com"
const headers = { "User-Agent": "Provenfit/2.0 (personal job search)" }
const timeoutMs = 20_000
const reposRead = 30
const readmeChars = 4000

async function ask(path: string, accept: string, token: string | null) {
  const response = await fetch(`${api}${path}`, {
    headers: { ...headers, Accept: accept, ...(token && { Authorization: `Bearer ${token}` }) },
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (response.status === 401)
    throw new GitHubError(
      "GitHub no longer accepts the saved token. Send a new one, or disconnect GitHub in Settings.",
    )
  if (response.status === 403 || response.status === 429)
    throw new GitHubError(
      "GitHub's hourly limit for this computer is used up. Try again in an hour.",
    )
  return response
}

type ListedRepo = {
  full_name: string
  description: string | null
  language: string | null
  topics?: string[]
  stargazers_count: number
  html_url: string
  fork: boolean
  archived: boolean
  private?: boolean
  pushed_at?: string | null
}

async function chosenRepos(token: string): Promise<ListedRepo[]> {
  const installed = await ask(
    "/user/installations?per_page=100",
    "application/vnd.github+json",
    token,
  )
  if (!installed.ok) throw new GitHubError(`GitHub answered ${installed.status}.`)
  const { installations } = (await installed.json()) as { installations: { id: number }[] }
  if (!installations.length)
    throw new GitHubError(
      `Provenfit may not read any repository yet. Choose which ones at ${chooseRepositoriesUrl()} and ask again.`,
    )
  const lists = await Promise.all(
    installations.map(async ({ id }) => {
      const listed = await ask(
        `/user/installations/${id}/repositories?per_page=100`,
        "application/vnd.github+json",
        token,
      )
      if (!listed.ok) throw new GitHubError(`GitHub answered ${listed.status}.`)
      return ((await listed.json()) as { repositories: ListedRepo[] }).repositories
    }),
  )
  return lists.flat().sort((a, b) => (b.pushed_at ?? "").localeCompare(a.pushed_at ?? ""))
}

const fromSignIn = (token: string) => token.startsWith("ghu_")

export async function readRepos(username: string): Promise<Repo[]> {
  const name = username.trim().replace(/^@/, "")
  if (!usernameShape.test(name)) throw new GitHubError("That is not a GitHub username.")

  const [token, login] = await Promise.all([githubAccess(), getSetting("githubLogin")])
  const ownAccount = token !== null && login?.toLowerCase() === name.toLowerCase()
  const everything = async () => {
    if (ownAccount && fromSignIn(token)) return chosenRepos(token)
    const listed = await ask(
      ownAccount
        ? "/user/repos?affiliation=owner&visibility=all&sort=pushed&per_page=100"
        : `/users/${name}/repos?type=owner&sort=pushed&per_page=100`,
      "application/vnd.github+json",
      token,
    )
    if (listed.status === 404) throw new GitHubError(`There is no GitHub user called "${name}".`)
    if (!listed.ok) throw new GitHubError(`GitHub answered ${listed.status}.`)
    return (await listed.json()) as ListedRepo[]
  }
  const own = (await everything())
    .filter((repo) => !repo.fork && !repo.archived)
    .slice(0, reposRead)

  return Promise.all(own.map((repo) => withReadme(repo, token)))
}

async function withReadme(repo: ListedRepo, token: string | null): Promise<Repo> {
  const readme = await ask(`/repos/${repo.full_name}/readme`, "application/vnd.github.raw", token)
  return {
    fullName: repo.full_name,
    description: repo.description ?? "",
    language: repo.language ?? "",
    topics: repo.topics ?? [],
    stars: repo.stargazers_count,
    url: repo.html_url,
    private: repo.private ?? false,
    readme: readme.ok ? (await readme.text()).slice(0, readmeChars) : "",
  }
}

export async function readRepo(owner: string, name: string): Promise<Repo> {
  const target = githubTarget(`github.com/${owner}/${name}`)
  if (!("repository" in target) || target.repository !== `${owner}/${name}`)
    throw new GitHubError("That is not a GitHub repository.")
  const token = await githubAccess()
  const found = await ask(`/repos/${target.repository}`, "application/vnd.github+json", token)
  if (found.status === 404)
    throw new GitHubError(
      `GitHub has no repository github.com/${target.repository} that Provenfit may read. ${
        !token
          ? "If it is private, connect GitHub first."
          : fromSignIn(token)
            ? `If it is private, choose it at ${chooseRepositoriesUrl()} and ask again.`
            : "If it is private, the saved token cannot read it."
      }`,
    )
  if (!found.ok) throw new GitHubError(`GitHub answered ${found.status}.`)
  return withReadme((await found.json()) as ListedRepo, token)
}
