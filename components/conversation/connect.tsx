import { ProviderForm } from "@/components/settings/forms"
import { Card, CardContent } from "@/components/ui/card"
import type { BrowserSettings } from "@/lib/settings"

/**
 * The conversation before a model is connected. The agent cannot answer yet, so its first message is fixed,
 * and the one thing it needs is asked for in a form: a key must never be typed into a conversation, where it
 * would be stored as a message and sent to the provider.
 */
export function Connect({ settings }: { settings: BrowserSettings }) {
  return (
    <div className="flex-1 overflow-y-auto px-6 py-7">
      <div className="mx-auto flex max-w-[47.5rem] flex-col gap-5 text-[15px] leading-relaxed">
        <p>
          I&apos;m Provenfit. I find jobs that fit you, show the proof from your own background, and
          write the applications.
        </p>
        <p>
          I run on this computer and think with an AI model you choose. Connect one and we can
          start. Your key stays on this computer and is never shown again.
        </p>
        <Card className="max-w-md">
          <CardContent>
            <ProviderForm settings={settings} />
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
