"use client"

import { useContext, useEffect, useState } from "react"
import type { z } from "zod"

import { checkGithub, githubRepositoriesChosen, importMyGithub } from "@/app/actions"
import { ButtonLink } from "@/components/button-link"
import { SendContext } from "@/components/conversation/send"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard"
import type { SignInState } from "@/lib/github/app"
import type { connectGithubResult } from "@/lib/skills/results"

/**
 * A sign-in to GitHub in progress: the code to type on GitHub's own site, and what has become of it. The card
 * asks the server on a timer whether the code has been entered, so nothing waits in the background and the
 * sign-in is finished by whichever page is open when the user comes back. Once connected it reads the
 * repositories at once when it is in the conversation, or says so when it is on a page.
 */
export function ConnectGithubCard({ result }: { result: z.infer<typeof connectGithubResult> }) {
  const chat = useContext(SendContext)
  const { isCopied, copyToClipboard } = useCopyToClipboard()
  const [now, setNow] = useState<SignInState>({ state: "waiting", interval: 5 })
  const { userCode } = result
  // Whatever the server answers is shown, and the answer that finishes the sign-in also starts the reading:
  // in the conversation the repositories are read at once, with no second click.
  const settle = (next: SignInState) => {
    setNow(next)
    if (next.state === "connected" && next.chosen)
      chat?.run("Read my GitHub repositories.", (id) => importMyGithub(id))
  }
  const waiting = now.state === "waiting"
  const interval = waiting ? now.interval : 0
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(
      async () => settle(await checkGithub(userCode)),
      // A little longer than GitHub asks for, so a slow clock never makes this ask too soon.
      (interval + 1) * 1000,
    )
    return () => clearTimeout(timer)
    // `now` is in the list so each answer of "waiting" starts the next wait.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, interval, userCode, now])

  // Signed in but with nothing picked yet: the user is on GitHub choosing. The card keeps asking whether they
  // have, so coming back needs no button to say so.
  const choosing = now.state === "connected" && !now.chosen
  useEffect(() => {
    if (!choosing) return
    const timer = setTimeout(async () => {
      if (now.state === "connected") settle({ ...now, chosen: await githubRepositoriesChosen() })
    }, 4000)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choosing, now])

  return (
    <section className="rounded-card px-4 py-3.5 shadow-card">
      <header className="flex items-center gap-2.5">
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium">Sign in to GitHub</h3>
        <Badge variant="secondary">GitHub</Badge>
      </header>

      {now.state === "waiting" && (
        <>
          <p className="mt-2 text-sm">Enter this code on GitHub, then pick what I may read.</p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
            <output
              aria-label="Sign-in code"
              className="rounded-lg bg-secondary px-3 py-1.5 font-mono text-lg tracking-widest tabular-nums select-all"
            >
              {userCode}
            </output>
            <Button variant="secondary" size="sm" onClick={() => copyToClipboard(userCode)}>
              {isCopied ? "Copied" : "Copy"}
            </Button>
            <ButtonLink size="sm" href={result.verificationUri} external>
              Open GitHub
            </ButtonLink>
          </div>
          <p role="status" className="mt-2.5 text-[13px] text-muted-foreground">
            Waiting for you on GitHub
          </p>
        </>
      )}

      {now.state === "connected" && (
        <div role="status" className="mt-2 flex flex-wrap items-center gap-2.5 text-sm">
          <p className="min-w-0 flex-1">
            Connected as <span className="font-medium">{now.login}</span>
            {now.chosen ? "." : ". Now pick the repositories I may read."}
          </p>
          {!now.chosen && (
            <ButtonLink size="sm" href={result.chooseUrl} external>
              Choose repositories
            </ButtonLink>
          )}
        </div>
      )}

      {now.state === "failed" && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {now.reason}
        </p>
      )}

      {now.state === "over" && (
        <p className="mt-2 text-[13px] text-muted-foreground">
          {now.login ? `Connected as ${now.login}.` : "This code is no longer in use."}
        </p>
      )}
    </section>
  )
}
