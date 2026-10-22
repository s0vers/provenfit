import type { Metadata } from "next"
import { Archivo, JetBrains_Mono } from "next/font/google"

import "./globals.css"
import { AppSidebar } from "@/components/app-sidebar"
import { ThemeProvider } from "@/components/theme-provider"
import { ThemeToggle } from "@/components/theme-toggle"
import { Separator } from "@/components/ui/separator"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { Toaster } from "@/components/ui/toast"
import { TooltipProvider } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

const archivo = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-archivo",
})
const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
})

export const metadata: Metadata = {
  title: { default: "Provenfit", template: "%s · Provenfit" },
  description:
    "Provenfit reads your resume, finds open jobs you truly fit, and writes a cover letter and tailored resume for each, with every claim traced back to your own experience.",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn("antialiased", archivo.variable, jetbrains.variable)}
    >
      <body>
        <ThemeProvider>
          <TooltipProvider>
            <Toaster>
              <SidebarProvider>
                <AppSidebar />
                <SidebarInset className="min-w-0">
                  <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-4">
                    <SidebarTrigger className="-ml-1" />
                    <Separator
                      orientation="vertical"
                      className="mr-1 data-vertical:h-4 data-vertical:self-center"
                    />
                    <span className="truncate text-sm text-muted-foreground">
                      Jobs you truly fit, with the receipts
                    </span>
                    <div className="ml-auto">
                      <ThemeToggle />
                    </div>
                  </header>
                  <main className="mx-auto flex w-full max-w-6xl min-w-0 flex-1 flex-col gap-6 p-4 md:p-8">
                    {children}
                  </main>
                </SidebarInset>
              </SidebarProvider>
            </Toaster>
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
