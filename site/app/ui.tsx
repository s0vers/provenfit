import { getImageProps } from "next/image"
import Link from "next/link"
import { preload } from "react-dom"

import { CopyButton } from "./copy-button"
import { repoUrl } from "./site"

export const link =
  "underline decoration-rule underline-offset-4 transition-[text-decoration-color] duration-150 hover:decoration-current"

export const h2 = "display text-[2.25rem] sm:text-5xl"

export const code = "rounded bg-wash px-1 py-px font-mono text-[0.875em]"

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
        className="shot block h-auto w-full rounded-xl"
      />
    </picture>
  )
}

// The Provenfit mark: a check built from two pieces, the short arm's tenon seated in the long arm.
export function Mark({ className }: { className?: string }) {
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
  "flex min-h-11 min-w-11 shrink-0 items-center justify-center px-1.5 sm:px-3"

/** The sticky site header. On the homepage its links jump to sections; elsewhere they lead back to them. */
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
        className="sr-only z-30 rounded-md bg-signal px-4 py-2 font-medium text-signal-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <header className="bg-paper border-rule sticky top-0 z-20 border-b">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-4 sm:h-16 sm:px-6">
          <PageLink
            href={page === "home" ? "#top" : "/"}
            className="-ml-1 flex min-h-11 shrink-0 items-center gap-2 px-1 text-lg font-semibold"
          >
            <Mark className="size-6" />
            <span className="max-sm:sr-only">Provenfit</span>
          </PageLink>
          <nav
            aria-label="Site"
            className="-mr-1.5 flex min-w-0 [scrollbar-width:none] items-center overflow-x-auto text-sm sm:-mr-3 sm:text-[0.9375rem]"
          >
            {nav.map((item) => (
              <PageLink
                key={item.href}
                href={item.href}
                aria-current={item.href === "/guide" ? "page" : undefined}
                className={`${navLink} ${link} aria-[current=page]:decoration-current`}
              >
                {item.label}
              </PageLink>
            ))}
            <a href={repoUrl} className={`${navLink} ${link}`}>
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
    <footer className="border-rule mx-auto mt-24 flex max-w-6xl flex-col gap-3 border-t px-4 py-8 text-[0.9375rem] text-muted sm:mt-32 sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <p className="flex items-center gap-2">
        <Mark className="text-ink size-4" />
        Free and open source under the MIT license.
      </p>
      <a href={repoUrl} className={link}>
        github.com/s0vers/provenfit
      </a>
    </footer>
  )
}
