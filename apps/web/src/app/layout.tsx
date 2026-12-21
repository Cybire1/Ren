import type { Metadata, Viewport } from 'next'
import { Geist } from 'next/font/google'
import { chainName, onTempo } from '@/lib/chain'
import { BAR, THEME_SCRIPT } from '@/lib/theme'
import './globals.css'
import '../styles/app.css'
import '../styles/auth.css'
import '../styles/stalls.css'
import '../styles/wallet.css'
import '../styles/wallet-home.css'
import '../styles/wallet-slab.css'

/** Ren's type: Geist, served from this site (next/font), so no page waits on a font CDN. */
const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' })

const DESCRIPTION = `Your dollars, anywhere, in seconds. A wallet that opens with a passkey, with your shop inside it. On ${chainName}.`

/** Where this site lives, for absolute preview-card links: PUBLIC_URL, else each chain's address. */
const SITE = process.env.PUBLIC_URL ?? (onTempo ? 'https://renpay.app' : 'https://mykova.app')

/** The preview card (app/opengraph-image.png): Reni flying a paper plane from a shop, on Ren's mint. */
export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: 'Ren', template: '%s · Ren' },
  description: DESCRIPTION,
  openGraph: {
    siteName: 'Ren',
    type: 'website',
    title: 'Ren · Tap. Paid. Anywhere.',
    description: DESCRIPTION,
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Ren · Tap. Paid. Anywhere.',
    description: DESCRIPTION,
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: BAR.light,
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The theme script sets data-theme on <html> before React does, by design.
    <html lang="en" className={geist.variable} suppressHydrationWarning>
      <head>
        {/* The wallet's theme, set before the first paint so a dark page never flashes light
            (lib/theme.ts). */}
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: our own constant script, no user input
          dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }}
        />
      </head>
      <body>{children}</body>
    </html>
  )
}
