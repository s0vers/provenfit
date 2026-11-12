const allowedSchemes = new Set(["http:", "https:", "mailto:", "tel:"])

/** A user- or model-supplied URL as a safe href, or null when its scheme could run code or open anything but a page, mail, or call. */
export function linkHref(url: string): string | null {
  const trimmed = url.trim()
  if (!trimmed) return null
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`
  try {
    const parsed = new URL(withScheme)
    return allowedSchemes.has(parsed.protocol) ? withScheme : null
  } catch {
    return null
  }
}
