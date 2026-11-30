"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import {
  addSpelling,
  askAboutNode,
  decideProposal,
  dismissSuggestion,
  mergeNode,
  renameNode,
  setHidden,
  setSpellings,
  switchLearning,
} from "@/app/actions"
import { mergeForm, nodeNameForm, spellingsForm, type FormRules, type FormState } from "@/app/forms"
import { FormField, FormSubmit, ValidatedForm } from "@/components/form"
import { FactRow } from "@/components/profile/forms"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import type { MapNodeResult } from "@/lib/skills/results"
import { cn } from "@/lib/utils"

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

function Edit({
  label,
  field,
  fieldLabel,
  value,
  rules,
  action,
  id,
}: {
  label: string
  field: string
  fieldLabel: string
  value: string
  rules: FormRules
  action: (state: FormState, form: FormData) => Promise<FormState>
  id: string
}) {
  return (
    <Collapsible className="contents">
      <CollapsibleTrigger
        render={<Button variant="secondary" size="sm" className="data-panel-open:hidden" />}
      >
        {label}
      </CollapsibleTrigger>
      <CollapsibleContent className="min-w-full pt-1">
        <ValidatedForm rules={rules} action={action}>
          <FieldGroup className="gap-3">
            <FormField name={field} label={fieldLabel} id={`${field}-${id}`}>
              {(control) => <Input {...control} defaultValue={value} />}
            </FormField>
            <FormSubmit size="sm">Save</FormSubmit>
          </FieldGroup>
        </ValidatedForm>
      </CollapsibleContent>
    </Collapsible>
  )
}

export function HideButton({ nodeKey, hidden }: { nodeKey: string; hidden: boolean }) {
  const [error, setError] = useState<string>()
  const [saving, save] = useTransition()
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        disabled={saving}
        onClick={() => save(async () => setError((await setHidden(nodeKey, !hidden)).error))}
      >
        {hidden ? "Show" : "Hide"}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  )
}

function AskInChat({ nodeKey }: { nodeKey: string }) {
  const router = useRouter()
  const [error, setError] = useState<string>()
  const [asking, ask] = useTransition()
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        disabled={asking}
        onClick={() =>
          ask(async () => {
            const sent = await askAboutNode(nodeKey)
            setError(sent.error)
            if (sent.chat) router.push(`/chat/${sent.chat}`)
          })
        }
      >
        Ask in chat
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  )
}

function Suggested({
  nodeKey,
  phrase,
  support,
}: {
  nodeKey: string
  phrase: string
  support: number
}) {
  const [error, setError] = useState<string>()
  const [saving, save] = useTransition()
  return (
    <li className="flex flex-wrap items-center gap-2 text-[13px]">
      <span className="font-medium">{phrase}</span>
      <span className="min-w-0 flex-1 text-muted-foreground">
        proved by its facts in {plural(support, "job", "jobs")}
      </span>
      <Button
        size="sm"
        disabled={saving}
        onClick={() => save(async () => setError((await addSpelling(nodeKey, phrase)).error))}
      >
        Add
      </Button>
      <Button
        size="sm"
        variant="secondary"
        disabled={saving}
        onClick={() => save(() => dismissSuggestion(nodeKey, phrase))}
      >
        Dismiss
      </Button>
      {error && (
        <p role="alert" className="basis-full text-sm text-destructive">
          {error}
        </p>
      )}
    </li>
  )
}

function Boost({ boost }: { boost: MapNodeResult["boosts"][number] }) {
  const [saving, save] = useTransition()
  const { id, statement, state, enabled } = boost
  return (
    <li className="flex flex-wrap items-center gap-2 text-[13px]">
      <span className="min-w-0 flex-1">{statement}</span>
      {state === "proposed" ? (
        <>
          <Button size="sm" disabled={saving} onClick={() => save(() => decideProposal(id, true))}>
            Accept
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={saving}
            onClick={() => save(() => decideProposal(id, false))}
          >
            Decline
          </Button>
        </>
      ) : (
        <Button
          size="sm"
          variant="secondary"
          disabled={saving}
          onClick={() => save(() => switchLearning(id, !enabled))}
        >
          {enabled ? "Switch off" : "Switch on"}
        </Button>
      )}
    </li>
  )
}

function Edits({ result }: { result: MapNodeResult }) {
  const { key, name, spellings, hidden } = result
  const idSafeKey = key.replace(/[^a-z0-9]+/gi, "-")
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Edit
        label="Rename"
        field="name"
        fieldLabel="Name"
        value={name}
        rules={nodeNameForm}
        action={renameNode.bind(null, key)}
        id={idSafeKey}
      />
      <Edit
        label="Spellings"
        field="spellings"
        fieldLabel="Spellings, separated by commas"
        value={spellings.join(", ")}
        rules={spellingsForm}
        action={setSpellings.bind(null, key)}
        id={idSafeKey}
      />
      <Edit
        label="Merge into"
        field="into"
        fieldLabel="Merge into"
        value=""
        rules={mergeForm}
        action={mergeNode.bind(null, key)}
        id={idSafeKey}
      />
      <HideButton nodeKey={key} hidden={hidden} />
      {!hidden && <AskInChat nodeKey={key} />}
    </div>
  )
}

export function NodeCard({ result, framed = true }: { result: MapNodeResult; framed?: boolean }) {
  const { name, spellings, facts, connections, proof } = result
  const others = spellings.filter((spelling) => spelling.toLowerCase() !== name.toLowerCase())
  return (
    <section
      aria-label={name}
      className={cn("flex flex-col gap-3", framed && "rounded-card bg-card p-5 shadow-card")}
    >
      {framed && <h3 className="text-sm font-medium">{name}</h3>}
      {(others.length > 0 || proof.requirements > 0) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
          {others.length > 0 && (
            <span className="text-muted-foreground">Also {others.join(", ")}</span>
          )}
          {proof.requirements > 0 && (
            <span className="text-proof tabular-nums">
              Proves {plural(proof.requirements, "requirement", "requirements")} across{" "}
              {plural(proof.jobs, "job", "jobs")}
            </span>
          )}
        </div>
      )}
      <ul className="-mx-5 border-y">
        {facts.map((fact) => (
          <FactRow key={fact.id} id={fact.id} text={fact.text} />
        ))}
      </ul>
      {connections.length > 0 && (
        <ul aria-label="Connected to" className="flex flex-wrap gap-1.5">
          {connections.map((connection) => (
            <li key={connection.key}>
              <Badge variant="secondary">
                {connection.name}
                <span className="text-muted-foreground tabular-nums">{connection.facts}</span>
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {result.suggested.length > 0 && (
        <div className="flex flex-col gap-2">
          <h4 className="text-[13px] font-medium text-muted-foreground">Suggested spellings</h4>
          <ul className="flex flex-col gap-2">
            {result.suggested.map((one) => (
              <Suggested key={one.phrase} nodeKey={result.key} {...one} />
            ))}
          </ul>
        </div>
      )}
      {result.boosts.length > 0 && (
        <div className="flex flex-col gap-2">
          <h4 className="text-[13px] font-medium text-muted-foreground">Retrieval boosts</h4>
          <ul className="flex flex-col gap-2">
            {result.boosts.map((boost) => (
              <Boost key={boost.id} boost={boost} />
            ))}
          </ul>
        </div>
      )}
      <Edits result={result} />
    </section>
  )
}
