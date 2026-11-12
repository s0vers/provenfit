import type { Metadata, Viewport } from "next"
import { Instrument_Sans, JetBrains_Mono } from "next/font/google"
import { description, siteUrl, title } from "./site"
import "./globals.css"

// The app's own face, Instrument Sans, and JetBrains Mono for commands and file names only.
const instrumentSans = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-instrument-sans",
})
const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-jetbrains",
})

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title,
  description,
  applicationName: "Provenfit",
  keywords: [
    "job search",
    "self-hosted",
    "open source",
    "resume",
    "cover letter",
    "ATS",
    "Claude",
    "OpenAI",
    "Gemini",
    "Ollama",
    "pgvector",
    "Docker",
  ],
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "/",
    siteName: "Provenfit",
    title,
    description,
    locale: "en_US",
  },
  twitter: { card: "summary_large_image", title, description },
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f1f0ec" },
    { media: "(prefers-color-scheme: dark)", color: "#171a19" },
  ],
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className={`${instrumentSans.variable} ${jetbrains.variable}`}>
      <body className="text-[1.0625rem] leading-relaxed">{children}</body>
    </html>
  )
}
