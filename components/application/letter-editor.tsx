"use client"

import type { LetterDraft } from "@/components/application/use-letter-draft"
import { Button } from "@/components/ui/button"
import { CardContent } from "@/components/ui/card"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"

/** The letter's greeting, paragraphs and sign-off as fields, with a bar that stays in view to save or cancel. */
export function LetterEditor({
  draft,
  setDraft,
  saving,
  save,
  cancel,
}: {
  draft: LetterDraft
  setDraft: (draft: LetterDraft) => void
  saving: boolean
  save: () => Promise<void>
  cancel: () => void
}) {
  return (
    <>
      <CardContent className="pb-20">
        <FieldGroup
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault()
              void save()
            }
          }}
        >
          <Field>
            <FieldLabel htmlFor="greeting">Greeting</FieldLabel>
            <Input
              id="greeting"
              value={draft.greeting}
              onChange={(e) => setDraft({ ...draft, greeting: e.target.value })}
            />
          </Field>
          {draft.paragraphs.map((text, i) => (
            <Field key={i}>
              <FieldLabel htmlFor={`paragraph-${i}`}>
                Paragraph {i + 1}
              </FieldLabel>
              <Textarea
                id={`paragraph-${i}`}
                rows={5}
                value={text}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    paragraphs: draft.paragraphs.map((p, k) =>
                      k === i ? e.target.value : p
                    ),
                  })
                }
              />
            </Field>
          ))}
          <Field>
            <FieldLabel htmlFor="closing">Sign-off</FieldLabel>
            <Input
              id="closing"
              value={draft.closing}
              onChange={(e) => setDraft({ ...draft, closing: e.target.value })}
            />
          </Field>
        </FieldGroup>
      </CardContent>
      <div className="fixed inset-x-4 bottom-4 z-20 mx-auto flex max-w-xl items-center justify-between gap-3 rounded-xl border border-signal-ink/40 bg-background/95 py-2.5 pr-2.5 pl-4 shadow-[0_8px_24px_-8px_oklch(0_0_0/0.25)] backdrop-blur">
        <p className="flex min-w-0 items-center gap-2 text-sm">
          <span
            aria-hidden
            className="size-2 shrink-0 rounded-full bg-signal-ink"
          />
          <span className="truncate">Editing the letter</span>
          <Kbd className="hidden md:inline-flex">Ctrl ↵</Kbd>
        </p>
        <div className="flex shrink-0 gap-2">
          <Button variant="ghost" size="lg" onClick={cancel} disabled={saving}>
            Cancel
          </Button>
          <Button variant="signal" size="lg" onClick={save} disabled={saving}>
            {saving && <Spinner data-icon="inline-start" />}
            Save letter
          </Button>
        </div>
      </div>
    </>
  )
}
