"use client"

import { useActionState, useState, useSyncExternalStore } from "react"

import { saveBudget, saveNotifications, saveProvider, type FormState } from "@/app/actions"
import type { BrowserSettings } from "@/lib/settings"

const field =
  "shadow-field focus-visible:shadow-focus h-10 w-full rounded-xl bg-pane px-3.5 text-sm outline-none transition-shadow duration-150"
const label = "mb-1.5 block text-[13px] font-medium"
const primary =
  "bg-proof h-9 rounded-full px-4.5 text-sm font-medium text-white transition-transform duration-150 active:scale-[0.97] disabled:opacity-50"

function Outcome({ state, pending }: { state: FormState; pending: boolean }) {
  if (pending || (!state.error && !state.saved)) return null
  return state.error ? (
    <p role="alert" className="text-sm text-open-ink">
      {state.error}
    </p>
  ) : (
    <p role="status" className="text-sm text-proof">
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
    <form action={save} className="flex flex-col gap-4">
      <div>
        <label htmlFor="provider" className={label}>
          AI provider
        </label>
        <select
          id="provider"
          name="provider"
          value={provider}
          onChange={(event) => setProvider(event.target.value)}
          className={field}
        >
          {providers.map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </div>

      {local && (
        <div>
          <label htmlFor="baseUrl" className={label}>
            Server address
          </label>
          <input
            id="baseUrl"
            name="baseUrl"
            type="url"
            required
            defaultValue={settings.baseUrl ?? ""}
            placeholder="http://host.docker.internal:11434/v1"
            className={field}
          />
        </div>
      )}

      <div>
        <label htmlFor="apiKey" className={label}>
          API key
        </label>
        <input
          id="apiKey"
          name="apiKey"
          type="password"
          autoComplete="off"
          required={!local && !settings.apiKey.set}
          placeholder={settings.apiKey.set ? "Saved" : ""}
          className={field}
        />
      </div>

      {local && (
        <div>
          <label htmlFor="model" className={label}>
            Model name
          </label>
          <input
            id="model"
            name="model"
            required
            defaultValue={settings.models?.smart ?? ""}
            placeholder="llama3.3"
            className={field}
          />
        </div>
      )}

      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={primary}>
          {pending ? "Checking" : "Check and save"}
        </button>
        <Outcome state={state} pending={pending} />
      </div>
    </form>
  )
}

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
    () => () => {},
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => "UTC",
  )
  const [chosen, setTimeZone] = useState<string | null>(null)
  const timeZone = chosen ?? settings.timeZone ?? (timeZones.includes(here) ? here : "UTC")

  return (
    <form action={save} className="flex flex-col gap-4">
      <div className="flex gap-3">
        <div className="w-40">
          <label htmlFor="dailyBudgetUsd" className={label}>
            Daily budget (USD)
          </label>
          <input
            id="dailyBudgetUsd"
            name="dailyBudgetUsd"
            type="number"
            min="0.1"
            step="0.1"
            required
            defaultValue={settings.dailyBudgetUsd ?? 2}
            className={`${field} tabular-nums`}
          />
        </div>
        <div className="min-w-0 flex-1">
          <label htmlFor="timeZone" className={label}>
            Time zone
          </label>
          <select
            id="timeZone"
            name="timeZone"
            value={timeZone}
            onChange={(event) => setTimeZone(event.target.value)}
            className={field}
          >
            {timeZones.map((zone) => (
              <option key={zone} value={zone}>
                {zone.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={primary}>
          Save
        </button>
        <Outcome state={state} pending={pending} />
      </div>
    </form>
  )
}

export function NotifyForm({ settings }: { settings: BrowserSettings }) {
  const [state, save, pending] = useActionState(saveNotifications, {})
  return (
    <form action={save} className="flex flex-col gap-4">
      <div>
        <label htmlFor="pushUrl" className={label}>
          ntfy topic address
        </label>
        <input
          id="pushUrl"
          name="pushUrl"
          type="url"
          defaultValue={settings.pushUrl ?? ""}
          placeholder="https://ntfy.sh/a-name-nobody-would-guess"
          className={field}
        />
      </div>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={primary}>
          {pending ? "Sending" : "Save and send a test"}
        </button>
        <Outcome state={state} pending={pending} />
      </div>
    </form>
  )
}
