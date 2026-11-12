import { connection } from "next/server"

import { addProfileFact, changeProfileFact, removeProfileFact, saveContact } from "@/app/actions"
import { Group, Page } from "@/components/shell/page"
import { Submit } from "@/components/submit"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { listFacts, type StoredFact } from "@/lib/knowledge/facts"
import { getSetting } from "@/lib/settings"

export const metadata = { title: "Profile · Provenfit" }

// Facts the user typed or confirmed each have a document of their own, so they are shown as one group.
const fromUser = new Set(["you", "question"])

function groups(facts: StoredFact[]) {
  const byGroup = new Map<string, { name: string; facts: StoredFact[] }>()
  for (const fact of facts) {
    const mine = fromUser.has(fact.document.origin)
    const key = mine ? "you" : fact.document.id
    const group = byGroup.get(key) ?? { name: mine ? "From you" : fact.document.name, facts: [] }
    group.facts.push(fact)
    byGroup.set(key, group)
  }
  return [...byGroup.values()]
}

function FactRow({ fact }: { fact: StoredFact }) {
  return (
    <li className="border-b last:border-b-0">
      <details className="group">
        <summary className="flex list-none items-start gap-4 px-5 py-3 outline-none group-open:hidden hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
          <span className="min-w-0 flex-1">{fact.text}</span>
          <span className="text-[13px] font-medium text-muted-foreground">Edit</span>
        </summary>
        <form
          action={changeProfileFact.bind(null, fact.id)}
          className="flex flex-col gap-2.5 px-5 py-3"
        >
          <Textarea
            name="text"
            defaultValue={fact.text}
            required
            maxLength={600}
            aria-label="Fact"
            className="min-h-0 resize-none"
          />
          <div className="flex gap-2">
            <Submit size="sm">Save</Submit>
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              formAction={removeProfileFact.bind(null, fact.id)}
              formNoValidate
            >
              Remove
            </Button>
          </div>
        </form>
      </details>
    </li>
  )
}

/** Everything Provenfit knows about the user: the contact details for their documents, and every fact in use. */
export default async function Profile() {
  await connection()
  const [facts, contact] = await Promise.all([listFacts(), getSetting("contact")])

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
          <form action={saveContact}>
            <FieldGroup>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="name">Name</FieldLabel>
                  <Input
                    id="name"
                    name="name"
                    autoComplete="name"
                    defaultValue={contact?.name ?? ""}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="email">Email</FieldLabel>
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    spellCheck={false}
                    defaultValue={contact?.email ?? ""}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="phone">Phone</FieldLabel>
                  <Input
                    id="phone"
                    name="phone"
                    type="tel"
                    autoComplete="tel"
                    defaultValue={contact?.phone ?? ""}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="address">Location</FieldLabel>
                  <Input id="address" name="address" defaultValue={contact?.address ?? ""} />
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="links">Links, separated by commas</FieldLabel>
                <Input
                  id="links"
                  name="links"
                  spellCheck={false}
                  defaultValue={contact?.links?.join(", ") ?? ""}
                />
              </Field>
              <Submit className="self-start">Save</Submit>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>

      <form action={addProfileFact} className="flex gap-2">
        <Input
          name="text"
          required
          maxLength={600}
          aria-label="Add a fact about yourself"
          placeholder="Add a fact about yourself"
          className="rounded-full px-4.5"
        />
        <Submit size="lg">Add</Submit>
      </form>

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
              <FactRow key={fact.id} fact={fact} />
            ))}
          </ul>
        </Group>
      ))}
    </Page>
  )
}
