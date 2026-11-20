import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"

import { test } from "vitest"

import { query } from "@/lib/db/client"

import { dataDir } from "./labels"

test("write the facts and the chosen postings the labeller is given", async () => {
  const facts = await query<{ id: string; collection: string; document: string; text: string }>(
    `select c.id, c.collection, d.name as document, c.text
     from chunks c join documents d on d.id = c.document_id
     where c.retired_at is null order by d.name, c.created_at, c.id`,
  )
  const postings = await query<{ id: string; title: string; company: string; description: string }>(
    `select id, title, company, description from (
       select distinct on (lower(company)) id, title, company, rank, posting->>'description' as description
       from jobs
       where closed_at is null and length(posting->>'description') >= 1500
       order by lower(company), rank desc, id
     ) best order by rank desc, id limit 10`,
  )
  postings.sort((a, b) => a.id.localeCompare(b.id))
  const dir = path.join(dataDir, "inputs")
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, "facts.json"), JSON.stringify(facts, null, 2))
  writeFileSync(path.join(dir, "postings.json"), JSON.stringify(postings, null, 2))
  console.log({ facts: facts.length, postings: postings.length })
})
