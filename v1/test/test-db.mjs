import pg from "pg"

/**
 * Points DATABASE_URL at provenfit_test, created if missing, so tests never touch real rows. Call it before
 * lib/db loads, since the pool reads the variable once. Resolves to a skip reason when Postgres is down locally;
 * CI runs Postgres, so there an unreachable database fails the run. A test that writes the profile names its own
 * database, since other test files run at the same time and expect no resume.
 */
export async function testDatabase(name = "provenfit_test") {
  const base = new URL(
    process.env.DATABASE_URL ??
      "postgres://provenfit:provenfit@localhost:7587/provenfit"
  )
  const testUrl = new URL(base)
  testUrl.pathname = `/${name}`
  try {
    const admin = new pg.Client({ connectionString: base.href })
    await admin.connect()
    try {
      const { rowCount } = await admin.query(
        "select 1 from pg_database where datname = $1",
        [name]
      )
      // Test files run in parallel, so another one may create it between the check and here.
      if (!rowCount)
        await admin.query(`create database ${name}`).catch((error) => {
          if (error.code !== "42P04" && error.code !== "23505") throw error
        })
    } finally {
      await admin.end()
    }
  } catch (error) {
    if (process.env.CI) throw error
    return `Postgres is not reachable (${error.message}). Start it with: docker compose up -d`
  }
  process.env.DATABASE_URL = testUrl.href
  return undefined
}
