// How GitHub's tokens look: a classic or fine-grained personal access token, or one issued to an app.
const shape = /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/

/** A GitHub token in what the user wrote, or nothing. Read by rule, so it is never sent to a model. */
export const githubTokenIn = (text: string) => text.match(shape)?.[0]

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
