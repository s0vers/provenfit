import { useState } from "react"

import { toast } from "@/components/ui/toast"
import type { Application } from "@/lib/domain"

export type LetterDraft = {
  greeting: string
  paragraphs: string[]
  closing: string
}

/**
 * The cover letter while you edit it, and saving it. The page holds it above the tabs, so switching to the
 * resume and back keeps what you typed.
 */
export function useLetterDraft(
  application: Application,
  onSaved: (application: Application) => void
) {
  const [draft, setDraft] = useState<LetterDraft | null>(null)
  const [saving, setSaving] = useState(false)
  const { coverLetter } = application.docs

  function edit() {
    setDraft({
      greeting: coverLetter.greeting,
      paragraphs: coverLetter.paragraphs.map((p) => p.text),
      closing: coverLetter.closing,
    })
  }

  async function save() {
    if (!draft || saving) return
    setSaving(true)
    try {
      const response = await fetch(`/api/applications/${application.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          coverLetter: {
            ...draft,
            paragraphs: draft.paragraphs.filter((p) => p.trim()),
          },
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      onSaved(data)
      setDraft(null)
      toast.add({ title: "Letter saved", type: "success" })
    } catch (error) {
      toast.add({
        title: "Could not save the letter",
        description: (error as Error).message,
        type: "error",
      })
    } finally {
      setSaving(false)
    }
  }

  return { draft, setDraft, saving, edit, cancel: () => setDraft(null), save }
}

export type LetterEditing = ReturnType<typeof useLetterDraft>
