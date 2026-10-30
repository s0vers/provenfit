import type { Metadata } from "next"

import { CopyButton } from "../copy-button"
import { guide } from "../guide"
import { link, PageLink, Rich, Shot, SiteFooter, SiteHeader } from "../ui"

const title = "How to use Provenfit"
const description =
  "Nine steps from the first start to the daily search: add your resume, check your facts, find jobs, and write applications Provenfit checks against them."

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/guide", types: { "text/markdown": "/guide.md" } },
  openGraph: { type: "article", url: "/guide", title, description },
  twitter: { card: "summary_large_image", title, description },
}

export default function Guide() {
  return (
    <>
      <SiteHeader page="guide" />
      <main id="main" className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 pt-10 sm:pt-14 lg:pt-20">
          <h1 className="display text-[2.625rem] sm:text-6xl">
            how to use <span className="mark">provenfit.</span>
          </h1>
          <CopyButton
            href="/guide.md"
            label="Copy as Markdown"
            className="border-rule hover:bg-wash border font-mono text-xs"
          />
        </div>
        <ol className="mt-12 sm:mt-16">
          {guide.map((step, i) => (
            <li
              key={step.id}
              id={step.id}
              className="border-rule grid grid-cols-1 gap-6 border-t py-10 first:border-t-0 first:pt-0 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16"
            >
              <div>
                <p
                  aria-hidden="true"
                  className="font-mono text-sm font-medium text-signal-ink tabular-nums"
                >
                  {String(i + 1).padStart(2, "0")}
                </p>
                <h2 className="mt-1 text-[1.375rem] leading-snug font-semibold text-balance">
                  {step.title}
                </h2>
                <div className="mt-3 max-w-[34rem] space-y-3 text-pretty">
                  {step.body.map((p) => (
                    <p key={p}>
                      <Rich text={p} />
                    </p>
                  ))}
                </div>
              </div>
              {step.shot && (
                <div
                  className={
                    step.shot.portrait ? "w-full max-w-[20rem]" : "min-w-0"
                  }
                >
                  <Shot
                    name={step.shot.name}
                    alt={step.shot.alt}
                    size={{ width: step.shot.width, height: step.shot.height }}
                    sizes={
                      step.shot.portrait
                        ? "(min-width: 352px) 320px, calc(100vw - 2rem)"
                        : "(min-width: 1152px) 640px, (min-width: 1024px) 56vw, calc(100vw - 2rem)"
                    }
                    eager={i === 0}
                  />
                </div>
              )}
            </li>
          ))}
        </ol>
        <p className="border-rule border-t pt-10 text-pretty">
          Not installed yet?{" "}
          <PageLink href="/#install" className={link}>
            Install it
          </PageLink>{" "}
          first. Stuck on something? The{" "}
          <PageLink href="/#faq" className={link}>
            questions
          </PageLink>{" "}
          cover what a first run hits.
        </p>
      </main>
      <SiteFooter />
    </>
  )
}
