import type { Metadata, Viewport } from "next"
import {
  Courier_Prime,
  Fira_Code,
  Geist_Mono,
  IBM_Plex_Mono,
  Inter,
  JetBrains_Mono,
} from "next/font/google"

import "./globals.css"
import { ThemeProvider } from "@/modules/shared-core/components/theme-provider"
import { GlobalZoomLock } from "@/modules/shared-core/components/global-zoom-lock"
import { cn } from "@/modules/shared-core/lib/utils"

const inter = Inter({ subsets: ["latin"], variable: "--font-sans" })
const fontMono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" })
const jetbrainsMono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains" })
const firaCode = Fira_Code({ subsets: ["latin"], variable: "--font-fira" })
const ibmPlexMono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-ibm" })
const courierPrime = Courier_Prime({ subsets: ["latin"], weight: ["400"], variable: "--font-courier" })

export const metadata: Metadata = {
  title: "OmniVision — Local Vision, Image & PDF Studio",
  description: "OmniVision is a local-first studio for image processing, computer vision, document scanning, and PDF tools.",
  icons: {
    icon: "/icon.svg",
  },
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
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
      className={cn(
        "antialiased font-sans",
        inter.variable,
        fontMono.variable,
        jetbrainsMono.variable,
        firaCode.variable,
        ibmPlexMono.variable,
        courierPrime.variable,
      )}
    >
      <body className="h-screen w-screen overflow-hidden bg-background text-foreground">
        <GlobalZoomLock />
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  )
}
