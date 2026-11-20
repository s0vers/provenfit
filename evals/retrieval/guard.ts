import { Pool } from "pg"

import { migrate } from "@/lib/db/migrate"

export const copyDatabase = "provenfit_99"

export function assertCopyDatabase(url: string | undefined) {
  const name = url ? new URL(url).pathname.slice(1) : ""
  if (name !== copyDatabase)
    throw new Error(`The retrieval measure runs only against ${copyDatabase}, not "${name}"`)
}

export default async function guard() {
  assertCopyDatabase(process.env.DATABASE_URL)
  const pool = new Pool({ connectionString: process.env.DATABASE_URL })
  try {
    await migrate({ pool })
  } finally {
    await pool.end()
  }
}
