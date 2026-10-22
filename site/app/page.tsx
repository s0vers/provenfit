import { getImageProps } from "next/image"

import { CopyButton } from "./copy-button"
import { description, doc, quickstart, readme, repoUrl, siteUrl } from "./site"

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Provenfit",
  description,
  url: siteUrl,
  applicationCategory: "BusinessApplication",
  operatingSystem: "Windows, macOS, Linux (with Docker)",
  license: "https://opensource.org/licenses/MIT",
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  sameAs: [repoUrl],
}

const faq = [
  {
    q: "What does it cost?",
    a: "Provenfit is free. Your AI provider charges a little for each search and each letter it writes. On Anthropic, the web search part of a search is about $0.06. With a model running on your own computer, it costs nothing.",
  },
  {
    q: "Does it apply for me?",
    a: "No. It finds the postings, explains the fit, and drafts the letter and resume. You read them and send them yourself.",
  },
  {
    q: "Which AI does it use?",
    a: "Yours. Paste a key from Anthropic, OpenAI, or Google, or point it at Ollama or LM Studio on your own machine. It was tuned on Claude, so other models may score a little differently.",
  },
  {
    q: "Is there a hosted version?",
    a: "No, and that is on purpose. Your resume and everything Provenfit writes stay in a database on your computer.",
  },
]

/** A screenshot of the real app, in the reader's color scheme. */
function Shot({
  name,
  alt,
  width,
  height,
  priority = false,
  sizes = "(min-width: 1152px) 1088px, 100vw",
}: {
  name: string
  alt: string
  width: number
  height: number
  priority?: boolean
  sizes?: string
}) {
  const common = { alt, width, height, priority, sizes }
  const {
    props: { srcSet: dark },
  } = getImageProps({ ...common, src: `/shots/${name}-dark.png` })
  const { props: light } = getImageProps({
    ...common,
    src: `/shots/${name}-light.png`,
  })
  return (
    <picture>
      <source media="(prefers-color-scheme: dark)" srcSet={dark} />
      <img
        {...light}
        alt={alt}
        className="border-rule w-full rounded-lg border shadow-[0_1px_2px_oklch(0.2_0.012_265/6%),0_12px_32px_-12px_oklch(0.2_0.012_265/18%)]"
      />
    </picture>
  )
}

// The Provenfit mark: a check built from two pieces, the short arm's tenon seated in the long arm.
function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path
        d="M4.94 8.07 10.01 13.14 8.97 14.18 10.59 15.8 9.74 16.65 8.12 15.04 7.07 16.08 2 11.01Z"
        className="fill-signal-ink"
      />
      <path
        d="M19.28 4.76 22 7.48 10.24 19.24 7.51 16.52 8.12 15.92 9.74 17.54 11.47 15.8 9.85 14.18Z"
        fill="currentColor"
      />
    </svg>
  )
}

const link =
  "underline decoration-rule underline-offset-4 transition-colors duration-150 hover:decoration-current"

