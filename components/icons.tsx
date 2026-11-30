import type { ReactNode } from "react"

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

export const JobsIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="3" y="6" width="14" height="10.500" rx="2.500" />
    <path d="M7.500 6V4.800c0-.700.500-1.300 1.300-1.300h2.400c.700 0 1.300.600 1.300 1.300V6M3 10.500h14" />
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
    <g transform="scale(0.8333)" strokeWidth="1.8">
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </g>
  </Icon>
)
