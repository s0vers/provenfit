import { z } from "zod"

export const workPlace = z.object({
  city: z.string().trim().max(80),
  country: z.string().trim().min(2).max(80),
  remoteAnywhere: z.boolean(),
  remoteRegions: z.array(z.string().trim().min(2).max(40)).max(8),
  onsiteHome: z.boolean(),
  abroadWithSponsorship: z.boolean(),
})

export type WorkPlace = z.infer<typeof workPlace>

export const regionChoices = ["Asia", "APAC"] as const
