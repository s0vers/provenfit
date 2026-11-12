import Link from "next/link"
import { connection } from "next/server"

import { BudgetForm, NotifyForm, ProviderForm } from "@/components/settings/forms"
import { Rail } from "@/components/shell/rail"
import { settingsForBrowser } from "@/lib/settings"

export const metadata = { title: "Settings · Provenfit" }

export default async function Settings() {
  await connection()
  const settings = await settingsForBrowser()
  const ready = settings.provider !== null

  return (
    <div className="flex h-dvh gap-2.5 p-2.5 text-sm">
      <Rail current="settings" />
      <main className="flex min-w-0 flex-1 flex-col rounded-pane bg-pane shadow-raised">
        <header className="flex h-19 flex-none items-center gap-4 border-b border-line px-7">
          <h1 className="flex-1 text-lg font-semibold tracking-tight">Settings</h1>
          {ready && (
            <Link
              href="/"
              className="flex h-9 items-center rounded-full bg-sunk px-4.5 text-sm font-medium outline-none focus-visible:shadow-focus"
            >
              Open chat
            </Link>
          )}
        </header>
        <div className="flex-1 overflow-y-auto px-6 py-7">
          <div className="mx-auto flex max-w-140 flex-col gap-4">
            <section className="rounded-card p-5 shadow-card">
              <h2 className="mb-4 text-base font-semibold">Model</h2>
              <ProviderForm settings={settings} />
            </section>
            <section className="rounded-card p-5 shadow-card">
              <h2 className="mb-4 text-base font-semibold">Budget</h2>
              <BudgetForm settings={settings} timeZones={Intl.supportedValuesOf("timeZone")} />
            </section>
            <section className="rounded-card p-5 shadow-card">
              <h2 className="mb-4 text-base font-semibold">Notifications</h2>
              <NotifyForm settings={settings} />
            </section>
          </div>
        </div>
      </main>
    </div>
  )
}
