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
import { ThemeProvider } from "@/components/theme-provider"
import { cn } from "@/lib/utils"

const inter = Inter({ subsets: ["latin"], variable: "--font-sans" })
const fontMono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" })
const jetbrainsMono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains" })
const firaCode = Fira_Code({ subsets: ["latin"], variable: "--font-fira" })
const ibmPlexMono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-ibm" })
const courierPrime = Courier_Prime({ subsets: ["latin"], weight: ["400"], variable: "--font-courier" })

export const metadata: Metadata = {
  title: "PixelGlyph — Client-Side ASCII & Braille Studio",
  description: "Convert images into ASCII and Braille art in your browser, with live editing and export.",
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
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  )
}
