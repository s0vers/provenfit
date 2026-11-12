import { z } from "zod"

export const ProfileSchema = z.object({
  name: z.string(),
  headline: z
    .string()
    .describe("One-line professional title, e.g. 'Full-stack engineer'"),
  email: z.string().describe("Empty string when absent"),
  phone: z.string().describe("Empty string when absent"),
  location: z.string().describe("Empty string when absent"),
  links: z.array(z.object({ label: z.string(), url: z.string() })),
  summary: z
    .string()
    .describe("The resume's own summary, or a faithful two-sentence synthesis"),
  experience: z.array(
    z.object({
      title: z.string(),
      company: z.string(),
      location: z.string(),
      start: z.string(),
      end: z.string().describe("'Present' for a current role"),
      bullets: z.array(z.string()),
    })
  ),
  education: z.array(
    z.object({
      school: z.string(),
      degree: z.string(),
      start: z.string(),
      end: z.string(),
      details: z.string(),
    })
  ),
  skills: z.array(
    z.object({ category: z.string(), items: z.array(z.string()) })
  ),
  projects: z.array(
    z.object({
      name: z.string(),
      description: z.string(),
      tech: z.array(z.string()),
      url: z.string(),
    })
  ),
  certifications: z.array(z.string()),
})
export type Profile = z.infer<typeof ProfileSchema>

export const PreferencesSchema = z.object({
  about: z.string().max(4000),
  desiredRoles: z.array(z.string().min(1)).max(10),
  locations: z.array(z.string().min(1)).max(10),
  remoteOnly: z.boolean(),
  seniority: z.string().max(60),
  workAuthorization: z.string().max(200),
  salaryNote: z.string().max(200),
})
export type Preferences = z.infer<typeof PreferencesSchema>

export const emptyPreferences: Preferences = {
  about: "",
  desiredRoles: [],
  locations: [],
  remoteOnly: true,
  seniority: "",
  workAuthorization: "",
  salaryNote: "",
}
