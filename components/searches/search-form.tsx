"use client"

import { saveSearchForm } from "@/app/actions"
import { searchForm } from "@/app/forms"
import { FormField, FormSubmit, ValidatedForm } from "@/components/form"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"

type Board = { id: string; name: string }

export function SearchForm({
  boards,
  search,
}: {
  boards: Board[]
  search?: { id: string; name: string; titles: string[]; country: string; sources: string[] }
}) {
  const key = search?.id ?? "new"
  const chosen = search?.sources ?? boards.map((board) => board.id)
  return (
    <ValidatedForm rules={searchForm} action={saveSearchForm} resetOnSaved={!search}>
      <FieldGroup>
        {search ? (
          <input type="hidden" name="name" value={search.name} />
        ) : (
          <FormField name="name" label="Name" id={`name-${key}`}>
            {(control) => <Input {...control} placeholder="Frontend" />}
          </FormField>
        )}
        <FormField name="titles" label="Job titles, separated by commas" id={`titles-${key}`}>
          {(control) => (
            <Input
              {...control}
              defaultValue={search?.titles.join(", ") ?? ""}
              placeholder="Frontend Engineer, React Developer"
            />
          )}
        </FormField>
        <FormField name="country" label="Country" id={`country-${key}`}>
          {(control) => (
            <Input
              {...control}
              autoComplete="country-name"
              defaultValue={search?.country ?? ""}
              placeholder="Anywhere"
            />
          )}
        </FormField>
        <FieldSet>
          <FieldLegend variant="label">Boards</FieldLegend>
          <div className="grid grid-cols-2 gap-x-5 gap-y-1 sm:grid-cols-3">
            {boards.map((board) => (
              <Field key={board.id} orientation="horizontal" className="min-h-9 w-auto">
                <Checkbox
                  id={`${board.id}-${key}`}
                  name="sources"
                  value={board.id}
                  defaultChecked={chosen.includes(board.id)}
                  aria-labelledby={`${board.id}-${key}-label`}
                />
                <FieldLabel
                  id={`${board.id}-${key}-label`}
                  htmlFor={`${board.id}-${key}`}
                  className="font-normal"
                >
                  {board.name}
                </FieldLabel>
              </Field>
            ))}
          </div>
        </FieldSet>
        <FormSubmit>Save</FormSubmit>
      </FieldGroup>
    </ValidatedForm>
  )
}
