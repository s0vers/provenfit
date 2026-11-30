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

const noErrors: Record<string, string[]> = {}

const useForm = () => {
  const form = useContext(FormContext)
  if (!form) throw new Error("A form field must be inside a ValidatedForm.")
  return form
}

export function ValidatedForm({
  rules,
  action,
  resetOnSaved,
  className,
  children,
}: {
  rules: FormRules
  action: Action
  resetOnSaved?: boolean
  className?: string
  children: ReactNode
}) {
  const [state, send, sending] = useActionState(action, {})
  const [, startTransition] = useTransition()
  const [found, setFound] = useState<Record<string, string[]> | null>(null)
  const [cleared, setCleared] = useState<string[]>([])
  const form = useRef<HTMLFormElement>(null)

  const all = found ?? state.errors ?? noErrors
  const errors = Object.fromEntries(Object.entries(all).filter(([name]) => !cleared.includes(name)))

  useEffect(() => {
    if (state.saved && resetOnSaved) form.current?.reset()
  }, [state, resetOnSaved])

  useEffect(() => {
    const first = Object.keys(all)[0]
    if (first) form.current?.querySelector<HTMLElement>(`[name="${first}"], #${first}`)?.focus()
  }, [all])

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

type ControlProps = {
  id: string
  name: string
  "aria-invalid": boolean
  "aria-describedby": string | undefined
}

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

export function useClearField(name: string) {
  const { clear } = useForm()
  return () => clear(name)
}

export function FormSubmit({
  children,
  saving,
  working,
  told,
  className,
  ...props
}: ComponentProps<typeof Button> & {
  children: ReactNode
  saving?: ReactNode
  working?: string
  told?: string
}) {
  const { pending, state, errors } = useForm()
  const failed = !pending && state.error && !Object.keys(errors).length
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-2", className)}>
      <Button type="submit" {...props} disabled={pending || props.disabled}>
        {pending && <Spinner data-icon="inline-start" />}
        {pending ? (saving ?? children) : children}
      </Button>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {pending && working && (
        <p role="status" className="text-sm text-muted-foreground">
          {working}
        </p>
      )}
      {!pending && !failed && told && (
        <p role="status" className="text-sm text-foreground">
          {told}
        </p>
      )}
      {!pending && !failed && !told && state.saved && (
        <p role="status" className="text-sm text-muted-foreground">
          Saved
        </p>
      )}
    </div>
  )
}
