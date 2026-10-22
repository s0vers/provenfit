/** Reads a newline-delimited JSON body, handing each complete line to `onEvent`. Aborting the signal cancels the reader and returns. */
export async function readNdjson(
  response: Response,
  onEvent: (event: unknown) => void,
  signal?: AbortSignal
) {
  if (!response.body) return
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  const cancel = () => void reader.cancel().catch(() => {})
  if (signal?.aborted) return cancel()
  signal?.addEventListener("abort", cancel, { once: true })
  let buffer = ""
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done || signal?.aborted) break
      buffer += value
      const lines = buffer.split("\n")
      buffer = lines.pop() ?? ""
      for (const line of lines) {
        if (!line.trim()) continue
        onEvent(JSON.parse(line))
        if (signal?.aborted) return
      }
    }
  } finally {
    signal?.removeEventListener("abort", cancel)
  }
}
