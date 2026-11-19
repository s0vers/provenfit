import { query } from "@/lib/db/client"

import { collections, type Collection } from "./collections"
import { embed } from "./embed"

export type Fact = {
  id: string
  text: string
  collection: Collection
  source: { name: string; origin: string }
  entryId: string | null
  score: number
}

const candidates = 40

export async function retrieve(
  question: string,
  options: { collections?: readonly Collection[]; limit?: number } = {},
): Promise<Fact[]> {
  const [vector] = await embed([question], "query")
  const rows = await query<{
    id: string
    text: string
    collection: Collection
    name: string
    origin: string
    entryId: string | null
    score: number
  }>(
    `with words as (
       -- Any word may match: a question rarely shares every word with the fact that answers it.
       select nullif(replace(plainto_tsquery('english', $2)::text, '&', '|'), '')::tsquery as q
     ),
     by_meaning as (
       select id, row_number() over (order by embedding <=> $1::vector) as rank
       from chunks
       where retired_at is null and collection = any($3)
       order by embedding <=> $1::vector
       limit $5
     ),
     by_words as (
       select id, row_number() over (order by ts_rank_cd(search, words.q) desc) as rank
       from chunks, words
       where retired_at is null and collection = any($3) and search @@ words.q
       order by ts_rank_cd(search, words.q) desc
       limit $5
     )
     select c.id, c.text, c.collection, d.name, d.origin, c.entry_id as "entryId",
            (coalesce(1.0 / (60 + m.rank), 0) + coalesce(1.0 / (60 + w.rank), 0))::float8 as score
     from chunks c
     join documents d on d.id = c.document_id
     left join by_meaning m on m.id = c.id
     left join by_words w on w.id = c.id
     where m.id is not null or w.id is not null
     order by score desc, c.id
     limit $4`,
    [
      JSON.stringify(vector),
      question,
      options.collections ?? collections,
      options.limit ?? 8,
      candidates,
    ],
  )
  return rows.map(({ name, origin, ...fact }) => ({ ...fact, source: { name, origin } }))
}
