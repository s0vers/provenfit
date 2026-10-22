import { CircleCheckIcon, CircleXIcon } from "lucide-react"

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

export type SetupStep = {
  title: string
  /** What is wrong, or what is working. */
  detail: string
  /** The command or setting that fixes a failing step. */
  fix?: string
  ok: boolean
}

/** Shown in place of the app until the AI provider and the database both work. */
export function SetupCheck({ steps }: { steps: SetupStep[] }) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 py-6 lg:py-12">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-[length:calc(var(--display-scale)*2.5rem)] text-balance">
          <span className="display-mark">Finish setting up Provenfit</span>
        </h1>
        <p className="text-sm text-pretty text-muted-foreground">
          Fix the steps marked below, then reload this page. Under Docker,
          restart after editing <code className="font-mono">.env</code> with{" "}
          <code className="font-mono">docker compose up -d</code>.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Setup</CardTitle>
          <CardDescription>
            Provenfit needs an AI provider and its database.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ol className="flex flex-col gap-5">
            {steps.map((step) => (
              <li key={step.title} className="flex gap-3">
                {step.ok ? (
                  <CircleCheckIcon className="mt-0.5 size-4 shrink-0 text-signal-ink" />
                ) : (
                  <CircleXIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
                )}
                <div className="flex min-w-0 flex-col gap-1.5">
                  <span className="text-sm font-medium">{step.title}</span>
                  <span className="text-sm text-pretty wrap-anywhere text-muted-foreground">
                    {step.detail}
                  </span>
                  {!step.ok && step.fix && (
                    <pre className="overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-xs">
                      {step.fix}
                    </pre>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </div>
  )
}
