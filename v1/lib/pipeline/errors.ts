import { StaleApplication } from "@/lib/store"

export function errorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  if (
    /RESOURCE_EXHAUSTED|"code":\s*429|\b429 Too Many|Too Many Requests|rate.?limit/i.test(
      message
    )
  ) {
    return "The model provider is rate-limited right now. Try again shortly."
  }
  return message.length > 240 ? `${message.slice(0, 240)}...` : message
}

/** A save from a stale copy is a conflict; anything else failed upstream. */
export const errorResponse = (error: unknown) =>
  Response.json(
    { error: errorMessage(error) },
    { status: error instanceof StaleApplication ? 409 : 502 }
  )
