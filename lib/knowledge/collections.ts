// The labels every fact carries. The database checks the same list, so adding one needs a migration.
export const collections = ["profile", "resume", "github", "other"] as const

export type Collection = (typeof collections)[number]
