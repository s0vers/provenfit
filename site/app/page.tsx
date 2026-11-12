import Link from "next/link"

import { guide } from "./guide"
import { architecture, description, quickstart, repoUrl, siteUrl, update } from "./site"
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
    text: "Remotive, Himalayas, Jobicy, Remote OK and Arbeitnow, through the feeds they publish.",
  },
  {
    name: "Companies you add",
    text: "Paste a link to any company's careers page on one of those three systems, and its jobs join your searches.",
  },
  {
    name: "Jobs you paste",
    text: "A link to a posting, or its text. It is reviewed and written for like any other.",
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
        . It runs Provenfit and its database on your computer. Open it once after installing.
      </>
    ),
  },
  {
    name: "A model key",
    text: "From Anthropic, OpenAI or Google, or a model running on your own computer through Ollama or LM Studio. You enter it in the app, which checks it with one real call before saving it.",
  },
  {
    name: "What it costs",
    text: "Provenfit is free; your provider bills each model call. Finding and ranking jobs call no model, so they cost nothing. Reviews and writing do, and a daily budget you set caps what runs while you are away.",
  },
  {
    name: "Your data",
    text: "Stays on your computer, in Provenfit's own database. There are no accounts and nothing is hosted. Your name, email and phone are hidden from the model provider.",
  },
]

const faq: { q: string; a: React.ReactNode }[] = [
  {
    q: "Settings says the provider did not accept my key",
    a: "Provenfit sends one small request to check a key before saving it, and the provider turned it down. Check that the whole key was copied and that it belongs to the provider you chose. Nothing is saved until the check passes.",
  },
  {
    q: "A search found only a few jobs",
    a: "The five public boards list mostly remote jobs. Company boards fill in over the first hours, as Provenfit reads them in the background. If a company you care about is missing, paste a link to its careers page and say you want it added.",
  },
  {
    q: "What's the claim check?",
    a: "The writer has to name the facts behind every line. A second model call, which did not write the document, then checks each line against those facts. A line that says more than its facts do is taken out and shown with the reason. It's a model, so it can miss things. Read every document before you send it.",
  },
  {
    q: "Can I use OpenAI, Gemini or a local model?",
    a: "Yes. Choose the provider in Settings. For a model on your own computer, give its server address and model name. The prompts were written with Claude in mind, so results on other providers may differ.",
  },
  {
    q: "What does it learn about me?",
    a: "Only what you approve. When you say a job isn't a fit and give a reason, Provenfit may propose a rule such as “Avoid on-call roles”. It changes nothing until you accept it, and the Memory page lists every rule with what you said that led to it. You can switch any of them off, edit it or delete it.",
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
        In a database on your computer: your resume, your facts, the jobs you&apos;ve seen and
        everything Provenfit writes. Your provider sees what each model call needs, without your
        contact details, and job boards see the job titles you search for.{" "}
        <code className={code}>docker compose down -v</code> deletes all of it.
      </>
    ),
  },
  {
    q: "Does it apply for me?",
    a: "No. It finds postings, shows the proof behind each fit, and writes the documents when you ask. You read them and send them yourself.",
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
            Jobs you actually fit, with receipts.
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
                A search pulls from thousands of company boards and five public ones, and keeps
                the postings whose titles match what you asked for.
              </p>
              <p>
                Every one is ranked against your facts on your own computer, which costs nothing.
                Each morning the best new postings of every search get a full review, within the
                budget you set.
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
                A review breaks the posting into the things it actually asks for, up to eight, and
                searches your facts for each one on its own.
              </p>
              <p>
                Each requirement comes back proven, open or missing, with the fact behind the
                answer and the document it came from. A requirement is only ever proven by a fact
                of yours. A gap stays a gap.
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
                A search never writes anything. On a match you like, ask for a resume, a CV or a
                cover letter for that job. The writer has to name the facts behind every line.
              </p>
              <p>
                Then every line is checked against those facts. Anything unsupported is taken out
                and shown with the reason. The model that writes never sees your name, email or
                phone: they are added when the PDF is made.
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
                The first start takes a few minutes while Docker builds Provenfit. There is no
                settings file to edit: your key and everything else are entered in the app.
              </p>
            </div>
          </div>
          <div className="min-w-0">
            <Snippet lines={quickstart} />
            <div className="mt-4 space-y-3 text-pretty">
              <p>
                Then open{" "}
                <a href="http://localhost:7586" className={`font-mono ${link}`}>
                  localhost:7586
                </a>
                . It opens in Settings, where you choose a provider and paste your key. After that,
                follow the{" "}
                <a href="#guide" className={link}>
                  steps above
                </a>
                .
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
              <a href={architecture} className={link}>
                architecture notes
              </a>{" "}
              cover how the search, the reviews and the checks work.
            </p>
          </div>
        </section>
      </main>

      <SiteFooter />
    </>
  )
}
