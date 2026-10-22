import type { Metadata, Viewport } from "next"
import { IBM_Plex_Mono, Newsreader } from "next/font/google"
import { description, siteUrl, title } from "./site"
import "./globals.css"

const newsreader = Newsreader({
  subsets: ["latin"],
  axes: ["opsz"],
  variable: "--font-newsreader",
})
const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-plex-mono",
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
    { media: "(prefers-color-scheme: light)", color: "#f8f5ef" },
    { media: "(prefers-color-scheme: dark)", color: "#1a1714" },
  ],
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className={`${newsreader.variable} ${plexMono.variable}`}>
      <body className="font-serif text-[1.0625rem] leading-relaxed">
        {children}
      </body>
    </html>
  )
}
