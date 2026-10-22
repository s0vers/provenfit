import { CopyButton } from "./copy-button"
import { ReviewCard } from "./review-card"
import { description, doc, quickstart, readme, repoUrl, siteUrl } from "./site"

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Provenfit",
  description,
  url: siteUrl,
  applicationCategory: "BusinessApplication",
  operatingSystem: "Any system that runs Docker",
  license: "https://opensource.org/licenses/MIT",
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  sameAs: [repoUrl],
}

const pipeline = [
  {
    name: "Search",
    text: "Five free job board APIs, plus your model searching the web around your country and city. A web result is kept only if its link appeared in a page the model searched or opened, so it cannot invent one.",
  },
  {
    name: "Filter",
    text: "Postings that cannot hire where you live are dropped before any model reads them. Every shortlisted link is checked, and closed postings are dropped too.",
  },
  {
    name: "Skip seen jobs",
    text: "Jobs you have already seen stay out of later searches, including reposts under a reworded title.",
  },
  {
    name: "Rank",
    text: "Hybrid retrieval in one SQL query. pgvector similarity and Postgres full-text search, merged by reciprocal rank fusion. Embeddings are computed on your machine. A fast model then rereads the shortlist the way a recruiter would.",
  },
  {
    name: "Review",
    text: "Each posting is broken into its 4 to 8 hiring requirements. Each requirement runs its own search over your facts, and the reviewer must cite the facts it used.",
  },
  {
    name: "Write",
    text: "For strong matches, a cover letter and a one-page tailored resume, written only from your facts and then claim-checked. Paste a posting you found elsewhere, by link, text, or PDF, and it gets the same treatment.",
  },
  {
    name: "Score",
    text: "The resume is scored the way a keyword-matching ATS would read it, from the text of the PDF you download. Improve adds the keywords your facts support, and only those.",
  },
]

const statuses = [
  {
    term: "confirmed",
    text: "Stated outright in what you gave it. Only these can be asserted, or meet a requirement on their own.",
  },
  {
    term: "inferred",
    text: "Read between the lines of your notes. Treated as unverified.",
  },
  { term: "stale", text: "Out of date. Treated as unverified." },
  {
    term: "conflict",
    text: "Contradicts a newer fact, such as a different start date for the same role. Both versions are named, and nothing is deleted.",
  },
]

const dataFlow = [
  {
    what: "Your resume, notes, seen jobs, and everything Provenfit writes",
    where: "Your local Postgres container",
  },
  {
    what: "Your resume and notes",
    where:
      "The AI provider you choose, for the model calls. Nowhere, with a local model.",
  },
  {
    what: "Embeddings",
    where: "Computed on your machine. No other AI provider sees anything.",
  },
  { what: "Your search keywords", where: "The job boards" },
  {
    what: "Your search keywords and country",
    where: "Your provider's web search, if you leave it on",
  },
]

