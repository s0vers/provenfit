export function workingOn(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined
  const given = input as Record<string, unknown>
  const said = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null)
  const titles = Array.isArray(given.titles)
    ? given.titles.filter((one) => typeof one === "string")
    : []
  const found =
    said(given.url) ??
    said(given.link) ??
    (said(given.username) && `github.com/${said(given.username)}`) ??
    said(given.repository) ??
    (titles.length ? titles.join(", ") : null) ??
    said(given.question) ??
    said(given.name) ??
    said(given.search)
  return found?.slice(0, 160)
}
