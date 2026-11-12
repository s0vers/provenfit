import "server-only"

import { createHash } from "node:crypto"

import { query } from "@/lib/db"

export type Upload = { bytes: Uint8Array; mimeType: string }

/**
 * Extraction is the one step a model does differently each time, so each file is read once and remembered by
 * its bytes. Uploading the same file again then changes nothing, instead of rewording every bullet.
 */
export async function readOnce<T>(
  kind: "resume" | "document",
  file: { bytes: Uint8Array },
  fileName: string,
  read: () => Promise<T>
): Promise<{ value: T; cached: boolean }> {
  const hash = createHash("sha256").update(file.bytes).digest("hex")
  const [cached] = await query<{ extracted: T }>(
    "select extracted from sources where hash = $1 and kind = $2",
    [hash, kind]
  )
  if (cached) return { value: cached.extracted, cached: true }
  const extracted = await read()
  await query(
    "insert into sources (hash, kind, file_name, extracted) values ($1, $2, $3, $4) on conflict (hash, kind) do nothing",
    [hash, kind, fileName, JSON.stringify(extracted)]
  )
  return { value: extracted, cached: false }
}
