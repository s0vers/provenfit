import { getImageProps } from "next/image"
import { preload } from "react-dom"

import { CopyButton } from "./copy-button"
import { guide } from "./guide"
import {
  contributing,
  description,
  doc,
  quickstart,
  readme,
  repoUrl,
  siteUrl,
  update,
} from "./site"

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

const link =
  "underline decoration-rule underline-offset-4 transition-[text-decoration-color] duration-150 hover:decoration-current"

const h2 = "display text-[2.25rem] sm:text-5xl"

const code = "rounded bg-wash px-1 py-px font-mono text-[0.875em]"

/** Guide text: **bold** for the app's own labels, `code` for commands and file names. */
function Rich({ text }: { text: string }) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, i) =>
    part.startsWith("**") ? (
      <strong key={i} className="font-semibold">
        {part.slice(2, -2)}
      </strong>
    ) : part.startsWith("`") ? (
      <code key={i} className={code}>
        {part.slice(1, -1)}
      </code>
    ) : (
      part
    )
  )
}

/** Terminal commands with a copy button. Lines starting with # are notes, not commands, and are not prompted. */
function Snippet({
  lines,
  title = "Terminal",
}: {
  lines: string[]
  title?: string
}) {
  return (
    <div className="bg-code text-code-ink ring-rule overflow-hidden rounded-xl ring-1">
      <div className="border-code-ink/10 flex items-center justify-between border-b pl-4">
        <p className="text-code-ink/70 font-mono text-xs">{title}</p>
        <CopyButton text={lines.join("\n")} />
      </div>
      <pre className="overflow-x-auto px-4 py-4 font-mono text-[0.8125rem] leading-relaxed">
        <code>
          {lines.map((line) => (
            <span
              key={line}
              className={`block ${line.startsWith("#") ? "text-code-ink/60" : ""}`}
            >
              {!line.startsWith("#") && (
                <span className="text-code-ink/40 select-none">$ </span>
              )}
              {line}
            </span>
          ))}
        </code>
      </pre>
    </div>
  )
}

const needs = [
  {
    name: "Docker Desktop",
    text: (
      <>
        <a href="https://docs.docker.com/get-docker/" className={link}>
          Free from Docker
        </a>
        . It runs Provenfit and its database on your computer. Open it once
        after installing. Contributors can run Provenfit with Node instead, as{" "}
        <a href={contributing} className={link}>
          CONTRIBUTING.md
        </a>{" "}
        shows.
      </>
    ),
  },
  {
    name: "A model key",
    text: (
      <>
        From Anthropic, OpenAI or Google. Or{" "}
        <a
          href={doc("configuration.md", "using-a-local-model")}
          className={link}
        >
          a model on your own computer
        </a>{" "}
        through Ollama or LM Studio, which can&apos;t search the web, so it uses
        the job boards only.
      </>
    ),
  },
  {
    name: "What it costs",
    text: (
      <>
        Provenfit is free; your provider bills each call. On Anthropic, a search
        costs about $0.60 to $0.70 and a written application about $0.10 to
        $0.20, measured in testing. On OpenAI and Google it depends on your
        model. A local model costs nothing.
      </>
    ),
  },
  {
    name: "Your data",
    text: "Stays on your computer, in Provenfit's own database. There are no accounts and nothing is hosted.",
  },
]

