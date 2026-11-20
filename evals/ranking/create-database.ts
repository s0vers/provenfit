import { Client } from "pg"

export default async function createDatabase() {
  const target = new URL(process.env.DATABASE_URL!)
  const name = target.pathname.slice(1)
  if (name !== "provenfit_profiles") throw new Error(`Refusing to recreate the database "${name}"`)
  const admin = new URL(target)
  admin.pathname = "/postgres"
  const client = new Client({ connectionString: admin.href })
  await client.connect()
  await client.query(`drop database if exists ${name} with (force)`)
  await client.query(`create database ${name}`)
  await client.end()
}
