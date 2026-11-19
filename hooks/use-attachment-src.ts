"use client"

import { useMemo, useSyncExternalStore } from "react"
import { useAuiState } from "@assistant-ui/react"
import { useShallow } from "zustand/react/shallow"

// The object URL is a browser resource whose lifetime has to straddle
// commit, so allocation and revocation belong to the subscription, and a
// revoked URL is never named again.
const objectUrlOf = (file: File | undefined) => {
  let url: string | undefined
  return {
    subscribe: (changed: () => void) => {
      if (!file) return () => {}
      const objectUrl = URL.createObjectURL(file)
      url = objectUrl
      changed()
      return () => {
        URL.revokeObjectURL(objectUrl)
        url = undefined
      }
    },
    url: () => url,
  }
}

const useFileSrc = (file: File | undefined) => {
  const source = useMemo(() => objectUrlOf(file), [file])
  return useSyncExternalStore(source.subscribe, source.url, () => undefined)
}

export const useAttachmentSrc = () => {
  const { file, src } = useAuiState(
    useShallow((s): { file?: File; src?: string } => {
      if (s.attachment.type !== "image") return {}
      if (s.attachment.file) return { file: s.attachment.file }
      const src = s.attachment.content?.filter((c) => c.type === "image")[0]?.image
      if (!src) return {}
      return { src }
    }),
  )

  return useFileSrc(file) ?? src
}
