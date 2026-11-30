import { z } from "zod"

import { linkAddress } from "@/lib/settings/links"
import { regionChoices } from "@/lib/settings/work-place"

export type FormState = {
  errors?: Record<string, string[]>
  error?: string
  saved?: boolean
  said?: string
}

export type FormRules<S extends z.ZodType = z.ZodType> = {
  schema: S
  read: (data: FormData) => unknown
}

const text = (data: FormData, name: string) => String(data.get(name) ?? "").trim()

export const listed = (value: string) =>
  value
    .split(/[,\n]/)
    .map((one) => one.trim())
    .filter(Boolean)

const isTimeZone = (value: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value })
    return true
  } catch {
    return false
  }
}

const webAddress = z.url({ protocol: /^https?$/, error: "Enter a web address starting with http." })

export const providers = ["anthropic", "openai", "google", "openai-compatible"] as const

export const providerForm = (keySaved: boolean) => ({
  schema: z
    .object({
      provider: z.enum(providers, { error: "Choose a provider." }),
      apiKey: z.string().max(400, "That is too long to be an API key."),
      baseUrl: z.union([z.literal(""), webAddress]),
      model: z.string().max(120, "That is too long to be a model name."),
    })
    .superRefine((form, context) => {
      const local = form.provider === "openai-compatible"
      const missing = (path: string, message: string) =>
        context.addIssue({ code: "custom", path: [path], message })
      if (!local && !form.apiKey && !keySaved) missing("apiKey", "Enter your API key.")
      if (local && !form.baseUrl) missing("baseUrl", "Enter the address of your model server.")
      if (local && !form.model) missing("model", "Enter the name of the model to use.")
    }),
  read: (data: FormData) => ({
    provider: text(data, "provider"),
    apiKey: text(data, "apiKey"),
    baseUrl: text(data, "baseUrl"),
    model: text(data, "model"),
  }),
})

export const budgetForm = {
  schema: z.object({
    dailyBudgetUsd: z.coerce
      .number({ error: "Enter an amount in dollars." })
      .min(0.1, "The budget must be at least $0.10.")
      .max(1000, "The budget cannot be more than $1,000 a day."),
    timeZone: z.string().refine(isTimeZone, "Choose a time zone from the list."),
  }),
  read: (data: FormData) => ({
    dailyBudgetUsd: text(data, "dailyBudgetUsd"),
    timeZone: text(data, "timeZone"),
  }),
}

export const jobsForm = {
  schema: z.object({
    jobAgeLimitDays: z.coerce
      .number({ error: "Enter a number of days." })
      .int("Enter a whole number of days.")
      .min(1, "Keep jobs at least one day.")
      .max(365, "Keep jobs at most 365 days."),
  }),
  read: (data: FormData) => ({ jobAgeLimitDays: text(data, "jobAgeLimitDays") }),
}

export const notifyForm = {
  schema: z.object({ pushUrl: z.union([z.literal(""), webAddress]) }),
  read: (data: FormData) => ({ pushUrl: text(data, "pushUrl") }),
}

export const linkForm = {
  schema: z.object({ url: linkAddress }),
  read: (data: FormData) => ({ url: text(data, "url") }),
}

