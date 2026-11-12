import { afterAll, expect, test } from "vitest"

import { pool } from "@/lib/db/client"
import { readHeader } from "@/lib/skills/read-posting"

afterAll(() => pool.end())

test("read_posting copies what a posting states and leaves the rest empty", async () => {
  const stated = await readHeader(
    `Senior Frontend Engineer, Design Systems
Cobalt Harbor · Remote (United States) · $150,000 to $180,000 a year

Cobalt Harbor is a commercial banking platform. You will lead our design system on React and TypeScript.
Requirements: 5+ years of frontend experience, GraphQL, and mentoring.`,
    { unattended: false },
  )
  console.log(stated)
  expect(stated.title).toMatch(/Senior Frontend Engineer/)
  expect(stated.company).toBe("Cobalt Harbor")
  expect(stated.remote).toBe(true)
  expect(stated.location).toMatch(/United States/)
  expect(stated.salary).toMatch(/150,000/)

  // Nothing here names a company, a place or pay, and "euros" must not become a location.
  const bare = await readHeader(
    `We are hiring a Data Analyst. You will build dashboards in SQL and present findings to the team each week.
The budget for tools is 500 euros a year. Apply at careers.northwind.example with your CV.`,
    { unattended: false },
  )
  console.log(bare)
  expect(bare.title).toMatch(/Data Analyst/)
  expect(bare.company).toBe("")
  expect(bare.location).toBe("")
  expect(bare.salary).toBe("")
  expect(bare.remote).toBe(false)
})
