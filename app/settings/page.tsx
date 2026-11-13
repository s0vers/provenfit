import { connection } from "next/server"

import { disconnectGithub } from "@/app/actions"
import { BudgetForm, NotifyForm, ProviderForm } from "@/components/settings/forms"
import { Page } from "@/components/shell/page"
import { ThemeChoice } from "@/components/theme"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { settingsForBrowser } from "@/lib/settings"

export const metadata = { title: "Settings · Provenfit" }

export default async function Settings() {
  await connection()
  const settings = await settingsForBrowser()

  return (
    <Page current="settings" title="Settings">
      <Card>
        <CardHeader>
          <CardTitle>Model</CardTitle>
        </CardHeader>
        <CardContent>
          {/* Each form starts from what is stored. Keyed by it, a form starts again when that changes
              elsewhere, such as a budget agreed in the conversation. */}
          <ProviderForm
            key={JSON.stringify([settings.provider, settings.baseUrl, settings.models])}
            settings={settings}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Budget</CardTitle>
        </CardHeader>
        <CardContent>
          <BudgetForm
            key={JSON.stringify([settings.dailyBudgetUsd, settings.timeZone])}
            settings={settings}
            timeZones={Intl.supportedValuesOf("timeZone")}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Notifications</CardTitle>
        </CardHeader>
        <CardContent>
          <NotifyForm key={settings.pushUrl ?? ""} settings={settings} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>GitHub</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center gap-3 text-sm">
          {settings.githubLogin ? (
            <>
              <p className="min-w-0 flex-1">
                Connected as <span className="font-medium">{settings.githubLogin}</span>. Private
                repositories can be read.
              </p>
              <form action={disconnectGithub}>
                <Button type="submit" variant="secondary" size="sm">
                  Disconnect
                </Button>
              </form>
            </>
          ) : (
            <p className="text-muted-foreground">
              Not connected, so only public repositories are read. To include private ones, paste a
              GitHub personal access token into the chat.
            </p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
        </CardHeader>
        <CardContent>
          <ThemeChoice />
        </CardContent>
      </Card>
    </Page>
  )
}
