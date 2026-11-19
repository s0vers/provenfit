const headers = {
  "User-Agent": "Provenfit/2.0 (personal job search)",
  Accept: "application/json",
}
const timeoutMs = 20_000

export async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return (await response.json()) as T
}
