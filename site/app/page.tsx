import Link from "next/link"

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
import { DocumentPreview, ReviewPreview, ShellPreview } from "./preview"
import {
  card,
  code,
  h2,
  link,
  PageLink,
  pane,
  primaryButton,
  Rich,
  secondaryButton,
  SiteFooter,
  SiteHeader,
  Snippet,
  term,
} from "./ui"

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
    text: "Remotive, Himalayas, Jobicy, Remote OK and Arbeitnow. Regional boards, off until you tick them.",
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
    q: "Why are some boards off by default?",
    a: "Regional boards list jobs in one country, and some ask crawlers to stay away from their pages, so Provenfit reads them through the search API their own site uses. They're off until you tick them under Job boards in search settings. BDJobs is one, and Adzuna covers 19 countries through its official API with a free key you register yourself.",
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

const section = "later mt-20 sm:mt-28"
const columns = "grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16"
const prose = "mt-5 max-w-[34rem] space-y-4 text-pretty"
const caption = "mt-3 text-[0.9375rem] text-muted"

/** A list of terms as rows in a floating pane, the way the app lists anything. */
function Terms({ items }: { items: { name: string; text: React.ReactNode }[] }) {
  return (
    <dl className={`${pane} divide-line divide-y px-5 sm:px-6`}>
      {items.map((item) => (
        <div
          key={item.name}
          className="grid gap-1 py-4 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-6"
        >
          <dt className={term}>{item.name}</dt>
          <dd className="text-pretty">{item.text}</dd>
        </div>
      ))}
    </dl>
  )
}

