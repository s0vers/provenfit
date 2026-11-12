import type { Metadata } from "next"
import { Instrument_Sans } from "next/font/google"

import { ThemeProvider } from "@/components/theme"
import { TooltipProvider } from "@/components/ui/tooltip"

import "./globals.css"

const instrumentSans = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-instrument-sans",
})

export const metadata: Metadata = { title: "Provenfit" }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The theme is set on this element before React starts, which React would otherwise report as a mismatch.
    <html lang="en" className={instrumentSans.variable} suppressHydrationWarning>
      <body>
        <ThemeProvider>
          <TooltipProvider delay={400}>{children}</TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