export default function Home() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <a
          href="#top"
          className="flex items-center gap-2 text-lg font-semibold"
        >
          <Mark className="size-6" />
          Provenfit
        </a>
        <a href={repoUrl} className={`text-[0.9375rem] font-medium ${link}`}>
          GitHub
        </a>
      </header>

      <main id="top" className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="pt-10 sm:pt-16 lg:pt-20">
          <h1 className="display max-w-[16ch] text-[2.75rem] sm:text-6xl lg:text-[5rem]">
            jobs you actually fit, <span className="mark">with receipts.</span>
          </h1>
          <p className="mt-8 max-w-[38rem] text-xl leading-normal text-pretty">
            Upload your resume. Provenfit searches job boards every day, checks
            each posting requirement by requirement against your real
            experience, and shows you the line from your background behind every
            match. For the good ones, it writes the cover letter and a tailored
            resume.
          </p>
          <p className="mt-4 max-w-[38rem] text-muted">
            Free and open source. It runs on your own computer with Docker and
            your own AI key.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <a
              href={repoUrl}
              className="bg-ink text-paper inline-flex h-11 items-center rounded-md px-5 font-medium transition-[background-color,transform] duration-150 hover:bg-[color-mix(in_oklch,var(--ink)_85%,var(--paper))] active:translate-y-px"
            >
              Get it on GitHub
            </a>
            <a href="#setup" className={link}>
              How to set it up
            </a>
          </div>
        </div>

        <figure className="mt-14 sm:mt-20">
          <Shot
            name="run"
            alt="Provenfit's search results for a fictional frontend engineer. Each posting has a fit score, and the open review lists every requirement as met, partly met, or missing, with the resume fact that backs each one."
            width={1440}
            height={900}
            priority
          />
          <figcaption className="mt-3 text-[0.9375rem] text-muted">
            A real search for Jordan Rivera, a made-up frontend engineer. Every
            requirement marked as met names the fact that proves it.
          </figcaption>
        </figure>

        <section
          aria-labelledby="work-title"
          className="mt-24 grid grid-cols-1 items-start gap-10 sm:mt-32 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-20"
        >
          <div>
            <h2 id="work-title" className="display text-4xl sm:text-5xl">
              it shows its work.
            </h2>
            <div className="mt-6 max-w-[34rem] space-y-4 text-pretty">
              <p>
                A job title tells you little. Provenfit breaks each posting into
                the four to eight things it actually asks for, then searches
                your experience for each one on its own.
              </p>
              <p>
                You see which requirements you meet, which you partly meet, and
                which you don&apos;t, with the exact line from your resume or
                notes behind each answer. A gap stays a gap. It never pretends
                you have a skill you don&apos;t.
              </p>
            </div>
          </div>
          <div className="mx-auto w-full max-w-[24rem]">
            <Shot
              name="review"
              alt="A posting's review: each requirement marked met, with the facts from the candidate's experience that back it."
              width={766}
              height={1500}
              sizes="384px"
            />
          </div>
        </section>

        <section
          aria-labelledby="write-title"
          className="mt-24 grid grid-cols-1 gap-10 sm:mt-32 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16"
        >
          <div className="lg:order-2">
            <h2 id="write-title" className="display text-4xl sm:text-5xl">
              it writes only what&apos;s true.
            </h2>
            <div className="mt-6 max-w-[34rem] space-y-4 text-pretty">
              <p>
                For a strong match, it drafts a cover letter and a one-page
                resume for that job, using only what you have told it.
              </p>
              <p>
                Then a second pass checks every sentence against your facts.
                Anything it can&apos;t back up gets rewritten, or flagged for
                you to look at. It also scores the resume the way an applicant
                tracking system would, and only adds keywords your experience
                supports.
              </p>
            </div>
          </div>
          <div className="lg:order-1">
            <Shot
              name="letter"
              alt="An application page with the drafted cover letter, its claim check, and the ATS match score."
              width={1105}
              height={890}
            />
          </div>
        </section>

        <section
          aria-labelledby="daily-title"
          className="mt-24 max-w-[44rem] sm:mt-32"
        >
          <h2 id="daily-title" className="display text-4xl sm:text-5xl">
            it looks every day.
          </h2>
          <div className="mt-6 space-y-4 text-pretty">
            <p>
              Turn on the daily search and Provenfit checks again about once a
              day, showing only postings you haven&apos;t seen. When it finds a
              good match, you get a Windows notification, or a phone
              notification through the free ntfy app.
            </p>
            <p className="text-muted">
              It also leaves out jobs that can&apos;t hire where you live, drops
              postings that have already closed, and keeps your details current
              when you tell it what changed.
            </p>
          </div>
        </section>

        <section
          id="setup"
          aria-labelledby="setup-title"
          className="border-rule mt-24 border-t pt-16 sm:mt-32"
        >
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
            <div>
              <h2 id="setup-title" className="display text-4xl sm:text-5xl">
                set it up in ten minutes.
              </h2>
              <div className="mt-6 max-w-[34rem] space-y-4 text-pretty">
                <p>
                  You need{" "}
                  <a
                    href="https://docs.docker.com/get-docker/"
                    className={link}
                  >
                    Docker Desktop
                  </a>{" "}
                  and a key from Anthropic, OpenAI, or Google. Or run a model on
                  your own computer instead.
                </p>
                <p className="text-muted">
                  Your resume, your notes, and everything Provenfit writes stay
                  in a database on your computer. Only the model calls leave it.{" "}
                  <a href={readme("privacy")} className={link}>
                    What leaves your computer
                  </a>
                </p>
              </div>
            </div>
            <div>
              <div className="bg-code text-code-ink overflow-hidden rounded-lg">
                <div className="border-code-ink/10 flex items-center justify-between border-b pl-4">
                  <p className="text-code-ink/70 font-mono text-xs">Terminal</p>
                  <CopyButton text={quickstart.join("\n")} />
                </div>
                <pre className="overflow-x-auto px-4 py-4 font-mono text-[0.8125rem] leading-relaxed">
                  <code>
                    {quickstart.map((line) => (
                      <span
                        key={line}
                        className={`block ${line.startsWith("#") ? "text-code-ink/55" : ""}`}
                      >
                        {!line.startsWith("#") && (
                          <span className="text-code-ink/40 select-none">
                            ${" "}
                          </span>
                        )}
                        {line}
                      </span>
                    ))}
                  </code>
                </pre>
              </div>
              <p className="mt-3 text-[0.9375rem] text-muted">
                Then open{" "}
                <span className="text-ink font-mono">localhost:7586</span> and
                upload your resume. The{" "}
                <a href={readme("set-it-up")} className={link}>
                  setup guide
                </a>{" "}
                walks through every step.
              </p>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="faq-title"
          className="mt-24 max-w-[44rem] sm:mt-32"
        >
          <h2 id="faq-title" className="display text-4xl sm:text-5xl">
            questions.
          </h2>
          <div className="divide-rule border-rule mt-8 divide-y border-y">
            {faq.map((item) => (
              <details key={item.q} className="group">
                <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-4 py-3 font-medium">
                  {item.q}
                  <span
                    aria-hidden="true"
                    className="faq-mark inline-block font-mono text-lg leading-none text-muted transition-transform duration-150"
                  >
                    +
                  </span>
                </summary>
                <p className="pb-5 text-pretty text-muted">{item.a}</p>
              </details>
            ))}
          </div>
          <p className="mt-6 text-[0.9375rem] text-muted">
            Curious how it works under the hood?{" "}
            <a href={doc("how-it-works.md", "architecture")} className={link}>
              Read the technical notes
            </a>
            .
          </p>
        </section>
      </main>

      <footer className="border-rule mx-auto mt-24 flex max-w-6xl flex-col gap-3 border-t px-4 py-8 text-[0.9375rem] text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p className="flex items-center gap-2">
          <Mark className="text-ink size-4" />
          Provenfit is free and open source under the MIT license.
        </p>
        <a href={repoUrl} className={link}>
          GitHub
        </a>
      </footer>
    </>
  )
}
