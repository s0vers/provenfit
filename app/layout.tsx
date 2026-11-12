import type { Metadata } from "next"
import { Instrument_Sans } from "next/font/google"

import "./globals.css"

const instrumentSans = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-instrument-sans",
})

export const metadata: Metadata = { title: "Provenfit" }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={instrumentSans.variable}>
      <body className="bg-canvas font-sans text-ink antialiased">{children}</body>
    </html>
  )
}
