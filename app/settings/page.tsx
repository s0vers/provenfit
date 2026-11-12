import Link from "next/link"
import { connection } from "next/server"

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
    <Page
      current="settings"
      title="Settings"
      actions={
        settings.provider !== null && (
          <Button variant="secondary" nativeButton={false} render={<Link href="/" />}>
            Open chat
          </Button>
        )
      }
    >
      <Card>
        <CardHeader>
          <CardTitle>Model</CardTitle>
        </CardHeader>
        <CardContent>
          <ProviderForm settings={settings} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Budget</CardTitle>
        </CardHeader>
        <CardContent>
          <BudgetForm settings={settings} timeZones={Intl.supportedValuesOf("timeZone")} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Notifications</CardTitle>
        </CardHeader>
        <CardContent>
          <NotifyForm settings={settings} />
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
