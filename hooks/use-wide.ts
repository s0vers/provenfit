"use client"

import { useSyncExternalStore } from "react"

const query = "(width >= 48rem)"

function subscribe(changed: () => void) {
  const media = window.matchMedia(query)
  media.addEventListener("change", changed)
  return () => media.removeEventListener("change", changed)
}

export function useWide() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  )
}
