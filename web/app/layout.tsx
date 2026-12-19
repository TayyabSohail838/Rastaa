import type { Metadata, Viewport } from 'next'
import { Archivo_Black, Geist_Mono, Inter } from 'next/font/google'
import './globals.css'

const display = Archivo_Black({ weight: '400', subsets: ['latin'], variable: '--f-display' })
const body = Inter({ subsets: ['latin'], variable: '--f-body' })
const mono = Geist_Mono({ subsets: ['latin'], variable: '--f-mono' })

export const metadata: Metadata = {
  title: 'Rastaa: ride with people going your way',
  description: 'Rastaa connects people going the same way, so nobody has to travel alone.',
}
export const viewport: Viewport = { themeColor: '#ffffff' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} ${mono.variable}`}>
      {/* Browser extensions such as ColorZilla add attributes to <body> before React starts. */}
      <body suppressHydrationWarning>{children}</body>
    </html>
  )
}
