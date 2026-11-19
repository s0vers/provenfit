import { connection } from "next/server"

import { Entries } from "@/components/profile/entries"
import { AddFactForm, ContactForm, FactRow } from "@/components/profile/forms"
import { Links } from "@/components/profile/links"
import { Group, Page } from "@/components/shell/page"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { readBase } from "@/lib/knowledge/entries"
import { listFacts, type StoredFact } from "@/lib/knowledge/facts"
import { getSetting } from "@/lib/settings"

export const metadata = { title: "Profile · Provenfit" }

// Facts the user typed or confirmed each have a document of their own, so they are shown as one group.
const fromUser = new Set(["you", "question"])

// The rest are grouped by name, not by document: a page read twice with changed text is two documents with one
// name, its address, and is one group.
function groups(facts: StoredFact[]) {
  const byGroup = new Map<string, { name: string; facts: StoredFact[] }>()
  for (const fact of facts) {
    const mine = fromUser.has(fact.document.origin)
    const key = mine ? "you" : `of ${fact.document.name}`
    const group = byGroup.get(key) ?? { name: mine ? "From you" : fact.document.name, facts: [] }
    group.facts.push(fact)
    byGroup.set(key, group)
  }
  return [...byGroup.values()]
}

/**
 * Everything Provenfit knows about the user: the contact details for their documents, the resume entries they are
 * cut from, and every fact in use.
 */
export default async function Profile() {
  await connection()
  const [facts, contact, base] = await Promise.all([
    listFacts(),
    getSetting("contact"),
    readBase({ hidden: true }),
  ])

  return (
    <Page
      current="profile"
      title="Profile"
      detail={`${facts.length} ${facts.length === 1 ? "fact" : "facts"}`}
      wide
    >
      <Card>
        <CardHeader>
          <CardTitle>Contact</CardTitle>
        </CardHeader>
        <CardContent>
          {/* A form starts from what is stored. Keyed by it, the form starts again when that changes
              elsewhere, such as when a resume read in the conversation fills in an email. */}
          <ContactForm key={JSON.stringify({ ...contact, links: [] })} contact={contact} />
        </CardContent>
      </Card>

      {/* Where a posting's request for a link in Needs you leads. */}
      <Card id="links">
        <CardHeader>
          <CardTitle>Links</CardTitle>
        </CardHeader>
        <CardContent>
          <Links key={JSON.stringify(contact?.links)} links={contact?.links ?? []} />
        </CardContent>
      </Card>

      {base.length > 0 && (
        <Group title="Resume">
          <Entries
            entries={base.map((entry) => ({
              id: entry.id,
              kind: entry.kind,
              title: entry.title,
              organisation: entry.organisation,
              place: entry.place,
              starts: entry.starts,
              ends: entry.ends,
              link: entry.link,
              hidden: entry.hidden,
              facts: entry.facts.map(({ id, text }) => ({ id, text })),
            }))}
          />
        </Group>
      )}

      <Card>
        <CardContent>
          <AddFactForm />
        </CardContent>
      </Card>

      {facts.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No facts yet</EmptyTitle>
            <EmptyDescription>
              Upload a resume in Chat, or add a fact above. Every review and document is built only
              from what is here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {groups(facts).map((group) => (
        <Group key={group.facts[0].id} title={group.name}>
          <ul className="overflow-hidden rounded-card bg-card shadow-card">
            {group.facts.map((fact) => (
              <FactRow key={fact.id} id={fact.id} text={fact.text} />
            ))}
          </ul>
        </Group>
      ))}
    </Page>
  )
}