export default function Home() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <SiteHeader page="home" />

      <main id="main" className="mx-auto max-w-6xl px-4 sm:px-6">
        <section id="top" aria-labelledby="hero-title" className="pt-12 sm:pt-16 lg:pt-24">
          <h1
            id="hero-title"
            className="max-w-[16ch] text-[2.75rem] leading-[1.03] font-semibold tracking-tight text-balance sm:text-6xl lg:text-[4.75rem]"
          >
            Jobs you actually fit, with the proof.
          </h1>
          <p className="mt-6 max-w-[36rem] text-lg leading-normal text-pretty text-muted sm:mt-7 sm:text-xl">
            Provenfit is a free, open-source job search assistant that runs on your computer. It
            finds postings you could take, checks the best ones against your own experience, and
            writes a resume and cover letter where every claim traces back to something you told
            it.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <a href="#install" className={primaryButton}>
              Install Provenfit
            </a>
            <a href="#guide" className={secondaryButton}>
              See how to use it
            </a>
          </div>
        </section>

        <div className="mt-12 sm:mt-16">
          <ShellPreview />
          <p className={caption}>
            A review for Jordan Rivera, a made-up frontend engineer from the project&apos;s test
            data. Each segment of the strip is one requirement: green when a fact proves it,
            amber when nothing does yet.
          </p>
        </div>

        <section id="how" aria-labelledby="find-title" className={`${section} ${columns}`}>
          <div>
            <h2 id="find-title" className={h2}>
              It reads every posting you could take.
            </h2>
            <div className={prose}>
              <p>
                A search pulls from thousands of company boards and a handful of public ones, then
                leaves out postings that can&apos;t hire where you live and links that have
                closed.
              </p>
              <p>
                You see every posting that&apos;s left, ranked. The top ones get a full review.
                Reviews are remembered, so the next search spends its reviews further down the
                list.
              </p>
            </div>
          </div>
          <Terms items={sources} />
        </section>

        <section
          aria-labelledby="review-title"
          className={`${section} grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16`}
        >
          <div className="lg:sticky lg:top-28">
            <h2 id="review-title" className={h2}>
              It shows its work.
            </h2>
            <div className={prose}>
              <p>
                A review breaks the posting into the four to eight things it actually asks for,
                and searches your experience for each one on its own.
              </p>
              <p>
                Each requirement comes back proven, open or missing, with the line from your
                resume or notes behind the answer. A gap stays a gap.
              </p>
            </div>
          </div>
          <ReviewPreview />
        </section>

        <section
          aria-labelledby="write-title"
          className={`${section} grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:gap-16`}
        >
          <div className="lg:order-2">
            <h2 id="write-title" className={h2}>
              It writes when you ask.
            </h2>
            <div className={prose}>
              <p>
                A search never writes anything. On a match you like, ask for a cover letter and a
                resume for that job, built around the posting&apos;s keywords that your experience
                actually shows.
              </p>
              <p>
                Then every claim is checked against your facts. Anything unsupported is taken out
                and shown with the reason. Searches, uploads and writing all run on your own
                computer.
              </p>
            </div>
          </div>
          <div className="lg:order-1">
            <DocumentPreview />
          </div>
        </section>

        <section id="guide" aria-labelledby="guide-title" className={section}>
          <h2 id="guide-title" className={h2}>
            How to use it, step by step.
          </h2>
          <ol className="mt-8 grid grid-cols-1 gap-3 sm:mt-10 sm:grid-cols-2 lg:grid-cols-3">
            {guide.map((step, i) => (
              <li key={step.title} className={`${card} p-5`}>
                <p aria-hidden="true" className="text-sm font-medium text-muted tabular-nums">
                  {String(i + 1).padStart(2, "0")}
                </p>
                <h3 className="mt-1 text-lg leading-snug font-semibold tracking-tight text-balance">
                  <PageLink href={`/guide#${step.id}`} className="hover:underline">
                    {step.title}
                  </PageLink>
                </h3>
                <p className="mt-1.5 text-[0.9375rem] text-pretty text-muted">
                  <Rich text={step.summary} />
                </p>
              </li>
            ))}
          </ol>
          <Link href="/guide" className={`${secondaryButton} mt-8`}>
            Read the full guide
          </Link>
        </section>

        <section id="needs" aria-labelledby="needs-title" className={`${section} ${columns}`}>
          <h2 id="needs-title" className={h2}>
            What you need.
          </h2>
          <Terms items={needs} />
        </section>

        <section id="install" aria-labelledby="install-title" className={`${section} ${columns}`}>
          <div>
            <h2 id="install-title" className={h2}>
              Install it in a few minutes.
            </h2>
            <div className={prose}>
              <p>
                Open Docker Desktop, then run these in a terminal: Terminal on a Mac, PowerShell
                on Windows.
              </p>
              <p className="text-muted">
                The first start takes a while: Docker builds Provenfit and downloads a 130 MB
                model that reads text on your machine.
              </p>
            </div>
          </div>
          <div className="min-w-0">
            <Snippet lines={quickstart} />
            <div className="mt-4 space-y-3 text-pretty">
              <p>No key yet? The app tells you what to add.</p>
              <p>
                Then open{" "}
                <a href="http://localhost:7586" className={`font-mono ${link}`}>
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
        </section>

        <section id="faq" aria-labelledby="faq-title" className={`${section} ${columns}`}>
          <h2 id="faq-title" className={h2}>
            Questions.
          </h2>
          <div className="min-w-0">
            <div className={`${pane} divide-line divide-y px-5 sm:px-6`}>
              {faq.map((item) => (
                <details key={item.q} className="group">
                  <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-4 py-3 font-medium">
                    {item.q}
                    <span
                      aria-hidden="true"
                      className="faq-mark inline-block text-xl leading-none text-muted transition-transform duration-150"
                    >
                      +
                    </span>
                  </summary>
                  <div className="pb-5 text-pretty text-muted">{item.a}</div>
                </details>
              ))}
            </div>
            <p className="mt-5 text-[0.9375rem] text-muted">
              The{" "}
              <a href={doc("how-it-works.md", "how-provenfit-works")} className={link}>
                technical notes
              </a>{" "}
              cover the search, the checks and the numbers behind them.
            </p>
          </div>
        </section>
      </main>

      <SiteFooter />
    </>
  )
}
