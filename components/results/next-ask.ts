import type { SignInState } from "@/lib/github/app"

/**
 * What the GitHub sign-in card asks the server next, and how long it waits first. While the code is waiting it
 * asks a little longer after than GitHub named, so a slow clock never makes it ask too soon. Signed in with
 * nothing picked yet, the user is on GitHub choosing, so it keeps asking whether they have.
 */
export function nextAsk(now: SignInState): { ask: "code" | "chosen"; after: number } | null {
  if (now.state === "waiting") return { ask: "code", after: (now.interval + 1) * 1000 }
  if (now.state === "connected" && !now.chosen) return { ask: "chosen", after: 4000 }
  return null
}
