import type { Contact } from "@/lib/settings"
import { linkCore } from "@/lib/settings/links"

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

// A phone number is written many ways, so match its digits with any spacing or punctuation between them.
const phonePattern = (phone: string) => {
  const digits = phone.replace(/\D/g, "")
  if (digits.length < 7) return undefined
  return new RegExp(`\\+?${digits.split("").join("[\\s().-]*")}`, "g")
}

/**
 * A link however it is written: with or without a scheme and `www.`, in any letter case. It is not matched as
 * part of a longer word or address, so `you.dev` stays in `jobs@you.dev`, `sub.you.dev` and `you.devices`. A
 * trailing slash is taken only when nothing of the address follows it, so `you.dev/blog` keeps its own.
 */
const linkPattern = (link: string) => {
  const core = linkCore(link)
  if (!core) return undefined
  // A link saved with its query or fragment is put back with it, so the one written after it goes too, or the
  // text would hold it twice. A full stop or bracket after it is the sentence's, not the link's.
  const query = /[?#]/.test(link) ? `(?:/?[?#]\\S*?(?=[.,;:!?)'"]*(?:\\s|$)))?` : ""
  return new RegExp(
    `(?<![\\w@.-])(?:[a-z][a-z\\d+.-]*://)?(?:www\\.)?${escape(core)}(?![\\w-]|\\.[a-z\\d])${query}(?:/(?!\\S))?`,
    "gi",
  )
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
  links.forEach((link, index) => add(link, `[LINK_${index + 1}]`, linkPattern(link)))
  add(contact.phone, "[PHONE]", contact.phone ? phonePattern(contact.phone) : undefined)
  add(contact.address, "[ADDRESS]")
  add(contact.name, "[NAME]")

  return {
    hide: (text: string) =>
      swaps.reduce((out, swap) => out.replace(swap.pattern, swap.token), text),
    // A stored `you.dev/` put back before `/blog` would leave two slashes.
    restore: (text: string) =>
      swaps.reduce(
        (out, swap) =>
          out.replace(new RegExp(`${escape(swap.token)}(/?)`, "g"), (_, slash: string) =>
            swap.value.endsWith("/") ? swap.value : swap.value + slash,
          ),
        text,
      ),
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