export const contactForm = {
  schema: z.object({
    name: z.string().max(100, "Keep the name under 100 characters."),
    title: z.string().max(100, "Keep the title under 100 characters."),
    email: z.union([z.literal(""), z.email("Enter an email address, like you@example.com.")]),
    phone: z.union([
      z.literal(""),
      z
        .string()
        .regex(/^[+(\d][\d\s().-]{5,24}$/, "Enter a phone number, digits and + ( ) - only."),
    ]),
    address: z.string().max(120, "Keep the location under 120 characters."),
  }),
  read: (data: FormData) => ({
    name: text(data, "name"),
    title: text(data, "title"),
    email: text(data, "email"),
    phone: text(data, "phone"),
    address: text(data, "address"),
  }),
}

const entryField = (label: string) => z.string().max(120, `Keep the ${label} under 120 characters.`)
export const entryForm = {
  schema: z.object({
    title: z.string().min(1, "Give it a title.").max(120, "Keep the title under 120 characters."),
    organisation: entryField("organisation"),
    place: entryField("place"),
    starts: entryField("start"),
    ends: entryField("end"),
    link: entryField("link"),
  }),
  read: (data: FormData) => ({
    title: text(data, "title"),
    organisation: text(data, "organisation"),
    place: text(data, "place"),
    starts: text(data, "starts"),
    ends: text(data, "ends"),
    link: text(data, "link"),
  }),
}

export const factForm = {
  schema: z.object({
    text: z
      .string()
      .min(8, "Write the fact as a full statement.")
      .max(600, "Keep one fact under 600 characters. Add a second one for the rest."),
  }),
  read: (data: FormData) => ({ text: text(data, "text") }),
}

export const searchForm = {
  schema: z.object({
    name: z
      .string()
      .min(1, "Give the search a name.")
      .max(60, "Keep the name under 60 characters."),
    titles: z
      .array(z.string().max(80, "A job title is at most 80 characters."))
      .min(1, "Give at least one job title.")
      .max(12, "Give at most twelve job titles."),
    country: z.string().max(60, "Keep the country under 60 characters."),
    sources: z.array(z.string()),
  }),
  read: (data: FormData) => ({
    name: text(data, "name"),
    titles: listed(text(data, "titles")),
    country: text(data, "country"),
    sources: data.getAll("sources").map(String),
  }),
}

export const learningForm = {
  schema: z.object({
    statement: z
      .string()
      .min(3, "Say what was learned.")
      .max(200, "Keep the learning under 200 characters."),
    terms: z
      .array(z.string().max(40, "A word or phrase is at most 40 characters."))
      .min(1, "Give at least one word to look for.")
      .max(12, "Give at most twelve words."),
  }),
  read: (data: FormData) => ({
    statement: text(data, "statement"),
    terms: [...new Set(listed(text(data, "terms")).map((term) => term.toLowerCase()))],
  }),
}

export const nodeNameForm = {
  schema: z.object({
    name: z.string().min(1, "Give the node a name.").max(60, "Keep the name under 60 characters."),
  }),
  read: (data: FormData) => ({ name: text(data, "name") }),
}

export const spellingsForm = {
  schema: z.object({
    spellings: z
      .array(z.string().max(60, "A spelling is at most 60 characters."))
      .max(20, "Give at most twenty spellings."),
  }),
  read: (data: FormData) => ({ spellings: listed(text(data, "spellings")) }),
}

export const mergeForm = {
  schema: z.object({
    into: z
      .string()
      .min(1, "Name the node to merge it into.")
      .max(60, "Keep the name under 60 characters."),
  }),
  read: (data: FormData) => ({ into: text(data, "into") }),
}

export function check<S extends z.ZodType>(
  rules: FormRules<S>,
  data: FormData,
): { ok: true; values: z.infer<S> } | { ok: false; errors: Record<string, string[]> } {
  const parsed = rules.schema.safeParse(rules.read(data))
  if (parsed.success) return { ok: true, values: parsed.data }
  const errors: Record<string, string[]> = {}
  for (const issue of parsed.error.issues) {
    const field = String(issue.path[0] ?? "form")
    errors[field] = [...new Set([...(errors[field] ?? []), issue.message])]
  }
  return { ok: false, errors }
}

const ticked = (data: FormData, name: string) => data.get(name) === "on"

export const workPlaceForm = {
  schema: z.object({
    city: z.string().max(80, "Keep the city under 80 characters."),
    country: z
      .string()
      .min(2, "Enter the country you live in.")
      .max(80, "Keep the country under 80 characters."),
    remoteAnywhere: z.boolean(),
    remoteRegions: z.array(z.enum(regionChoices)),
    onsiteHome: z.boolean(),
    abroadWithSponsorship: z.boolean(),
  }),
  read: (data: FormData) => ({
    city: text(data, "city"),
    country: text(data, "country"),
    remoteAnywhere: ticked(data, "remoteAnywhere"),
    remoteRegions: regionChoices.filter((region) => ticked(data, `region-${region}`)),
    onsiteHome: ticked(data, "onsiteHome"),
    abroadWithSponsorship: ticked(data, "abroadWithSponsorship"),
  }),
}
