"use client"

import {
  createContext,
  useActionState,
  useContext,
  useEffect,
  useRef,
  useState,
  useTransition,
  type ComponentProps,
  type ReactNode,
} from "react"

import { check, type FormRules, type FormState } from "@/app/forms"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"

type Action = (state: FormState, data: FormData) => Promise<FormState>

type Validated = {
  errors: Record<string, string[]>
  pending: boolean
  state: FormState
  clear: (name: string) => void
}

const FormContext = createContext<Validated | null>(null)

const useForm = () => {
  const form = useContext(FormContext)
  if (!form) throw new Error("A form field must be inside a ValidatedForm.")
  return form
}

/**
 * A form checked against its rules in the browser before it is sent, and again by its action on the server.
 * What is wrong is shown beside each field, the first wrong field is focused, and what was typed is kept. The
 * browser's own validation bubbles are switched off, so there is one way a mistake is shown.
 */
export function ValidatedForm({
  rules,
  action,
  resetOnSaved,
  className,
  children,
}: {
  rules: FormRules
  action: Action
  /** Clears the fields after a save, for a form that adds something. */
  resetOnSaved?: boolean
  className?: string
  children: ReactNode
}) {
  const [state, send, sending] = useActionState(action, {})
  const [, startTransition] = useTransition()
  // What the browser found on the last try. The server's answer replaces it once the form is sent.
  const [found, setFound] = useState<Record<string, string[]> | null>(null)
  const [cleared, setCleared] = useState<string[]>([])
  const form = useRef<HTMLFormElement>(null)

  const all = found ?? state.errors ?? {}
  const errors = Object.fromEntries(Object.entries(all).filter(([name]) => !cleared.includes(name)))

  useEffect(() => {
    if (state.saved && resetOnSaved) form.current?.reset()
  }, [state, resetOnSaved])

  // After a failed try, the first field with a problem is where the user needs to be.
  useEffect(() => {
    const first = Object.keys(all)[0]
    if (first) form.current?.querySelector<HTMLElement>(`[name="${first}"], #${first}`)?.focus()
    // Only when a new set of problems arrives, not as each one is cleared.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found, state.errors])

  return (
    <FormContext.Provider
      value={{
        errors,
        pending: sending,
        state,
        clear: (name) =>
          setCleared((before) => (before.includes(name) ? before : [...before, name])),
      }}
    >
      <form
        ref={form}
        noValidate
        className={className}
        onSubmit={(event) => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          const checked = check(rules, data)
          setCleared([])
          if (!checked.ok) return setFound(checked.errors)
          setFound(null)
          startTransition(() => send(data))
        }}
      >
        {children}
      </form>
    </FormContext.Provider>
  )
}

/** What a control needs to be tied to its field: its name, its label, and whether it is wrong. */
export type ControlProps = {
  id: string
  name: string
  "aria-invalid": boolean
  "aria-describedby": string | undefined
}

/**
 * One labelled field of a ValidatedForm. Its control is given the props that tie it to the label and to the
 * message under it, and the message goes away as soon as the field is changed.
 */
export function FormField({
  name,
  label,
  description,
  id = name,
  className,
  children,
}: {
  name: string
  label: string
  description?: string
  /** Needed when a page shows the same form more than once. */
  id?: string
  className?: string
  children: (control: ControlProps) => ReactNode
}) {
  const { errors, clear } = useForm()
  const problems = errors[name]
  const invalid = Boolean(problems?.length)
  const notes = [description && `${id}-description`, invalid && `${id}-error`].filter(Boolean)
  return (
    <Field
      data-invalid={invalid || undefined}
      className={className}
      onChange={() => invalid && clear(name)}
    >
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children({
        id,
        name,
        "aria-invalid": invalid,
        "aria-describedby": notes.join(" ") || undefined,
      })}
      {description && !invalid && (
        <FieldDescription id={`${id}-description`}>{description}</FieldDescription>
      )}
      {invalid && (
        <FieldError id={`${id}-error`} errors={problems.map((message) => ({ message }))} />
      )}
    </Field>
  )
}

/** Clears a field's message when a control that reports changes itself, such as a Select, changes. */
export function useClearField(name: string) {
  const { clear } = useForm()
  return () => clear(name)
}

/** The form's button, with what the save came to beside it. It cannot be pressed again while saving. */
export function FormSubmit({
  children,
  saving,
  className,
  ...props
}: ComponentProps<typeof Button> & { children: ReactNode; saving?: ReactNode }) {
  const { pending, state, errors } = useForm()
  const failed = !pending && state.error && !Object.keys(errors).length
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <Button type="submit" {...props} disabled={pending || props.disabled}>
        {pending && <Spinner data-icon="inline-start" />}
        {pending ? (saving ?? children) : children}
      </Button>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {!pending && !failed && state.saved && (
        <p role="status" className="text-sm text-muted-foreground">
          Saved
        </p>
      )}
    </div>
  )
}
