import type { Contact } from "@/lib/settings"

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

// A phone number is written many ways, so match its digits with any spacing or punctuation between them.
const phonePattern = (phone: string) => {
  const digits = phone.replace(/\D/g, "")
  if (digits.length < 7) return undefined
  return new RegExp(`\\+?${digits.split("").join("[\\s().-]*")}`, "g")
}

/**
 * Swaps the user's contact details for placeholders before text goes to a model, and back afterwards.
 * Only the details given here are hidden. A name is matched in full, so a first name on its own stays.
 * `alsoHide` is links to hide beside the user's own, numbered after them.
 */
export function placeholders(contact: Contact, alsoHide: string[] = []) {
  const swaps: { pattern: RegExp; value: string; token: string }[] = []
  const add = (value: string | undefined, token: string, pattern?: RegExp) => {
    const trimmed = value?.trim()
    if (!trimmed) return
    swaps.push({ pattern: pattern ?? new RegExp(escape(trimmed), "gi"), value: trimmed, token })
  }
  // The email goes first: a link on the same domain, such as you.dev beside me@you.dev, would otherwise be
  // swapped inside it, and the email would never be found whole.
  add(contact.email, "[EMAIL]")
  const links = [...(contact.links ?? []).map((link) => link.url), ...alsoHide]
  links.forEach((link, index) => add(link, `[LINK_${index + 1}]`))
  add(contact.phone, "[PHONE]", contact.phone ? phonePattern(contact.phone) : undefined)
  add(contact.address, "[ADDRESS]")
  add(contact.name, "[NAME]")

  return {
    hide: (text: string) =>
      swaps.reduce((out, swap) => out.replace(swap.pattern, swap.token), text),
    restore: (text: string) =>
      swaps.reduce((out, swap) => out.replaceAll(swap.token, swap.value), text),
  }
}

/** Applies a text change to every string inside a value, keeping its shape. */
export function mapStrings<T>(value: T, change: (text: string) => string): T {
  if (typeof value === "string") return change(value) as T
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, change)) as T
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, mapStrings(item, change)]),
    ) as T
  return value
}
