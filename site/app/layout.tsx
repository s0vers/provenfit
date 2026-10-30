import type { Metadata, Viewport } from "next"
import { Archivo, JetBrains_Mono } from "next/font/google"
import { description, siteUrl, title } from "./site"
import "./globals.css"

// The app's own faces: Archivo for reading, JetBrains Mono for the lowercase display headlines.
const archivo = Archivo({ subsets: ["latin"], variable: "--font-archivo" })
const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "800"],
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
  alternates: { canonical: "/", types: { "text/markdown": "/guide.md" } },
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
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#121418" },
  ],
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className={`${archivo.variable} ${jetbrains.variable}`}>
      <body className="text-[1.0625rem] leading-relaxed">{children}</body>
    </html>
  )
}
