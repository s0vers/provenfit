import { useState, useSyncExternalStore } from "react"

const noSubscription = () => () => {}

function readDraft(key: string) {
  try {
    return localStorage.getItem(key) ?? ""
  } catch {
    return ""
  }
}

function writeDraft(key: string, text: string) {
  try {
    if (text) localStorage.setItem(key, text)
    else localStorage.removeItem(key)
  } catch {}
}

/**
 * Text you type that a reload must not cost you, kept in localStorage under key. The server renders it empty and
 * the browser then reads it, so the box and its button agree after hydration. The third value writes the stored
 * copy alone, leaving the box as it is.
 */
export function useStoredDraft(key: string) {
  const saved = useSyncExternalStore(
    noSubscription,
    () => readDraft(key),
    () => ""
  )
  const [typed, setTyped] = useState<string | null>(null)
  const text = typed ?? saved

  function setText(next: string) {
    setTyped(next)
    writeDraft(key, next)
  }

  return [text, setText, (stored: string) => writeDraft(key, stored)] as const
}
