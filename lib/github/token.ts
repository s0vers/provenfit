import { PlainError } from "@/lib/ai/plain"
import { githubToken, hideKeys } from "@/lib/ai/connect"
import { setSetting } from "@/lib/settings"

/** GitHub could not be read, in words the user can act on. */
export class GitHubError extends PlainError {}

/** A GitHub token in what the user wrote, or nothing. Read by rule, so it is never sent to a model. */
export const githubTokenIn = (text: string) => text.match(githubToken)?.[0]

const timeoutMs = 15_000

/** The account a token belongs to, or null when GitHub does not accept it. */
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

/**
 * Takes a GitHub token out of words on their way into the conversation, however they got there: a new
 * message, an edited one, or words sent with a document. The token is checked with GitHub and saved when it
 * is accepted, and the words come back with it shortened either way, so no stored message holds it and no
 * model is sent it.
 */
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
  return { words: hideKeys(words), token: login ? "saved" : "refused" }
}