const faq = [
  {
    q: "What does it cost?",
    a: "Provenfit is free and MIT licensed. You pay your AI provider for the calls you make, or nothing with a local model. Each step runs on one of three tiers: a fast model for most steps, a mid model for reading documents into facts, and the smart model for the fit review and the chat. On Anthropic, web search came to about $0.06 a search in testing, mostly the flat fee per search request. You can turn it off.",
  },
  {
    q: "Which AI models does it work with?",
    a: "Anthropic, OpenAI, and Google Gemini with a key, or any OpenAI-compatible endpoint such as OpenRouter, Ollama, or LM Studio. Embeddings always run on your machine. The quality bars were measured on Claude, so other models may score postings differently. Providers without built-in web search use the job boards only.",
  },
  {
    q: "Does it apply to jobs for me?",
    a: "No. It finds postings, reviews them, and drafts the letter and resume. You read them and send them yourself. Marking an application as applied adds a fact, so later reviews know where you already applied.",
  },
  {
    q: "Where does it find jobs?",
    a: "Five free public job board APIs, and web search when your provider has it (Anthropic, OpenAI, and Gemini do). Four of the boards list only remote jobs, and Arbeitnow leans toward Germany, so web search fills in around where you live. Ashby, Lever, and Greenhouse links are read through their public APIs. LinkedIn hides postings from scripts, so paste the text instead.",
  },
  {
    q: "Will it show jobs I cannot take?",
    a: "It reads your country and city from your resume and preferences, then leaves out postings that are on-site elsewhere or limited to other countries, regions, or time zones. A posting that only says Remote goes to the reranker, which reads it for hiring limits. You can turn the check off.",
  },
  {
    q: "What is the ATS score?",
    a: "There is no standard ATS score, because real systems differ. Provenfit counts what a keyword-matching ATS would look for and shows every part of the count. Each keyword carries the words from the posting it came from. Missing keywords are split into ones your facts support, which an honest edit could add, and real gaps.",
  },
  {
    q: "Can it search every day?",
    a: "Yes. Turn on Repeat daily, and Provenfit runs that search once a day while Docker is running. A daily run shows only postings you have not seen. Set up ntfy or the Windows notifier, and you get a phone or desktop notification once a day when it finds new matches.",
  },
  {
    q: "Is there a hosted version?",
    a: "No. Provenfit has one user and no accounts. It runs on your machine, next to your data.",
  },
]

type SectionProps = {
  id: string
  number: string
  title: string
  source: [label: string, href: string]
  children: React.ReactNode
}

function Section({
  id,
  number,
  title,
  source: [label, href],
  children,
}: SectionProps) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="grid grid-cols-1 lg:grid-cols-[11rem_minmax(0,1fr)]"
    >
      <div className="lg:border-ink/35 flex items-baseline gap-3 pt-16 font-mono text-xs lg:flex-col lg:gap-2 lg:border-r lg:pt-20 lg:pr-6">
        <span className="text-accent">{number}</span>
        <a
          href={href}
          className="decoration-rule-strong hover:text-ink text-muted underline underline-offset-4 transition-colors duration-150 hover:decoration-current"
        >
          {label}
        </a>
      </div>
      <div className="pt-4 pb-4 lg:pt-20 lg:pl-12">
        <h2
          id={`${id}-title`}
          className="max-w-[24ch] text-[2rem] leading-tight font-medium tracking-[-0.01em] text-balance sm:text-[2.5rem]"
        >
          {title}
        </h2>
        <div className="mt-6 max-w-[64ch] space-y-5">{children}</div>
      </div>
    </section>
  )
}

