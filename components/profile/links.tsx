"use client"

import { useRef, useState, useTransition } from "react"

import { addLink, changeLink, readLink, removeLink } from "@/app/actions"
import { linkForm } from "@/app/forms"
import { FormField, FormSubmit, ValidatedForm } from "@/components/form"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { kindFits, linkKind, linkKinds, type Link, type LinkKind } from "@/lib/settings/links"

const kindNames: Record<LinkKind, string> = {
  linkedin: "LinkedIn",
  github: "GitHub",
  site: "Website",
}
const kinds = linkKinds.map((kind) => ({ value: kind, label: kindNames[kind] }))

/** One link as a row. Each change is saved the moment it is made, so the row has no Save button. */
function LinkRow({ link }: { link: Link }) {
  // The choice shows at once; the page then draws the row again from what was saved.
  const [shown, setShown] = useState(link)
  const [saving, startSaving] = useTransition()
  const change = (next: { kind?: LinkKind; onResume?: boolean }) => {
    setShown({ ...shown, ...next })
    startSaving(() => changeLink(link.url, next))
  }
  const [failed, setFailed] = useState<string | null>(null)
  const [reading, startReading] = useTransition()
  const pdf = useRef<HTMLInputElement>(null)
  // A read that starts opens its chat; one that cannot start says why under the row.
  const read = (form: FormData) =>
    startReading(async () => {
      setFailed(null)
      const sent = await readLink(link.url, form)
      if (sent?.error) setFailed(sent.error)
    })
  // A LinkedIn profile is read from its PDF whatever the user calls it, since it is never fetched.
  const linkedin = link.kind === "linkedin" || linkKind(link.url) === "linkedin"
  return (
    <li className="border-b py-2.5 last:border-b-0">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 truncate">{link.url}</span>
        <Select
          value={shown.kind}
          items={kinds}
          disabled={saving}
          onValueChange={(kind) => kind && kind !== shown.kind && change({ kind })}
        >
          <SelectTrigger size="sm" aria-label={`Kind of ${link.url}`} className="w-28">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {kinds.map(({ value, label }) => (
                <SelectItem key={value} value={value} disabled={!kindFits(link.url, value)}>
                  {label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <label className="flex items-center gap-2 text-[13px] whitespace-nowrap">
          <Checkbox
            checked={shown.onResume}
            disabled={saving}
            onCheckedChange={(onResume) => change({ onResume: onResume === true })}
            aria-label={`Put ${link.url} on the resume`}
          />
          On resume
        </label>
        {linkedin && (
          <input
            ref={pdf}
            type="file"
            accept="application/pdf,.pdf"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ""
              if (!file) return
              const form = new FormData()
              form.set("file", file)
              read(form)
            }}
          />
        )}
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={reading || saving}
          onClick={() => (linkedin ? pdf.current?.click() : read(new FormData()))}
          aria-label={`${linkedin ? "Upload PDF for" : "Read"} ${link.url}`}
        >
          {reading && <Spinner data-icon="inline-start" />}
          {linkedin ? "Upload PDF" : "Read"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={saving}
          onClick={() => startSaving(() => removeLink(link.url))}
          aria-label={`Remove ${link.url}`}
        >
          Remove
        </Button>
      </div>
      {failed && (
        <p role="alert" className="pt-1.5 text-[13px] text-destructive">
          {failed}
        </p>
      )}
    </li>
  )
}

/** The user's links, a row each, and a field that adds one. */
export function Links({ links }: { links: Link[] }) {
  return (
    <div className="flex flex-col gap-4">
      {links.length > 0 && (
        <ul className="flex flex-col">
          {links.map((link) => (
            <LinkRow key={link.url} link={link} />
          ))}
        </ul>
      )}
      <ValidatedForm rules={linkForm} action={addLink} resetOnSaved>
        <div className="flex items-end gap-2.5">
          <FormField name="url" label="Add a link" id="new-link" className="flex-1">
            {(control) => <Input {...control} spellCheck={false} placeholder="github.com/you" />}
          </FormField>
          <FormSubmit saving="Adding">Add</FormSubmit>
        </div>
      </ValidatedForm>
    </div>
  )
}
