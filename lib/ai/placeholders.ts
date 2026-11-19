import type { Contact } from "@/lib/settings"
import { linkCore } from "@/lib/settings/links"

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const phonePattern = (phone: string) => {
  const digits = phone.replace(/\D/g, "")
  if (digits.length < 7) return undefined
  return new RegExp(`\\+?${digits.split("").join("[\\s().-]*")}`, "g")
}

const linkPattern = (link: string) => {
  const core = linkCore(link)
  if (!core) return undefined
  const query = /[?#]/.test(link) ? `(?:/?[?#]\\S*?(?=[.,;:!?)'"]*(?:\\s|$)))?` : ""
  return new RegExp(
    `(?<![\\w@.-])(?:[a-z][a-z\\d+.-]*://)?(?:www\\.)?${escape(core)}(?![\\w-]|\\.[a-z\\d])${query}(?:/(?!\\S))?`,
    "gi",
  )
}

export function placeholders(contact: Contact, alsoHide: string[] = []) {
  const swaps: { pattern: RegExp; value: string; token: string }[] = []
  const add = (value: string | undefined, token: string, pattern?: RegExp) => {
    const trimmed = value?.trim()
    if (!trimmed) return
    swaps.push({ pattern: pattern ?? new RegExp(escape(trimmed), "gi"), value: trimmed, token })
  }
  add(contact.email, "[EMAIL]")
  const links = [...(contact.links ?? []).map((link) => link.url), ...alsoHide]
  links.forEach((link, index) => add(link, `[LINK_${index + 1}]`, linkPattern(link)))
  add(contact.phone, "[PHONE]", contact.phone ? phonePattern(contact.phone) : undefined)
  add(contact.address, "[ADDRESS]")
  add(contact.name, "[NAME]")

  return {
    hide: (text: string) =>
      swaps.reduce((out, swap) => out.replace(swap.pattern, swap.token), text),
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

export function mapStrings<T>(value: T, change: (text: string) => string): T {
  if (typeof value === "string") return change(value) as T
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, change)) as T
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, mapStrings(item, change)]),
    ) as T
  return value
}