// The Provenfit mark: a check built from two pieces, the short arm's tenon seated in the long arm.
function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path
        d="M4.94 8.07 10.01 13.14 8.97 14.18 10.59 15.8 9.74 16.65 8.12 15.04 7.07 16.08 2 11.01Z"
        className="fill-accent"
      />
      <path
        d="M19.28 4.76 22 7.48 10.24 19.24 7.51 16.52 8.12 15.92 9.74 17.54 11.47 15.8 9.85 14.18Z"
        fill="currentColor"
      />
    </svg>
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
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6 lg:px-8">
        <a
          href="#top"
          className="flex items-center gap-2 text-xl font-semibold tracking-[-0.01em]"
        >
          <Mark className="size-7" />
          Provenfit
        </a>
        <nav
          aria-label="Main"
          className="flex items-center gap-6 text-[0.9375rem]"
        >
          <a
            href="#how"
            className="hover:text-ink hidden text-muted transition-colors duration-150 sm:inline"
          >
            How it works
          </a>
          <a
            href="#privacy"
            className="hover:text-ink hidden text-muted transition-colors duration-150 sm:inline"
          >
            Privacy
          </a>
          <a
            href="#faq"
            className="hover:text-ink hidden text-muted transition-colors duration-150 sm:inline"
          >
            FAQ
          </a>
          <a
            href={repoUrl}
            className="decoration-rule-strong font-medium underline underline-offset-4 transition-colors duration-150 hover:decoration-current"
          >
            GitHub
          </a>
        </nav>
      </header>

      <main id="top" className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-14 pt-8 pb-8 sm:pt-14 lg:grid-cols-[minmax(0,1fr)_26rem] lg:gap-16 lg:pt-20">
          <div>
            <p className="font-mono text-xs tracking-[0.06em] text-muted uppercase">
              Open source · Self-hosted · MIT
            </p>
            <h1 className="mt-5 max-w-[14ch] text-[2.75rem] leading-[1.02] font-medium tracking-[-0.02em] text-balance sm:text-6xl lg:text-[4.5rem]">
              A job search that shows its work.
            </h1>
            <p className="mt-7 max-w-[36rem] text-xl leading-normal">
              Provenfit searches live job boards, ranks every posting against
              your own career facts, and reviews the best ones requirement by
              requirement. Each requirement it marks as met cites the fact that
              meets it. So does every paragraph it writes.
            </p>
            <p className="mt-4 max-w-[36rem] text-muted">
              It runs on your machine with Docker. Your data stays in your own
              Postgres. You bring a key for Anthropic, OpenAI, or Gemini, or
              point it at a local model.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
              <a
                href={repoUrl}
                className="bg-ink text-paper inline-flex h-11 items-center rounded-md px-5 font-medium transition-colors duration-150 hover:bg-[color-mix(in_oklch,var(--ink)_85%,var(--paper))] active:translate-y-px"
              >
                View on GitHub
              </a>
              <a
                href="#how"
                className="decoration-rule-strong underline underline-offset-4 transition-colors duration-150 hover:decoration-current"
              >
                How a search runs
              </a>
            </div>

            <div className="bg-code text-code-ink mt-10 max-w-[36rem] overflow-hidden rounded-lg">
              <div className="border-code-ink/10 flex items-center justify-between border-b pl-3.5 sm:pl-4">
                <p className="text-code-ink/70 font-mono text-xs">
                  Run it locally
                </p>
                <CopyButton text={quickstart.join("\n")} />
              </div>
              <pre className="overflow-x-auto px-3.5 py-4 font-mono text-xs leading-relaxed sm:px-4 sm:text-[0.8125rem]">
                <code>
                  {quickstart.map((line) => (
                    <span
                      key={line}
                      className={`block ${line.startsWith("#") ? "text-code-ink/55" : ""}`}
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
            <p className="mt-3 max-w-[36rem] text-[0.9375rem] text-muted">
              Then open{" "}
              <span className="text-ink font-mono text-[0.8125rem]">
                localhost:7586
              </span>
              , upload your resume, and run a search.
            </p>
          </div>

          <div className="lg:pt-3">
            <ReviewCard />
          </div>
        </div>

        <Section
          id="how"
          number="01"
          title="How a search runs"
          source={[
            "How it works › Architecture",
            doc("how-it-works.md", "architecture"),
          ]}
        >
          <ol className="divide-rule border-rule divide-y border-y">
            {pipeline.map((step) => (
              <li
                key={step.name}
                className="grid gap-1 py-4 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-6"
              >
                <h3 className="font-medium">{step.name}</h3>
                <p className="text-muted">{step.text}</p>
              </li>
            ))}
          </ol>
        </Section>

        <Section
          id="facts"
          number="02"
          title="Your career, kept as single facts"
          source={[
            "How it works › A living knowledge base",
            doc("how-it-works.md", "a-living-knowledge-base"),
          ]}
        >
          <p>
            Upload a resume and any notes. Provenfit splits them into single
            facts: one role, one project, one skill group. Each fact keeps its
            source, a status, and a history of every change. The status decides
            what the reviewer and the writer may say.
          </p>
          <dl className="divide-rule border-rule divide-y border-y">
            {statuses.map((s) => (
              <div
                key={s.term}
                className="grid gap-1 py-3.5 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-6"
              >
                <dt className="font-mono text-sm">{s.term}</dt>
                <dd className="text-muted">{s.text}</dd>
              </div>
            ))}
          </dl>
          <p>
            To change something, tell the chat. It searches your facts first,
            then adds, updates, or retires them one at a time, and shows each
            edit with the text before and after and an Undo. A newer resume
            merges in. Nothing it leaves out is removed, because a resume
            tailored to one job omits things that are still true.
          </p>
        </Section>

        <Section
          id="grounded"
          number="03"
          title="What grounded means, and what it does not"
          source={[
            "How it works › What grounded means",
            doc("how-it-works.md", "what-grounded-does-and-does-not-mean"),
          ]}
        >
          <p>Two checks stand between the writer and your PDF.</p>
          <ol className="space-y-4">
            <li>
              <h3 className="inline font-medium">Mechanical checks. </h3>
              <span className="text-muted">
                Deterministic, and they always run. Every cited fact exists. No
                skill is invented. No role is dropped or made up. Roles the
                writer never saw keep your original bullets.
              </span>
            </li>
            <li>
              <h3 className="inline font-medium">The claim check. </h3>
              <span className="text-muted">
                A model splits every paragraph, the summary, and each rewritten
                bullet into single claims, and must name the fact behind each
                one. Unsupported claims get one targeted rewrite and a second
                check. Anything still unsupported shows on the application, with
                the reason.
              </span>
            </li>
          </ol>
          <p className="border-rule-strong border-l-2 pl-4">
            The claim check is only as good as the model behind it. In earlier
            testing with a weaker model, it caught &quot;routinely author and
            drive technical design initiatives&quot; and missed &quot;address
            systemic technical debt&quot;. Read each letter before you send it.
          </p>
        </Section>

        <Section
          id="privacy"
          number="04"
          title="Where your data goes"
          source={["README › Privacy", readme("privacy")]}
        >
          <p>
            Provenfit has no server of its own. It runs on your machine, and
            this is what leaves it.
          </p>
          <table className="border-rule w-full border-y text-left">
            <thead className="sr-only">
              <tr>
                <th scope="col">Data</th>
                <th scope="col">Where it goes</th>
              </tr>
            </thead>
            <tbody className="divide-rule divide-y">
              {dataFlow.map((row) => (
                <tr
                  key={row.what}
                  className="grid gap-1 py-3.5 align-top sm:table-row"
                >
                  <th
                    scope="row"
                    className="font-medium sm:w-1/2 sm:py-3.5 sm:pr-6"
                  >
                    {row.what}
                  </th>
                  <td className="text-muted sm:py-3.5">{row.where}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>

        <Section
          id="faq"
          number="05"
          title="Questions"
          source={["README › Good to know", readme("good-to-know")]}
        >
          <div className="divide-rule border-rule divide-y border-y">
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
                <p className="pb-5 text-muted">{item.a}</p>
              </details>
            ))}
          </div>
        </Section>

        <div
          aria-hidden="true"
          className="hidden lg:grid lg:grid-cols-[11rem_minmax(0,1fr)]"
        >
          <div className="border-ink/35 relative h-24 border-r">
            {/* The offsets put the tip of the long arm (20.64, 6.12 of 24) on the end of the rule. */}
            <Mark className="text-ink absolute top-[calc(100%-10.2px)] -right-[5.1px] size-10" />
          </div>
        </div>
      </main>

      <footer className="border-rule mx-auto mt-20 flex max-w-6xl flex-col gap-3 border-t px-4 py-8 text-[0.9375rem] text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:mt-12 lg:px-8">
        <p>Provenfit is open source under the MIT license.</p>
        <p className="flex gap-6">
          <a
            href={repoUrl}
            className="decoration-rule-strong hover:text-ink underline underline-offset-4 transition-colors duration-150 hover:decoration-current"
          >
            GitHub
          </a>
          <a
            href={readme("readme")}
            className="decoration-rule-strong hover:text-ink underline underline-offset-4 transition-colors duration-150 hover:decoration-current"
          >
            README
          </a>
        </p>
      </footer>
    </>
  )
}
