"use client"

import { changeLearning } from "@/app/actions"
import { learningForm } from "@/app/forms"
import { FormField, FormSubmit, ValidatedForm } from "@/components/form"
import { FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"

/** Rewords a learning and the words that trigger it. */
export function LearningForm({
  id,
  statement,
  terms,
}: {
  id: string
  statement: string
  terms: string[]
}) {
  return (
    <ValidatedForm rules={learningForm} action={changeLearning.bind(null, id)}>
      <FieldGroup className="gap-3">
        <FormField name="statement" label="Learning" id={`statement-${id}`}>
          {(control) => <Input {...control} defaultValue={statement} />}
        </FormField>
        <FormField name="terms" label="Words to look for, separated by commas" id={`terms-${id}`}>
          {(control) => <Input {...control} defaultValue={terms.join(", ")} />}
        </FormField>
        <FormSubmit size="sm">Save</FormSubmit>
      </FieldGroup>
    </ValidatedForm>
  )
}
