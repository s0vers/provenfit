"use client"

import {
  FileDownIcon,
  FilePlus2Icon,
  LinkIcon,
  MailIcon,
  MapPinIcon,
  PhoneIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { formatDate } from "@/lib/format"
import { linkHref } from "@/lib/links"
import type { KnowledgeBaseView } from "@/lib/views"

/**
 * Who this page is about, and the two things people leave it with: a resume or a CV. Everything else on
 * the page refines what these downloads print.
 */
export function IdentityHeader({
  kb,
  review,
  onAddSource,
}: {
  kb: KnowledgeBaseView
  review: number
  onAddSource: () => void
}) {
  const { profile } = kb
  const contact = [
    profile.location && { icon: MapPinIcon, label: profile.location },
    profile.email && {
      icon: MailIcon,
      label: profile.email,
      href: `mailto:${profile.email}`,
    },
    profile.phone && {
      icon: PhoneIcon,
      label: profile.phone,
      href: `tel:${profile.phone.replace(/[^\d+]/g, "")}`,
    },
    ...profile.links.flatMap((l) => {
      const href = linkHref(l.url)
      return href ? [{ icon: LinkIcon, label: l.label || l.url, href }] : []
    }),
  ].filter(
    (c): c is { icon: typeof MapPinIcon; label: string; href?: string } =>
      Boolean(c)
  )

  return (
    <header className="flex flex-col gap-6">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex min-w-0 flex-col gap-3">
          <p className="text-xs font-medium tracking-[0.14em] text-muted-foreground uppercase">
            User information
          </p>
          <h1 className="font-display text-[length:calc(var(--display-scale)*2.75rem)] leading-none text-balance">
            <span className="display-mark">{profile.name}</span>
          </h1>
          <p className="text-lg text-pretty">{profile.headline}</p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
            {contact.map(({ icon: Icon, label, href }) => (
              <li key={label} className="flex items-center gap-1.5">
                <Icon className="size-3.5 shrink-0" aria-hidden />
                {href ? (
                  <a
                    href={href}
                    target={href.startsWith("http") ? "_blank" : undefined}
                    rel="noreferrer"
                    className="underline-offset-2 hover:text-foreground hover:underline"
                  >
                    {label}
                  </a>
                ) : (
                  label
                )}
              </li>
            ))}
          </ul>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button
            variant="signal"
            size="lg"
            nativeButton={false}
            render={<a href="/api/profile/resume.pdf" download />}
          >
            <FileDownIcon data-icon="inline-start" />
            Resume
          </Button>
          <Button
            variant="outline"
            size="lg"
            nativeButton={false}
            render={<a href="/api/profile/cv.pdf" download />}
          >
            <FileDownIcon data-icon="inline-start" />
            Full CV
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-y py-2.5 text-sm">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
          <span className="tabular-nums">{kb.chunks.length} facts</span>
          <span aria-hidden className="size-1 rounded-full bg-border" />
          <span>Updated {formatDate(kb.builtAt)}</span>
          <span aria-hidden className="size-1 rounded-full bg-border" />
          {review > 0 ? (
            <a
              href="#review"
              className="flex items-center gap-1.5 font-medium text-foreground underline-offset-2 hover:underline"
            >
              <span
                className="size-2 rounded-full bg-destructive"
                aria-hidden
              />
              {review} {review === 1 ? "needs" : "need"} your review
            </a>
          ) : (
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-signal-ink" aria-hidden />
              Everything confirmed
            </span>
          )}
        </p>
        <Button variant="ghost" size="sm" onClick={onAddSource}>
          <FilePlus2Icon data-icon="inline-start" />
          Add a resume or notes
        </Button>
      </div>
    </header>
  )
}
