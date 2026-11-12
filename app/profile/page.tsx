import { connection } from "next/server"

import { addProfileFact, changeProfileFact, removeProfileFact, saveContact } from "@/app/actions"
import { Rail } from "@/components/shell/rail"
import { Submit } from "@/components/submit"
import { listFacts, type StoredFact } from "@/lib/knowledge/facts"
import { getSetting } from "@/lib/settings"

export const metadata = { title: "Profile · Provenfit" }

const button =
  "h-7.5 rounded-full px-3.5 text-[13px] font-medium outline-none focus-visible:shadow-focus"
const field =
  "shadow-field focus-visible:shadow-focus h-9 w-full rounded-xl bg-pane px-3 text-sm outline-none"
const label = "mb-1.5 block text-[13px] font-medium"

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
    <li className="border-line not-first:border-t">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-start gap-4 rounded-xl px-4 py-3 outline-none group-open:hidden focus-visible:shadow-focus">
          <span className="min-w-0 flex-1">{fact.text}</span>
          <span className="text-[13px] font-medium text-muted">Edit</span>
        </summary>
        <form
          action={changeProfileFact.bind(null, fact.id)}
          className="flex flex-col gap-2 px-4 py-3"
        >
          <textarea
            name="text"
            defaultValue={fact.text}
            required
            maxLength={600}
            rows={3}
            aria-label="Fact"
            className={`${field} h-auto resize-none py-2`}
          />
          <div className="flex gap-2">
            <Submit className={`${button} bg-proof text-white`}>Save</Submit>
            <button
              formAction={removeProfileFact.bind(null, fact.id)}
              formNoValidate
              className={`${button} bg-sunk`}
            >
              Remove
            </button>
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
    <div className="flex h-dvh gap-2.5 p-2.5 text-sm">
      <Rail current="profile" />
      <main className="flex min-w-0 flex-1 flex-col rounded-pane bg-pane shadow-raised">
        <header className="flex h-19 flex-none items-center gap-3 border-b border-line px-7">
          <h1 className="text-lg font-semibold tracking-tight">Profile</h1>
          <span className="text-[13px] text-muted tabular-nums">
            {facts.length} {facts.length === 1 ? "fact" : "facts"}
          </span>
        </header>
        <div className="flex-1 overflow-y-auto px-6 py-7">
          <div className="mx-auto flex max-w-160 flex-col gap-6">
            <section className="rounded-card p-5 shadow-card">
              <h2 className="mb-4 text-base font-semibold">Contact</h2>
              <form action={saveContact} className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="name" className={label}>
                    Name
                  </label>
                  <input
                    id="name"
                    name="name"
                    autoComplete="name"
                    defaultValue={contact?.name ?? ""}
                    className={field}
                  />
                </div>
                <div>
                  <label htmlFor="email" className={label}>
                    Email
                  </label>
                  <input
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    defaultValue={contact?.email ?? ""}
                    className={field}
                  />
                </div>
                <div>
                  <label htmlFor="phone" className={label}>
                    Phone
                  </label>
                  <input
                    id="phone"
                    name="phone"
                    type="tel"
                    autoComplete="tel"
                    defaultValue={contact?.phone ?? ""}
                    className={field}
                  />
                </div>
                <div>
                  <label htmlFor="address" className={label}>
                    Location
                  </label>
                  <input
                    id="address"
                    name="address"
                    defaultValue={contact?.address ?? ""}
                    className={field}
                  />
                </div>
                <div className="col-span-2">
                  <label htmlFor="links" className={label}>
                    Links, separated by commas
                  </label>
                  <input
                    id="links"
                    name="links"
                    defaultValue={contact?.links?.join(", ") ?? ""}
                    className={field}
                  />
                </div>
                <button className="col-span-2 h-9 justify-self-start rounded-full bg-proof px-4.5 text-sm font-medium text-white outline-none focus-visible:shadow-focus">
                  Save
                </button>
              </form>
            </section>

            <form action={addProfileFact} className="flex gap-2">
              <input
                name="text"
                required
                maxLength={600}
                aria-label="Add a fact about yourself"
                placeholder="Add a fact about yourself"
                className={`${field} h-10 rounded-full px-4`}
              />
              <Submit className="h-10 flex-none rounded-full bg-proof px-4.5 text-sm font-medium text-white outline-none focus-visible:shadow-focus">
                Add
              </Submit>
            </form>

            {groups(facts).map((group) => (
              <section key={group.facts[0].id}>
                <h2 className="mb-2.5 px-0.5 text-[13px] font-medium text-muted">{group.name}</h2>
                <ul className="rounded-card shadow-card">
                  {group.facts.map((fact) => (
                    <FactRow key={fact.id} fact={fact} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      </main>
    </div>
  )
}
