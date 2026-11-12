import type { ReactNode } from "react"

// One stroke style for every icon, drawn on a 20-unit grid as in the mockup.
function Icon({ children, className = "size-5" }: { children: ReactNode; className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

type Props = { className?: string }

/** The Provenfit logo: a check built from two pieces, the short arm's tenon seated in the long arm. */
export const Logo = ({ className }: Props) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      d="M4.94 8.07 10.01 13.14 8.97 14.18 10.59 15.8 9.74 16.65 8.12 15.04 7.07 16.08 2 11.01Z"
      className="fill-logo"
    />
    <path
      d="M19.28 4.76 22 7.48 10.24 19.24 7.51 16.52 8.12 15.92 9.74 17.54 11.47 15.8 9.85 14.18Z"
      className="fill-foreground"
    />
  </svg>
)

export const CheckIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M4.5 10.5l3.8 3.8L15.5 6.5" strokeWidth="2.2" />
  </Icon>
)

export const ChatIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M3.5 4.5h13v9.5H9l-3.5 3v-3h-2z" />
  </Icon>
)

export const ProfileIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="10" cy="7" r="3.2" />
    <path d="M3.800 17c.600-3.200 3.100-5 6.200-5s5.600 1.800 6.200 5" />
  </Icon>
)

export const SearchesIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="9" cy="9" r="5.200" />
    <path d="M13 13l3.700 3.700" />
  </Icon>
)

export const ApplicationsIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="4.500" y="2.500" width="11" height="15" rx="2.500" />
    <path d="M7.500 7h5M7.500 10h5M7.500 13h3" />
  </Icon>
)

export const MemoryIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M10 2.500l2 5.500 5.500 2-5.500 2-2 5.500-2-5.500-5.500-2 5.500-2z" />
  </Icon>
)

export const SettingsIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="10" cy="10" r="2.7" />
    <path d="M10 2.5v2.200M10 15.300v2.200M2.5 10h2.200M15.300 10h2.200M4.700 4.700l1.600 1.600M13.700 13.700l1.600 1.600M4.700 15.300l1.600-1.600M13.700 6.300l1.600-1.600" />
  </Icon>
)

export const AttachIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M13.5 9.500l-4.200 4.200a2.300 2.300 0 01-3.300-3.300l5.300-5.300a3.500 3.500 0 015 5l-5.500 5.500" />
  </Icon>
)

export const SendIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M10 15.500V4.500M5.500 9L10 4.500 14.500 9" />
  </Icon>
)

export const StopIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="5.500" y="5.500" width="9" height="9" rx="2" fill="currentColor" />
  </Icon>
)
