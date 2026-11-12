"use client"

import { useActionState, useState, useSyncExternalStore } from "react"

import { saveBudget, saveNotifications, saveProvider, type FormState } from "@/app/actions"
import { Submit } from "@/components/submit"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import type { BrowserSettings } from "@/lib/settings"

/** What a save came to, beside its button. An error is announced at once; "Saved" politely. */
function Outcome({ state, pending }: { state: FormState; pending: boolean }) {
  if (pending || (!state.error && !state.saved)) return null
  return state.error ? (
    <p role="alert" className="text-sm text-destructive">
      {state.error}
    </p>
  ) : (
    <p role="status" className="text-sm text-muted-foreground">
      Saved
    </p>
  )
}

const providers = [
  ["anthropic", "Anthropic"],
  ["openai", "OpenAI"],
  ["google", "Google"],
  ["openai-compatible", "A model on my computer"],
] as const

export function ProviderForm({ settings }: { settings: BrowserSettings }) {
  const [state, save, pending] = useActionState(saveProvider, {})
  const [provider, setProvider] = useState<string>(settings.provider ?? "anthropic")
  const local = provider === "openai-compatible"

  return (
    <form action={save}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="provider">AI provider</FieldLabel>
          <NativeSelect
            id="provider"
            name="provider"
            value={provider}
            onChange={(event) => setProvider(event.target.value)}
            className="w-full"
          >
            {providers.map(([value, name]) => (
              <NativeSelectOption key={value} value={value}>
                {name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>

        {local && (
          <Field>
            <FieldLabel htmlFor="baseUrl">Server address</FieldLabel>
            <Input
              id="baseUrl"
              name="baseUrl"
              type="url"
              required
              defaultValue={settings.baseUrl ?? ""}
              placeholder="http://host.docker.internal:11434/v1"
            />
          </Field>
        )}

        <Field>
          <FieldLabel htmlFor="apiKey">API key</FieldLabel>
          <Input
            id="apiKey"
            name="apiKey"
            type="password"
            autoComplete="off"
            spellCheck={false}
            required={!local && !settings.apiKey.set}
            placeholder={settings.apiKey.set ? "Saved" : ""}
          />
        </Field>

        {local && (
          <Field>
            <FieldLabel htmlFor="model">Model name</FieldLabel>
            <Input
              id="model"
              name="model"
              required
              spellCheck={false}
              defaultValue={settings.models?.smart ?? ""}
              placeholder="llama3.3"
            />
          </Field>
        )}

        <div className="flex items-center gap-3">
          <Submit pending={pending}>{pending ? "Checking" : "Check and save"}</Submit>
          <Outcome state={state} pending={pending} />
        </div>
      </FieldGroup>
    </form>
  )
}

const never = () => () => {}

export function BudgetForm({
  settings,
  timeZones,
}: {
  settings: BrowserSettings
  timeZones: string[]
}) {
  const [state, save, pending] = useActionState(saveBudget, {})
  // The zone this browser is in is only known in the browser, so the server renders UTC until the page loads.
  const here = useSyncExternalStore(
    never,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => "UTC",
  )
  const [chosen, setTimeZone] = useState<string | null>(null)
  const timeZone = chosen ?? settings.timeZone ?? (timeZones.includes(here) ? here : "UTC")

  return (
    <form action={save}>
      <FieldGroup>
        <div className="flex gap-3">
          <Field className="w-40">
            <FieldLabel htmlFor="dailyBudgetUsd">Daily budget (USD)</FieldLabel>
            <Input
              id="dailyBudgetUsd"
              name="dailyBudgetUsd"
              type="number"
              inputMode="decimal"
              min="0.1"
              step="0.1"
              required
              defaultValue={settings.dailyBudgetUsd ?? 2}
              className="tabular-nums"
            />
          </Field>
          <Field className="min-w-0 flex-1">
            <FieldLabel htmlFor="timeZone">Time zone</FieldLabel>
            <NativeSelect
              id="timeZone"
              name="timeZone"
              value={timeZone}
              onChange={(event) => setTimeZone(event.target.value)}
              className="w-full"
            >
              {timeZones.map((zone) => (
                <NativeSelectOption key={zone} value={zone}>
                  {zone.replaceAll("_", " ")}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <div className="flex items-center gap-3">
          <Submit pending={pending}>Save</Submit>
          <Outcome state={state} pending={pending} />
        </div>
      </FieldGroup>
    </form>
  )
}

export function NotifyForm({ settings }: { settings: BrowserSettings }) {
  const [state, save, pending] = useActionState(saveNotifications, {})
  return (
    <form action={save}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="pushUrl">ntfy topic address</FieldLabel>
          <Input
            id="pushUrl"
            name="pushUrl"
            type="url"
            spellCheck={false}
            defaultValue={settings.pushUrl ?? ""}
            placeholder="https://ntfy.sh/a-name-nobody-would-guess"
          />
          <FieldDescription>
            Anyone who knows the address can read what is sent to it, so pick one nobody would
            guess.
          </FieldDescription>
        </Field>
        <div className="flex items-center gap-3">
          <Submit pending={pending}>{pending ? "Sending" : "Save and send a test"}</Submit>
          <Outcome state={state} pending={pending} />
        </div>
      </FieldGroup>
    </form>
  )
}
