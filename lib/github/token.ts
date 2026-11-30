import { PlainError } from "@/lib/ai/plain"
import { githubToken, hideKnownKeys } from "@/lib/ai/connect"
import { setSetting } from "@/lib/settings"

export class GitHubError extends PlainError {}

export const githubTokenIn = (text: string) => text.match(githubToken)?.[0]

const timeoutMs = 15_000

export async function githubLogin(token: string): Promise<string | null> {
  try {
    const response = await fetch("https://api.github.com/user", {
      headers: {
        "User-Agent": "Provenfit/2.0 (personal job search)",
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response.ok) return null
    const { login } = (await response.json()) as { login?: unknown }
    return typeof login === "string" ? login : null
  } catch {
    return null
  }
}

export async function keepGithubToken(
  words: string,
): Promise<{ words: string; token: "none" | "saved" | "refused" }> {
  const token = githubTokenIn(words)
  if (!token) return { words, token: "none" }
  const login = await githubLogin(token)
  if (login) {
    await setSetting("githubToken", token)
    await setSetting("githubLogin", login)
  }
  return { words: hideKnownKeys(words, []), token: login ? "saved" : "refused" }
}
