import { clearSetting, getSetting, setSetting } from "@/lib/settings"

import { GitHubError, githubLogin } from "./token"

/**
 * Provenfit's GitHub App, by the two names GitHub gives it. Neither is a secret: signing in by device code
 * uses no client secret, so these ship with the code and every user signs in with their own account. The app
 * asks to read the contents and metadata of repositories the user picks, and for nothing else.
 */
export const githubApp = { clientId: "Iv23liXs8kqOcwDPSNln", slug: "provenfiit" }

/** Where the user chooses which repositories Provenfit may read, now or later. */
export const chooseRepositoriesUrl = () =>
  `https://github.com/apps/${githubApp.slug}/installations/new`

const timeoutMs = 15_000
const headers = { "User-Agent": "Provenfit/2.0 (personal job search)", Accept: "application/json" }

/** One request to GitHub's sign-in endpoints, which answer errors in the body with a status that says all is well. */
async function signIn(path: string, params: Record<string, string>) {
  const response = await fetch(`https://github.com/login/${path}`, {
    method: "POST",
    headers,
    body: new URLSearchParams({ client_id: githubApp.clientId, ...params }),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) throw new GitHubError(`GitHub answered ${response.status}.`)
  return (await response.json()) as Record<string, unknown>
}

/** What the user is shown to sign in: a code to type at an address on GitHub, good until it expires. */
export type SignInCode = { userCode: string; verificationUri: string; expiresAt: string }

/**
 * Starts a sign-in: GitHub gives a code for the user to enter on its own site. What GitHub needs to finish it
 * is kept in the settings, not in memory, so the sign-in survives a restart and is finished by whichever page
 * is open when the user comes back.
 */
export async function startGithubSignIn(now = Date.now()): Promise<SignInCode> {
  if (!githubApp.clientId)
    throw new GitHubError(
      "Signing in to GitHub is not set up in this copy of Provenfit. Paste a personal access token instead.",
    )
  const started = await signIn("device/code", {})
  if (typeof started.device_code !== "string" || typeof started.user_code !== "string")
    throw new GitHubError("GitHub did not start the sign-in. Try again.")
  const code = {
    userCode: started.user_code,
    verificationUri: String(started.verification_uri ?? "https://github.com/login/device"),
    expiresAt: new Date(now + Number(started.expires_in ?? 900) * 1000).toISOString(),
  }
  await setSetting("githubSignIn", {
    ...code,
    deviceCode: started.device_code,
    interval: Number(started.interval ?? 5),
    askedAt: new Date(0).toISOString(),
  })
  return code
}

export type SignInState =
  /** The user has not finished on GitHub yet. Ask again no sooner than `interval` seconds from now. */
  | { state: "waiting"; interval: number }
  /** This call finished the sign-in. `chosen` is whether Provenfit may read any repository yet. */
  | { state: "connected"; login: string; chosen: boolean }
  /** The sign-in ended without connecting, and why. */
  | { state: "failed"; reason: string }
  /** That code is not the sign-in in progress: it was finished, replaced or given up. */
  | { state: "over"; login: string | null }

const saveAccess = async (granted: Record<string, unknown>, now: number) => {
  await setSetting("githubToken", String(granted.access_token))
  // An app that opted out of expiring access sends neither of these, and the access is then kept as it is.
  if (typeof granted.refresh_token === "string" && granted.expires_in) {
    await setSetting("githubRefreshToken", granted.refresh_token)
    await setSetting(
      "githubTokenExpiresAt",
      new Date(now + Number(granted.expires_in) * 1000).toISOString(),
    )
  } else {
    await clearSetting("githubRefreshToken")
    await clearSetting("githubTokenExpiresAt")
  }
}

/**
 * Asks GitHub once whether the user has entered the code. The page showing the code calls this on a timer;
 * GitHub says how often it may be asked, and a call that comes sooner is answered here without asking it.
 */
export async function checkGithubSignIn(userCode: string, now = Date.now()): Promise<SignInState> {
  const pending = await getSetting("githubSignIn")
  if (!pending || pending.userCode !== userCode)
    return { state: "over", login: await getSetting("githubLogin") }
  if (now >= new Date(pending.expiresAt).getTime()) {
    await clearSetting("githubSignIn")
    return { state: "failed", reason: "That code ran out. Start again for a new one." }
  }
  if (now - new Date(pending.askedAt).getTime() < pending.interval * 1000)
    return { state: "waiting", interval: pending.interval }

  const answer = await signIn("oauth/access_token", {
    device_code: pending.deviceCode,
    grant_type: "urn:ietf:params:oauth:grant-type:device_code",
  })
  if (typeof answer.access_token === "string") {
    const login = await githubLogin(answer.access_token)
    await clearSetting("githubSignIn")
    if (!login)
      return { state: "failed", reason: "GitHub signed you in but would not say who you are." }
    await saveAccess(answer, now)
    await setSetting("githubLogin", login)
    return { state: "connected", login, chosen: await hasChosenRepositories(answer.access_token) }
  }
  if (answer.error === "authorization_pending" || answer.error === "slow_down") {
    // Asked too often, GitHub names a longer wait, which is kept for every later call.
    const interval =
      answer.error === "slow_down"
        ? Number(answer.interval ?? pending.interval + 5)
        : pending.interval
    await setSetting("githubSignIn", { ...pending, interval, askedAt: new Date(now).toISOString() })
    return { state: "waiting", interval }
  }
  await clearSetting("githubSignIn")
  const reasons: Record<string, string> = {
    access_denied: "The sign-in was cancelled on GitHub.",
    expired_token: "That code ran out. Start again for a new one.",
    device_flow_disabled: "Signing in by code is switched off for Provenfit's GitHub App.",
  }
  return {
    state: "failed",
    reason: reasons[String(answer.error)] ?? "GitHub did not finish the sign-in. Start again.",
  }
}

// Access is renewed this long before it runs out, so a read that starts now does not lose it half way.
const renewEarlyMs = 5 * 60_000

/**
 * The access to read GitHub with, or null when the user has not connected it. Access from a sign-in lasts
 * eight hours and is renewed here with the token GitHub gave for that, which works once: the new pair replaces
 * the old. A token the user pasted does not run out and is returned as it is.
 */
export async function githubAccess(now = Date.now()): Promise<string | null> {
  const [token, refresh, expiresAt] = await Promise.all([
    getSetting("githubToken"),
    getSetting("githubRefreshToken"),
    getSetting("githubTokenExpiresAt"),
  ])
  if (!token || !refresh || !expiresAt) return token
  if (new Date(expiresAt).getTime() - now > renewEarlyMs) return token
  const renewed = await signIn("oauth/access_token", {
    grant_type: "refresh_token",
    refresh_token: refresh,
  })
  if (typeof renewed.access_token !== "string") {
    // Six months unused, or revoked on GitHub: there is nothing left to renew with.
    await forgetGithub()
    throw new GitHubError("GitHub's sign-in has run out. Connect GitHub again.")
  }
  await saveAccess(renewed, now)
  return renewed.access_token
}

/** Forgets everything about the GitHub connection. Facts already read from repositories are kept. */
export async function forgetGithub() {
  for (const key of [
    "githubToken",
    "githubLogin",
    "githubRefreshToken",
    "githubTokenExpiresAt",
    "githubSignIn",
  ] as const)
    await clearSetting(key)
}

/** Whether access from a sign-in can read any repository yet: the user picks them on GitHub, and may pick none. */
export async function hasChosenRepositories(token: string) {
  const response = await fetch("https://api.github.com/user/installations?per_page=1", {
    headers: {
      ...headers,
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
    },
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) return false
  return Number(((await response.json()) as { total_count?: number }).total_count ?? 0) > 0
}
