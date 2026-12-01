import type { Metadata } from "next"
import type React from "react"
import { AppSidebar } from "@/components/app-sidebar"
import { ThemeProvider } from "@/components/theme-provider"
import { QueryProvider } from "@/components/query-provider"
import { APP_TITLE, LOGO_SRC } from "@/lib/constants"
import { getCompany } from "@/lib/tenant"
import "./globals.css"
import { HealthBanner } from "@/components/health-banner"

export const dynamic = "force-dynamic"

export async function generateMetadata(): Promise<Metadata> {
  const company = await getCompany().catch(() => null)
  return {
    title: company ? `${company.companyName} — ${APP_TITLE}` : APP_TITLE,
    description: "Scheduling, CRM, price book, and invoicing for field-service businesses.",
    icons: { icon: LOGO_SRC },
  }
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const company = await getCompany().catch(() => null)
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased">
        <ThemeProvider>
          <QueryProvider>
            <div className="flex min-h-screen">
              <AppSidebar companyName={company?.companyName ?? null} />
              <div className="flex-1 min-w-0">
                <HealthBanner />
                {children}
              </div>
            </div>
          </QueryProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
