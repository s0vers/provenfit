import type { SignInState } from "@/lib/github/app"

export function nextAsk(now: SignInState): { ask: "code" | "chosen"; after: number } | null {
  if (now.state === "waiting") return { ask: "code", after: (now.interval + 1) * 1000 }
  if (now.state === "connected" && !now.chosen) return { ask: "chosen", after: 4000 }
  return null
}
