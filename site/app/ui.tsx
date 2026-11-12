import { getImageProps } from "next/image"
import Link from "next/link"
import { preload } from "react-dom"

import { CopyButton } from "./copy-button"
import { repoUrl } from "./site"

export const link =
  "underline decoration-line underline-offset-4 transition-[text-decoration-color] duration-150 hover:decoration-current"

// Headlines are plain sentences in the app's own face: semibold, tight, and balanced across lines.
export const h2 = "text-3xl leading-[1.1] font-semibold tracking-tight text-balance sm:text-[2.5rem]"

/** A floating pane, as every surface in the app is: white on the canvas, with one soft raised shadow. */
export const pane = "bg-pane rounded-pane shadow-raised"

/** A card inside a pane or on the canvas. */
export const card = "bg-pane rounded-card shadow-card"

/** The label of a row in a list of terms. */
export const term = "text-sm font-medium text-muted"

const button =
  "inline-flex h-12 items-center rounded-full px-6 font-medium transition-transform duration-150 active:scale-[0.97]"
export const primaryButton = `${button} bg-proof text-white`
export const secondaryButton = `${button} bg-sunk`

export const code = "rounded-md bg-sunk px-1.5 py-px font-mono text-[0.875em]"

/** Guide text: **bold** for the app's own labels, `code` for commands and file names. */
export function Rich({ text }: { text: string }) {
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
export function Snippet({
  lines,
  title = "Terminal",
}: {
  lines: string[]
  title?: string
}) {
  return (
    <div className="bg-code text-code-ink rounded-card overflow-hidden shadow-card">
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

type Size = { width: number; height: number }

/** A screenshot of the real app in the reader's color scheme, with an optional phone-sized one for narrow screens. */
export function Shot({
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
        className="shot rounded-card block h-auto w-full"
      />
    </picture>
  )
}

// The Provenfit mark, as in the app: the proof check on an evergreen tile.
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <rect width="24" height="24" rx="7" className="fill-proof" />
      <path
        d="M6.5 12.5l3.7 3.7L17.5 8.5"
        fill="none"
        stroke="#fff"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** A link with a #section is a plain anchor: the browser lands it below the sticky header, which the client router does not. Other links use the router. */
export function PageLink({
  href,
  ...props
}: React.ComponentProps<"a"> & { href: string }) {
  return href.includes("#") ? (
    <a href={href} {...props} />
  ) : (
    <Link href={href} {...props} />
  )
}

const navLink =
  "flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full px-2 transition-colors duration-150 hover:bg-sunk sm:px-3.5"

/** The site header, floating on the canvas like a pane. On the homepage its links jump to sections; elsewhere they lead back to them. */
export function SiteHeader({ page }: { page: "home" | "guide" }) {
  const home = page === "home" ? "" : "/"
  const nav = [
    { href: `${home}#how`, label: "How it works" },
    { href: page === "home" ? "#guide" : "/guide", label: "How to use" },
    { href: `${home}#install`, label: "Install" },
    { href: `${home}#faq`, label: "FAQ" },
  ]
  return (
    <>
      <a
        href="#main"
        className="sr-only z-30 rounded-full bg-proof px-4 py-2 font-medium text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-20 px-2.5 pt-2.5">
        <div
          className={`${pane} mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:h-16 sm:px-4`}
        >
          <PageLink
            href={page === "home" ? "#top" : "/"}
            className="flex min-h-11 shrink-0 items-center gap-2.5 px-1 text-lg font-semibold tracking-tight"
          >
            <Mark className="size-8" />
            <span className="max-sm:sr-only">Provenfit</span>
          </PageLink>
          <nav
            aria-label="Site"
            className="flex min-w-0 [scrollbar-width:none] items-center overflow-x-auto text-sm font-medium sm:text-[0.9375rem]"
          >
            {nav.map((item) => (
              <PageLink
                key={item.href}
                href={item.href}
                aria-current={item.href === "/guide" ? "page" : undefined}
                className={`${navLink} aria-[current=page]:bg-sunk`}
              >
                {item.label}
              </PageLink>
            ))}
            <a href={repoUrl} className={navLink}>
              GitHub
            </a>
          </nav>
        </div>
      </header>
    </>
  )
}

export function SiteFooter() {
  return (
    <footer className="mx-auto mt-24 flex max-w-6xl flex-col gap-3 px-4 py-8 text-[0.9375rem] text-muted sm:mt-32 sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <p className="flex items-center gap-2.5">
        <Mark className="size-5" />
        Free and open source under the MIT license.
      </p>
      <a href={repoUrl} className={link}>
        github.com/s0vers/provenfit
      </a>
    </footer>
  )
}
