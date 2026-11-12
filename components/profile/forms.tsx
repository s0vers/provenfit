"use client"

import { addProfileFact, changeProfileFact, removeProfileFact, saveContact } from "@/app/actions"
import { contactForm, factForm } from "@/app/forms"
import { FormField, FormSubmit, ValidatedForm } from "@/components/form"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"

type Contact = { name?: string; email?: string; phone?: string; address?: string; links?: string[] }

export function ContactForm({ contact }: { contact: Contact | null }) {
  return (
    <ValidatedForm rules={contactForm} action={saveContact}>
      <FieldGroup>
        <div className="grid items-start gap-5 sm:grid-cols-2">
          <FormField name="name" label="Name">
            {(control) => (
              <Input {...control} autoComplete="name" defaultValue={contact?.name ?? ""} />
            )}
          </FormField>
          <FormField name="email" label="Email">
            {(control) => (
              <Input
                {...control}
                type="email"
                inputMode="email"
                autoComplete="email"
                spellCheck={false}
                defaultValue={contact?.email ?? ""}
              />
            )}
          </FormField>
          <FormField name="phone" label="Phone">
            {(control) => (
              <Input
                {...control}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                defaultValue={contact?.phone ?? ""}
              />
            )}
          </FormField>
          <FormField name="address" label="Location">
            {(control) => <Input {...control} defaultValue={contact?.address ?? ""} />}
          </FormField>
        </div>
        <FormField name="links" label="Links, separated by commas">
          {(control) => (
            <Input
              {...control}
              spellCheck={false}
              defaultValue={contact?.links?.join(", ") ?? ""}
              placeholder="github.com/you, linkedin.com/in/you"
            />
          )}
        </FormField>
        <FormSubmit>Save</FormSubmit>
      </FieldGroup>
    </ValidatedForm>
  )
}

export function AddFactForm() {
  return (
    <ValidatedForm rules={factForm} action={addProfileFact} resetOnSaved>
      <FieldGroup>
        <FormField name="text" label="Add a fact about yourself" id="new-fact">
          {(control) => (
            <Textarea
              {...control}
              className="min-h-0 resize-none"
              placeholder="Led the design system at Ledgerly from 2021 to 2024."
            />
          )}
        </FormField>
        <FormSubmit saving="Adding">Add</FormSubmit>
      </FieldGroup>
    </ValidatedForm>
  )
}

/** One fact as a row. Pressing it opens the fact for rewording or removing, in place. */
export function FactRow({ id, text }: { id: string; text: string }) {
  return (
    <li className="border-b last:border-b-0">
      <Collapsible>
        <CollapsibleTrigger className="flex w-full items-start gap-4 px-5 py-3 text-left transition-colors duration-150 outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-panel-open:hidden">
          <span className="min-w-0 flex-1">{text}</span>
          <span className="text-[13px] font-medium text-muted-foreground">Edit</span>
        </CollapsibleTrigger>
        <CollapsibleContent className="px-5 py-3">
          <ValidatedForm rules={factForm} action={changeProfileFact.bind(null, id)}>
            <FieldGroup className="gap-3">
              <FormField name="text" label="Fact" id={`fact-${id}`}>
                {(control) => (
                  <Textarea {...control} defaultValue={text} className="min-h-0 resize-none" />
                )}
              </FormField>
              <div className="flex items-center gap-2">
                <FormSubmit size="sm">Save</FormSubmit>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => removeProfileFact(id)}
                >
                  Remove
                </Button>
              </div>
            </FieldGroup>
          </ValidatedForm>
        </CollapsibleContent>
      </Collapsible>
    </li>
  )
}
