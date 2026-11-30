"use client"

import { useState, useSyncExternalStore } from "react"

import {
  saveBudget,
  saveJobAgeLimit,
  saveNotifications,
  saveProvider,
  saveWhereICanWork,
} from "@/app/actions"
import { budgetForm, jobsForm, notifyForm, providerForm, workPlaceForm } from "@/app/forms"
import { FormField, FormSubmit, useClearField, ValidatedForm } from "@/components/form"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox"
import { Checkbox } from "@/components/ui/checkbox"
import { FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { BrowserSettings } from "@/lib/settings"
import { regionChoices, type WorkPlace } from "@/lib/settings/work-place"

const providers = [
  { value: "anthropic", label: "Anthropic" },
  { value: "openai", label: "OpenAI" },
  { value: "google", label: "Google" },
  { value: "openai-compatible", label: "A model on my computer" },
]

export function ProviderForm({ settings }: { settings: BrowserSettings }) {
  const [told, setTold] = useState<string | undefined>()
  return (
    <ProviderFields
      key={JSON.stringify([settings.provider, settings.baseUrl, settings.models])}
      settings={settings}
      told={told}
      check={async (state, data) => {
        setTold(undefined)
        const answered = await saveProvider(state, data)
        setTold(answered.said)
        return answered
      }}
    />
  )
}

function ProviderFields({
  settings,
  told,
  check,
}: {
  settings: BrowserSettings
  told: string | undefined
  check: typeof saveProvider
}) {
  const [provider, setProvider] = useState<string>(settings.provider ?? "anthropic")
  const local = provider === "openai-compatible"

  return (
    <ValidatedForm rules={providerForm(settings.apiKey.set)} action={check}>
      <FieldGroup>
        <FormField name="provider" label="AI provider">
          {({ id, name, ...control }) => (
            <Select
              name={name}
              items={providers}
              value={provider}
              onValueChange={(chosen) => chosen && setProvider(chosen)}
            >
              <SelectTrigger id={id} className="w-full" {...control}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {providers.map(({ value, label }) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          )}
        </FormField>

        {(local || provider === "anthropic") && (
          <FormField
            name="baseUrl"
            label={local ? "Server address" : "Gateway address, if you use one"}
          >
            {(control) => (
              <Input
                {...control}
                type="url"
                inputMode="url"
                spellCheck={false}
                defaultValue={settings.provider === provider ? (settings.baseUrl ?? "") : ""}
                placeholder={local ? "For example, http://host.docker.internal:11434/v1" : ""}
              />
            )}
          </FormField>
        )}

        <FormField name="apiKey" label="API key">
          {(control) => (
            <Input
              {...control}
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={
                settings.apiKey.set ? "A key is saved. Paste a new one to replace it" : ""
              }
            />
          )}
        </FormField>

        {local && (
          <FormField name="model" label="Model name">
            {(control) => (
              <Input
                {...control}
                spellCheck={false}
                defaultValue={settings.models?.smart ?? ""}
                placeholder="For example, llama3.3"
              />
            )}
          </FormField>
        )}

        <FormSubmit saving="Checking" working="Sending one short request to check it." told={told}>
          Check and save
        </FormSubmit>
      </FieldGroup>
    </ValidatedForm>
  )
}

const never = () => () => {}
const zoneName = (zone: string) => zone.replaceAll("_", " ")

function TimeZoneField({
  timeZones,
  saved,
  control: { id, name, ...control },
}: {
  timeZones: string[]
  saved: string | null
  control: { id: string; name: string; "aria-invalid": boolean; "aria-describedby"?: string }
}) {
  const here = useSyncExternalStore(
    never,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => "UTC",
  )
  const [chosen, setTimeZone] = useState<string | null>(null)
  const clear = useClearField(name)
  const timeZone = chosen ?? saved ?? (timeZones.includes(here) ? here : "UTC")
  return (
    <Combobox
      items={timeZones}
      name={name}
      value={timeZone}
      onValueChange={(zone) => {
        if (!zone) return
        setTimeZone(zone)
        clear()
      }}
      itemToStringLabel={zoneName}
    >
      <ComboboxInput id={id} className="w-full" {...control} />
      <ComboboxContent>
        <ComboboxEmpty>No such time zone</ComboboxEmpty>
        <ComboboxList>
          {(zone: string) => (
            <ComboboxItem key={zone} value={zone}>
              {zoneName(zone)}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

export function BudgetForm({
  settings,
  timeZones,
}: {
  settings: BrowserSettings
  timeZones: string[]
}) {
  return (
    <ValidatedForm rules={budgetForm} action={saveBudget}>
      <FieldGroup>
        <div className="flex items-start gap-3">
          <FormField
            name="dailyBudgetUsd"
            label="Daily budget (USD)"
            className="w-44"
            description={
              settings.dailyBudgetUsd === null ? "Without a budget, no job is reviewed." : undefined
            }
          >
            {(control) => (
              <Input
                {...control}
                inputMode="decimal"
                defaultValue={settings.dailyBudgetUsd ?? ""}
                placeholder="Not set"
                className="tabular-nums"
              />
            )}
          </FormField>
          <FormField name="timeZone" label="Time zone" className="min-w-0 flex-1">
            {(control) => (
              <TimeZoneField timeZones={timeZones} saved={settings.timeZone} control={control} />
            )}
          </FormField>
        </div>
        <FormSubmit>Save</FormSubmit>
      </FieldGroup>
    </ValidatedForm>
  )
}

export function JobsForm({ days }: { days: number }) {
  return (
    <ValidatedForm rules={jobsForm} action={saveJobAgeLimit}>
      <FieldGroup>
        <FormField name="jobAgeLimitDays" label="Keep jobs listed for (days)" className="w-56">
          {(control) => (
            <Input {...control} inputMode="numeric" defaultValue={days} className="tabular-nums" />
          )}
        </FormField>
        <FormSubmit>Save</FormSubmit>
      </FieldGroup>
    </ValidatedForm>
  )
}

function Choice({ name, label, checked }: { name: string; label: string; checked: boolean }) {
  return (
    <label className="flex items-center gap-2.5 text-sm">
      <Checkbox name={name} defaultChecked={checked} aria-label={label} />
      {label}
    </label>
  )
}

export function WorkPlaceForm({ place }: { place: WorkPlace | null }) {
  return (
    <ValidatedForm rules={workPlaceForm} action={saveWhereICanWork}>
      <FieldGroup>
        <div className="flex flex-wrap gap-3">
          <FormField name="city" label="City" className="w-48">
            {(control) => <Input {...control} defaultValue={place?.city ?? ""} />}
          </FormField>
          <FormField name="country" label="Country" className="w-56">
            {(control) => <Input {...control} defaultValue={place?.country ?? ""} />}
          </FormField>
        </div>
        <fieldset className="flex flex-col gap-2.5">
          <legend className="mb-2.5 text-sm font-medium">Jobs you can take</legend>
          <Choice
            name="remoteAnywhere"
            label="Remote jobs open to anywhere"
            checked={place?.remoteAnywhere ?? true}
          />
          {regionChoices.map((region) => (
            <Choice
              key={region}
              name={`region-${region}`}
              label={`Remote jobs open to ${region}`}
              checked={place?.remoteRegions.includes(region) ?? false}
            />
          ))}
          <Choice
            name="onsiteHome"
            label="Onsite or hybrid jobs in your country"
            checked={place?.onsiteHome ?? true}
          />
          <Choice
            name="abroadWithSponsorship"
            label="Jobs abroad that sponsor a visa or help you relocate"
            checked={place?.abroadWithSponsorship ?? false}
          />
        </fieldset>
        <FormSubmit>Save</FormSubmit>
      </FieldGroup>
    </ValidatedForm>
  )
}

export function NotifyForm({ settings }: { settings: BrowserSettings }) {
  return (
    <ValidatedForm rules={notifyForm} action={saveNotifications}>
      <FieldGroup>
        <FormField
          name="pushUrl"
          label="ntfy topic address"
          description="Anyone who knows the address can read what is sent to it, so pick one nobody would guess."
        >
          {(control) => (
            <Input
              {...control}
              type="url"
              inputMode="url"
              spellCheck={false}
              defaultValue={settings.pushUrl ?? ""}
              placeholder="Not set. For example, https://ntfy.sh/a-name-nobody-would-guess"
            />
          )}
        </FormField>
        <FormSubmit saving="Sending">Save and send a test</FormSubmit>
      </FieldGroup>
    </ValidatedForm>
  )
}
