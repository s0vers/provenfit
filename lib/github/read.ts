import { getSetting } from "@/lib/settings"

import { chooseRepositoriesUrl, githubAccess } from "./app"
import { GitHubError } from "./token"

export type Repo = {
  /** Owner and name, such as "jordanrivera/quill-ui". */
  fullName: string
  description: string
  language: string
  topics: string[]
  stars: number
  url: string
  readme: string
  /** Only the user and those they chose can see it. Read only when the user connected GitHub with a token. */
  private: boolean
}

const api = "https://api.github.com"
const headers = { "User-Agent": "Provenfit/2.0 (personal job search)" }
const timeoutMs = 20_000
// The repositories a person pushed to most recently say the most about what they do now. Each is read in a
// model call of its own and only when it has changed, so this bounds a first import, not every later one.
const reposRead = 30
// The top of a README says what the project is; the rest is usually setup instructions.
const readmeChars = 4000

const usernameShape = /^[a-z\d](?:[a-z\d-]{0,38})$/i

async function ask(path: string, accept: string, token: string | null) {
  const response = await fetch(`${api}${path}`, {
    headers: { ...headers, Accept: accept, ...(token && { Authorization: `Bearer ${token}` }) },
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (response.status === 401)
    throw new GitHubError(
      "GitHub no longer accepts the saved token. Send a new one, or disconnect GitHub in Settings.",
    )
  // Without a sign-in GitHub allows 60 requests an hour from one address.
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

/**
 * The repositories the user picked for Provenfit on GitHub, most recently pushed first. Access from a sign-in
 * reaches only those, wherever they live: the user's own account, an organisation, or someone else's
 * repository they work on. They chose each one, so each one is theirs to show.
 */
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

// Access from signing in to Provenfit's GitHub App, as opposed to a token the user made and pasted.
const fromSignIn = (token: string) => token.startsWith("ghu_")

/**
 * A person's own repositories, most recently pushed first, each with the top of its README. Forks and archived
 * repositories are left out: a fork is mostly someone else's work. Without a token these are the public ones.
 * When the user has connected GitHub with a token and asks for their own account, their private repositories
 * are read too.
 */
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

  return Promise.all(
    own.map(async (repo) => {
      const readme = await ask(
        `/repos/${repo.full_name}/readme`,
        "application/vnd.github.raw",
        token,
      )
      return {
        fullName: repo.full_name,
        description: repo.description ?? "",
        language: repo.language ?? "",
        topics: repo.topics ?? [],
        stars: repo.stargazers_count,
        url: repo.html_url,
        private: repo.private ?? false,
        // A repository with no README is still worth its description and language.
        readme: readme.ok ? (await readme.text()).slice(0, readmeChars) : "",
      }
    }),
  )
}
