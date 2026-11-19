export const collections = ["profile", "resume", "github", "other"] as const

export type Collection = (typeof collections)[number]
