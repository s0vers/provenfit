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

const sources = [
  {
    name: "Company boards",
    text: "About 12,000 Greenhouse, Lever and Ashby boards, read in the background every six hours.",
  },
  {
    name: "Job boards",
    text: "Remotive, Himalayas, Jobicy, Remote OK and Arbeitnow. BDJobs, for Bangladesh, when you tick it.",
  },
  {
    name: "Web search",
    text: "Your model provider's own search, centered on where you live, when it has one.",
  },
  {
    name: "Links you paste",
    text: "Read through the board's API where there is one. The optional Lightpanda browser reads pages built in JavaScript.",
  },
]

const faq = [
  {
    q: "What does it cost?",
    a: "Provenfit is free. Your AI provider bills you for each call it makes, and a posting reviewed once is not paid for again until your details change. A model on your own computer costs nothing.",
  },
  {
    q: "Which AI does it use?",
    a: "Yours. Paste a key from Anthropic, OpenAI or Google, or point it at Ollama or LM Studio on your own machine. A local model can't search the web, so it uses the job boards only.",
  },
  {
    q: "Does it apply for me?",
    a: "No. It finds postings, explains the fit, and drafts the letter and resume when you ask. You read them and send them yourself.",
  },
  {
    q: "Where does my data go?",
    a: "Your resume, notes and everything Provenfit writes stay in a database on your computer. Your provider sees what each model call needs. Job boards see your search words.",
  },
  {
    q: "Is there a hosted version?",
    a: "No, on purpose. There are no accounts. Provenfit answers only on your own computer.",
  },
]

type Size = { width: number; height: number }

