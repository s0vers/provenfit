import { connection } from "next/server"

import { disconnectGithub } from "@/app/actions"
import { ButtonLink } from "@/components/button-link"
import { GithubConnect } from "@/components/settings/github-connect"
import { chooseRepositoriesUrl } from "@/lib/github/app"
import { BudgetForm, JobsForm, NotifyForm, ProviderForm } from "@/components/settings/forms"
import { Page } from "@/components/shell/page"
import { ThemeChoice } from "@/components/theme"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ageLimitDays } from "@/lib/jobs/list"
import { settingsForBrowser } from "@/lib/settings"

export const metadata = { title: "Settings · Provenfit" }

export default async function Settings() {
  await connection()
  const [settings, days] = await Promise.all([settingsForBrowser(), ageLimitDays()])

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
          <CardTitle>Jobs</CardTitle>
        </CardHeader>
        <CardContent>
          <JobsForm key={days} days={days} />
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
        <CardContent className="flex flex-wrap items-center gap-3 text-sm">
          {settings.githubLogin ? (
            <>
              <p className="min-w-0 flex-1">
                Connected as <span className="font-medium">{settings.githubLogin}</span>. Private
                repositories can be read.
              </p>
              {/* Signed in through Provenfit's GitHub App, where the user picks what may be read. */}
              {settings.githubTokenExpiresAt && (
                <ButtonLink size="sm" variant="secondary" href={chooseRepositoriesUrl()} external>
                  Choose repositories
                </ButtonLink>
              )}
              <form action={disconnectGithub}>
                <Button type="submit" variant="secondary" size="sm">
                  Disconnect
                </Button>
              </form>
            </>
          ) : (
            <>
              <p className="w-full text-muted-foreground">
                Not connected, so only public repositories are read.
              </p>
              <GithubConnect />
            </>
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
