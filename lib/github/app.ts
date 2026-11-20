import { pool } from "@/lib/db/client"
import { clearSetting, getSetting, setSetting } from "@/lib/settings"

import { GitHubError, githubLogin } from "./token"

export const githubApp = { clientId: "Iv23liXs8kqOcwDPSNln", slug: "provenfiit" }

export const chooseRepositoriesUrl = () =>
  `https://github.com/apps/${githubApp.slug}/installations/new`

const timeoutMs = 15_000
const headers = { "User-Agent": "Provenfit/2.0 (personal job search)", Accept: "application/json" }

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

export type SignInCode = { userCode: string; verificationUri: string; expiresAt: string }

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
  | { state: "waiting"; interval: number }
  | { state: "connected"; login: string; chosen: boolean }
  | { state: "failed"; reason: string }
  | { state: "over"; login: string | null }

const saveAccess = async (granted: Record<string, unknown>, now: number) => {
  await setSetting("githubToken", String(granted.access_token))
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

const renewEarlyMs = 5 * 60_000
const renewLock = 75860118

async function storedAccess() {
  const [token, refresh, expiresAt] = await Promise.all([
    getSetting("githubToken"),
    getSetting("githubRefreshToken"),
    getSetting("githubTokenExpiresAt"),
  ])
  return { token, refresh, expiresAt }
}

const needsRenewal = (
  stored: Awaited<ReturnType<typeof storedAccess>>,
  now: number,
): stored is { token: string; refresh: string; expiresAt: string } =>
  Boolean(
    stored.token &&
    stored.refresh &&
    stored.expiresAt &&
    new Date(stored.expiresAt).getTime() - now <= renewEarlyMs,
  )

export async function githubAccess(now = Date.now()): Promise<string | null> {
  const seen = await storedAccess()
  if (!needsRenewal(seen, now)) return seen.token

  const client = await pool.connect()
  try {
    await client.query("select pg_advisory_lock($1)", [renewLock])
    try {
      const stored = await storedAccess()
      if (!needsRenewal(stored, now)) return stored.token
      const renewed = await signIn("oauth/access_token", {
        grant_type: "refresh_token",
        refresh_token: stored.refresh,
      })
      if (typeof renewed.access_token !== "string") {
        await forgetGithub()
        throw new GitHubError("GitHub's sign-in has run out. Connect GitHub again.")
      }
      await saveAccess(renewed, now)
      return renewed.access_token
    } finally {
      await client.query("select pg_advisory_unlock($1)", [renewLock])
    }
  } finally {
    client.release()
  }
}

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
