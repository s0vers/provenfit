"use client"

import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react"
import { ThemeProvider as NextThemes, useTheme } from "next-themes"
import { useSyncExternalStore, type ReactNode } from "react"

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"

/**
 * Light, dark, or whatever the computer is set to. The choice is kept in the browser and applied before the
 * first paint, so a page never flashes the wrong theme.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <NextThemes attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      {children}
    </NextThemes>
  )
}

const choices = [
  { value: "system", label: "System", icon: MonitorIcon },
  { value: "light", label: "Light", icon: SunIcon },
  { value: "dark", label: "Dark", icon: MoonIcon },
] as const

const never = () => () => {}

export function ThemeChoice() {
  const { theme, setTheme } = useTheme()
  // The choice lives in the browser, so the server cannot know it. Nothing is marked until the page is live.
  const live = useSyncExternalStore(
    never,
    () => true,
    () => false,
  )
  return (
    <ToggleGroup
      aria-label="Appearance"
      variant="outline"
      value={live && theme ? [theme] : []}
      onValueChange={([chosen]) => chosen && setTheme(chosen)}
    >
      {choices.map(({ value, label, icon: Icon }) => (
        <ToggleGroupItem key={value} value={value}>
          <Icon data-icon="inline-start" />
          {label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