const faq: { q: string; a: React.ReactNode }[] = [
  {
    q: "The app says “No model provider is set up”",
    a: (
      <>
        It found no key. Open <code className={code}>.env</code> in the
        Provenfit folder, paste one key after its name, such as{" "}
        <code className={code}>ANTHROPIC_API_KEY=</code>, save, and run{" "}
        <code className={code}>docker compose up -d</code>. The page names what
        is missing.
      </>
    ),
  },
  {
    q: "A search found only a few jobs",
    a: "Most public boards list only remote jobs, and Arbeitnow leans toward Germany. Company boards and web search also find jobs near you, and web search needs an Anthropic, OpenAI or Google key. In search settings, Remote only and Only jobs open to me narrow the list, and jobs you've seen stay hidden until you turn on Show jobs I have seen.",
  },
  {
    q: "What's the claim check?",
    a: "After a draft, a model splits the letter and resume into claims and checks each one against your facts. An unsupported claim is rewritten once; anything still unsupported shows on the application with the reason. It's a model, so it can miss things. Read every letter before you send it.",
  },
  {
    q: "Can I use OpenAI or Gemini?",
    a: (
      <>
        Yes. Put <code className={code}>OPENAI_API_KEY</code> or{" "}
        <code className={code}>GOOGLE_GENERATIVE_AI_API_KEY</code> in{" "}
        <code className={code}>.env</code> instead. OpenRouter, Ollama and LM
        Studio work too,{" "}
        <a href={doc("configuration.md", "providers")} className={link}>
          set up like this
        </a>
        . The prompts were tuned on Claude, so fit scores on other providers may
        run a little higher or lower.
      </>
    ),
  },
  {
    q: "What does BDJobs opt-in mean?",
    a: "BDJobs is a job board in Bangladesh. Provenfit reads it through the search API its own site uses, and the site asks crawlers to stay away, so it's off until you tick BDJobs under Job boards in search settings.",
  },
  {
    q: "How do I update?",
    a: (
      <>
        <p>From the Provenfit folder, run these. Your data stays.</p>
        <div className="text-ink mt-3">
          <Snippet lines={update} />
        </div>
      </>
    ),
  },
  {
    q: "Where is my data?",
    a: (
      <>
        In a database on your computer: your resume, notes, the jobs you&apos;ve
        seen and everything Provenfit writes. Your provider sees what each model
        call needs, and job boards see your search words.{" "}
        <code className={code}>docker compose down -v</code> deletes all of it.
      </>
    ),
  },
  {
    q: "Does it apply for me?",
    a: "No. It finds postings, explains the fit, and drafts the letter and resume when you ask. You read them and send them yourself.",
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
    ? // The first image decides the page's paint, so it trades a little detail for size.
      ({ loading: "eager", fetchPriority: "high", quality: 60 } as const)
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
  if (eager) {
    // One preload per variant the <picture> can pick, each behind the same media query, so the browser fetches only its own.
    const wide = phone ? "(min-width: 640px) and " : ""
    const variants = [
      ...(phone
        ? (["light", "dark"] as const).map((scheme) => ({
            file: `${name}-phone-${scheme}`,
            dims: phone,
            imgSizes: "calc(100vw - 2rem)",
            media: `${narrow} and (prefers-color-scheme: ${scheme})`,
          }))
        : []),
      ...(["light", "dark"] as const).map((scheme) => ({
        file: `${name}-${scheme}`,
        dims: size,
        imgSizes: sizes,
        media: `${wide}(prefers-color-scheme: ${scheme})`,
      })),
    ]
    for (const v of variants) {
      const props = srcSet(v.file, v.dims, v.imgSizes)
      preload(props.src, {
        as: "image",
        imageSrcSet: props.srcSet,
        imageSizes: v.imgSizes,
        media: v.media,
        fetchPriority: "high",
      })
    }
  }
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

const nav = [
  { href: "#how", label: "How it works" },
  { href: "#guide", label: "How to use" },
  { href: "#install", label: "Install" },
  { href: "#faq", label: "FAQ" },
]

const navLink =
  "flex min-h-11 min-w-11 shrink-0 items-center justify-center px-1.5 sm:px-3"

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
        className="sr-only z-30 rounded-md bg-signal px-4 py-2 font-medium text-signal-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <header className="bg-paper border-rule sticky top-0 z-20 border-b">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-4 sm:h-16 sm:px-6">
          <a
            href="#top"
            className="-ml-1 flex min-h-11 shrink-0 items-center gap-2 px-1 text-lg font-semibold"
          >
            <Mark className="size-6" />
            <span className="max-sm:sr-only">Provenfit</span>
          </a>
          <nav
            aria-label="Site"
            className="-mr-1.5 flex min-w-0 [scrollbar-width:none] items-center overflow-x-auto text-sm sm:-mr-3 sm:text-[0.9375rem]"
          >
            {nav.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className={`${navLink} ${link}`}
              >
                {item.label}
              </a>
            ))}
            <a href={repoUrl} className={`${navLink} ${link}`}>
              GitHub
            </a>
          </nav>
        </div>
      </header>

      <main id="main" className="mx-auto max-w-6xl px-4 sm:px-6">
        <section
          id="top"
          aria-labelledby="hero-title"
          className="pt-10 sm:pt-14 lg:pt-20"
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
            <a href="#guide" className={`font-medium ${link}`}>
              See how to use it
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
          id="how"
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
          <div className="lg:sticky lg:top-28">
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
                unsupported is rewritten, or flagged with the reason. Searches,
                uploads and writing all run in the background, so you can leave
                the page while they work.
              </p>
            </div>
          </div>
          <div className="lg:order-1">
            <Shot
              name="letter"
              alt="An application page: the drafted cover letter beside its claim check and the keywords it addresses."
              size={{ width: 2368, height: 1520 }}
              sizes="(min-width: 1152px) 640px, (min-width: 1024px) 56vw, calc(100vw - 2rem)"
            />
          </div>
        </section>

        <section
          id="guide"
          aria-labelledby="guide-title"
          className="border-rule mt-24 border-t pt-16 sm:mt-32 sm:pt-20"
        >
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
            <h2 id="guide-title" className={h2}>
              how to use it, <span className="mark">step by step.</span>
            </h2>
            <CopyButton
              href="/guide.md"
              label="Copy as Markdown"
              className="border-rule hover:bg-wash border font-mono text-xs"
            />
          </div>
          <ol className="mt-10 sm:mt-14">
            {guide.map((step, i) => (
              <li
                key={step.title}
                className="border-rule grid grid-cols-1 gap-6 border-t py-10 first:border-t-0 first:pt-0 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16"
              >
                <div>
                  <p
                    aria-hidden="true"
                    className="font-mono text-sm font-medium text-signal-ink tabular-nums"
                  >
                    {String(i + 1).padStart(2, "0")}
                  </p>
                  <h3 className="mt-1 text-[1.375rem] leading-snug font-semibold text-balance">
                    {step.title}
                  </h3>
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
                      size={{
                        width: step.shot.width,
                        height: step.shot.height,
                      }}
                      sizes={
                        step.shot.portrait
                          ? "(min-width: 352px) 320px, calc(100vw - 2rem)"
                          : "(min-width: 1152px) 640px, (min-width: 1024px) 56vw, calc(100vw - 2rem)"
                      }
                    />
                  </div>
                )}
              </li>
            ))}
          </ol>
        </section>

        <section
          id="needs"
          aria-labelledby="needs-title"
          className="border-rule mt-24 grid grid-cols-1 gap-10 border-t pt-16 sm:mt-32 sm:pt-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16"
        >
          <h2 id="needs-title" className={h2}>
            what you <span className="mark">need.</span>
          </h2>
          <dl className="divide-rule border-rule divide-y self-start border-y">
            {needs.map((n) => (
              <div
                key={n.name}
                className="grid gap-1 py-4 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-6"
              >
                <dt className="font-mono text-sm font-medium text-signal-ink">
                  {n.name}
                </dt>
                <dd className="text-pretty">{n.text}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section
          id="install"
          aria-labelledby="install-title"
          className="mt-24 sm:mt-32"
        >
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
            <div>
              <h2 id="install-title" className={h2}>
                <span className="mark">install it</span> in a few minutes.
              </h2>
              <div className="mt-6 max-w-[34rem] space-y-4 text-pretty">
                <p>
                  Open Docker Desktop, then run these in a terminal: Terminal on
                  a Mac, PowerShell on Windows.
                </p>
                <p className="text-muted">
                  The first start takes a while: Docker builds Provenfit and
                  downloads a 130 MB model that reads text on your machine.
                </p>
              </div>
            </div>
            <div className="min-w-0">
              <Snippet lines={quickstart} />
              <div className="mt-4 space-y-3 text-pretty">
                <p>No key yet? The app tells you what to add.</p>
                <p>
                  Then open{" "}
                  <a
                    href="http://localhost:7586"
                    className={`font-mono ${link}`}
                  >
                    localhost:7586
                  </a>{" "}
                  and follow the{" "}
                  <a href="#guide" className={link}>
                    steps above
                  </a>
                  . The{" "}
                  <a href={readme("set-it-up")} className={link}>
                    setup guide
                  </a>{" "}
                  covers what to do without git, and{" "}
                  <a href={contributing} className={link}>
                    CONTRIBUTING.md
                  </a>{" "}
                  how to run it from source with npm.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section
          id="faq"
          aria-labelledby="faq-title"
          className="mt-24 grid grid-cols-1 gap-8 sm:mt-32 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16"
        >
          <h2 id="faq-title" className={h2}>
            questions.
          </h2>
          <div className="min-w-0">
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
                  <div className="pb-5 text-pretty text-muted">{item.a}</div>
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
