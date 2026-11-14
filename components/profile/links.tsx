"use client"

import { useState, useTransition } from "react"

import { addLink, changeLink, removeLink } from "@/app/actions"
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
import { kindFits, linkKinds, type Link, type LinkKind } from "@/lib/settings/links"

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
  return (
    <li className="flex items-center gap-3 border-b py-2.5 last:border-b-0">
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