/** A screenshot of the real app in the reader's color scheme, with an optional phone-sized one for narrow screens. */
function Shot({
  name,
  alt,
  size,
  phone,
  sizes,
  eager = false,
}: {
  name: string
  alt: string
  size: Size
  phone?: Size
  sizes: string
  eager?: boolean
}) {
  const load = eager
    ? ({ loading: "eager", fetchPriority: "high" } as const)
    : ({ loading: "lazy" } as const)
  const srcSet = (file: string, dims: Size, imgSizes = sizes) =>
    getImageProps({
      alt,
      ...dims,
      ...load,
      sizes: imgSizes,
      src: `/shots/${file}.webp`,
    }).props
  const { props: light } = getImageProps({
    alt,
    ...size,
    ...load,
    sizes,
    src: `/shots/${name}-light.webp`,
  })
  const narrow = "(max-width: 639px)"
  return (
    <picture>
      {phone &&
        (["dark", "light"] as const).map((scheme) => (
          <source
            key={scheme}
            media={
              scheme === "dark"
                ? `${narrow} and (prefers-color-scheme: dark)`
                : narrow
            }
            srcSet={
              srcSet(`${name}-phone-${scheme}`, phone, "calc(100vw - 2rem)")
                .srcSet
            }
            sizes="calc(100vw - 2rem)"
            width={phone.width}
            height={phone.height}
          />
        ))}
      <source
        media="(prefers-color-scheme: dark)"
        srcSet={srcSet(`${name}-dark`, size).srcSet}
        sizes={sizes}
      />
      <img
        {...light}
        alt={alt}
        className="shot block h-auto w-full rounded-xl"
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
  "underline decoration-rule underline-offset-4 transition-[text-decoration-color] duration-150 hover:decoration-current"

const h2 = "display text-[2.25rem] sm:text-5xl"

export default function Home() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <a
        href="#main"
        className="sr-only z-10 rounded-md bg-signal px-4 py-2 font-medium text-signal-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6 sm:py-5">
        <a
          href="#top"
          className="-mx-1 flex min-h-11 items-center gap-2 px-1 text-lg font-semibold"
        >
          <Mark className="size-6" />
          Provenfit
        </a>
        <nav aria-label="Site" className="flex items-center text-[0.9375rem]">
          <a
            href="#install"
            className={`flex min-h-11 items-center px-3 ${link}`}
          >
            Install
          </a>
          <a
            href={repoUrl}
            className={`-mr-3 flex min-h-11 items-center px-3 ${link}`}
          >
            GitHub
          </a>
        </nav>
      </header>

      <main id="main" className="mx-auto max-w-6xl px-4 sm:px-6">
        <section
          id="top"
          aria-labelledby="hero-title"
          className="pt-8 sm:pt-14 lg:pt-20"
        >
          <h1
            id="hero-title"
            className="display max-w-[15ch] text-[2.625rem] sm:text-6xl lg:text-[5.25rem]"
          >
            jobs you actually fit, <span className="mark">with receipts.</span>
          </h1>
          <p className="mt-6 max-w-[36rem] text-lg leading-normal text-pretty sm:mt-8 sm:text-xl">
            Provenfit is a free, open-source job search assistant that runs on
            your computer. It finds postings you could take, checks the best
            ones against your own experience, and writes a resume and cover
            letter where every claim traces back to something you told it.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
            <a
              href="#install"
              className="inline-flex h-12 items-center rounded-lg bg-signal px-6 font-semibold text-signal-foreground shadow-[inset_0_-2px_0_oklch(0_0_0/12%)] transition-[background-color,transform] duration-150 hover:bg-[color-mix(in_oklch,var(--signal)_88%,var(--ink))] active:translate-y-px"
            >
              Install Provenfit
            </a>
            <a href={repoUrl} className={`font-medium ${link}`}>
              Read the source
            </a>
          </div>
        </section>

        <figure className="mt-12 sm:mt-16">
          <Shot
            name="run"
            alt="Provenfit's Find jobs page for a fictional frontend engineer: a finished search listing every eligible posting, the reviewed ones with a fit score and the reasons behind it."
            size={{ width: 2880, height: 2120 }}
            phone={{ width: 780, height: 1500 }}
            sizes="(min-width: 1152px) 1104px, calc(100vw - 2rem)"
            eager
          />
          <figcaption className="mt-3 text-[0.9375rem] text-muted">
            A search for Jordan Rivera, a made-up frontend engineer from the
            project&apos;s test fixture.
          </figcaption>
        </figure>

        <section
          aria-labelledby="find-title"
          className="mt-24 grid grid-cols-1 gap-10 sm:mt-32 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16"
        >
          <div>
            <h2 id="find-title" className={h2}>
              it reads every posting you{" "}
              <span className="mark">could take.</span>
            </h2>
            <div className="mt-6 max-w-[34rem] space-y-4 text-pretty">
              <p>
                A search pulls from thousands of company boards and a handful of
                public ones, then leaves out postings that can&apos;t hire where
                you live and links that have closed.
              </p>
              <p>
                You see every posting that&apos;s left, ranked. The top ones get
                a full review. Reviews are remembered, so the next search spends
                its reviews further down the list.
              </p>
            </div>
          </div>
          <dl className="divide-rule border-rule divide-y self-start border-y">
            {sources.map((s) => (
              <div
                key={s.name}
                className="grid gap-1 py-4 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-6"
              >
                <dt className="font-mono text-sm font-medium text-signal-ink">
                  {s.name}
                </dt>
                <dd className="text-pretty">{s.text}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section
          aria-labelledby="review-title"
          className="mt-24 grid grid-cols-1 items-start gap-10 sm:mt-32 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-20"
        >
          <div className="lg:sticky lg:top-12">
            <h2 id="review-title" className={h2}>
              it <span className="mark">shows its work.</span>
            </h2>
            <div className="mt-6 max-w-[34rem] space-y-4 text-pretty">
              <p>
                A review breaks the posting into the four to eight things it
                actually asks for, and searches your experience for each one on
                its own.
              </p>
              <p>
                Each requirement comes back met, partly met or missing, with the
                line from your resume or notes behind the answer. A gap stays a
                gap.
              </p>
            </div>
          </div>
          <div className="mx-auto w-full max-w-[24rem]">
            <Shot
              name="review"
              alt="A posting's review: each requirement marked met or partly met, with the facts from the candidate's experience that back it."
              size={{ width: 766, height: 1600 }}
              sizes="(min-width: 416px) 384px, calc(100vw - 2rem)"
            />
          </div>
        </section>

        <section
          aria-labelledby="write-title"
          className="mt-24 grid grid-cols-1 gap-10 sm:mt-32 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16"
        >
          <div className="lg:order-2">
            <h2 id="write-title" className={h2}>
              it writes when you <span className="mark">press write.</span>
            </h2>
            <div className="mt-6 max-w-[34rem] space-y-4 text-pretty">
              <p>
                A search never writes anything. On a match you like, Write
                drafts a cover letter and a one-page resume for that job, built
                around the posting&apos;s keywords that your experience actually
                shows.
              </p>
              <p>
                Then every claim is checked against your facts. Anything
                unsupported is rewritten, or flagged with the reason. The resume
                gets an ATS score read from the PDF you download, and Improve
                makes small edits toward it, each one checked too.
              </p>
            </div>
          </div>
          <div className="lg:order-1">
            <Shot
              name="letter"
              alt="An application page: the drafted cover letter beside its claim check and the ATS score."
              size={{ width: 2368, height: 1520 }}
              sizes="(min-width: 1152px) 640px, (min-width: 1024px) 56vw, calc(100vw - 2rem)"
            />
          </div>
        </section>

        <section
          aria-labelledby="background-title"
          className="mt-24 grid grid-cols-1 gap-10 sm:mt-32 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16"
        >
          <div>
            <h2 id="background-title" className={h2}>
              it keeps going <span className="mark">without you.</span>
            </h2>
            <div className="mt-6 max-w-[34rem] space-y-4 text-pretty">
              <p>
                Searches, uploads and writing run in the background with live
                progress. Leave the page and they keep going. Each one has a
                Cancel.
              </p>
              <p>
                Turn on the daily search and a worker runs it once a day,
                showing only postings you haven&apos;t seen. It can tell you
                through a Windows notification or the free ntfy app on your
                phone.
              </p>
            </div>
          </div>
          <Shot
            name="progress"
            alt="A search in progress: the stages done so far, the posting being reviewed, and a Cancel button."
            size={{ width: 2560, height: 1240 }}
            sizes="(min-width: 1152px) 640px, (min-width: 1024px) 56vw, calc(100vw - 2rem)"
          />
        </section>

        <section
          id="install"
          aria-labelledby="install-title"
          className="border-rule mt-24 border-t pt-16 sm:mt-32 sm:pt-20"
        >
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
            <div>
              <h2 id="install-title" className={h2}>
                <span className="mark">install it</span> in a few minutes.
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
                  and a key from Anthropic, OpenAI or Google. Or{" "}
                  <a
                    href={doc("configuration.md", "using-a-local-model")}
                    className={link}
                  >
                    run a model on your own computer
                  </a>{" "}
                  instead.
                </p>
                <p className="text-muted">
                  The first start takes a while: Docker builds Provenfit and
                  downloads a 130 MB model that reads text on your machine.
                </p>
              </div>
            </div>
            <div className="min-w-0">
              <div className="bg-code text-code-ink ring-rule overflow-hidden rounded-xl ring-1">
                <div className="border-code-ink/10 flex items-center justify-between border-b pl-4">
                  <p className="text-code-ink/70 font-mono text-xs">Terminal</p>
                  <CopyButton text={quickstart.join("\n")} />
                </div>
                <pre className="overflow-x-auto px-4 py-4 font-mono text-[0.8125rem] leading-relaxed">
                  <code>
                    {quickstart.map((line) => (
                      <span
                        key={line}
                        className={`block ${line.startsWith("#") ? "text-code-ink/60" : ""}`}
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
              <p className="mt-4 text-pretty">
                Then open{" "}
                <a href="http://localhost:7586" className={`font-mono ${link}`}>
                  localhost:7586
                </a>{" "}
                and upload your resume. The{" "}
                <a href={readme("set-it-up")} className={link}>
                  setup guide
                </a>{" "}
                covers each step, and what to do without git.
              </p>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="faq-title"
          className="mt-24 grid grid-cols-1 gap-8 sm:mt-32 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16"
        >
          <h2 id="faq-title" className={h2}>
            questions.
          </h2>
          <div>
            <div className="divide-rule border-rule divide-y border-y">
              {faq.map((item) => (
                <details key={item.q} className="group">
                  <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-4 py-3 font-medium">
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
              The{" "}
              <a
                href={doc("how-it-works.md", "how-provenfit-works")}
                className={link}
              >
                technical notes
              </a>{" "}
              cover the search, the checks and the numbers behind them.
            </p>
          </div>
        </section>
      </main>

      <footer className="border-rule mx-auto mt-24 flex max-w-6xl flex-col gap-3 border-t px-4 py-8 text-[0.9375rem] text-muted sm:mt-32 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p className="flex items-center gap-2">
          <Mark className="text-ink size-4" />
          Free and open source under the MIT license.
        </p>
        <a href={repoUrl} className={link}>
          github.com/s0vers/provenfit
        </a>
      </footer>
    </>
  )
}
