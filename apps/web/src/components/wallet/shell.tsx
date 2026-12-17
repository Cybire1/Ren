'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Art, Brand, Icon, type IconName, Wordmark } from '@/components/brand'
import { chainName } from '@/lib/chain'
import { formatUsd, toBase } from '@/lib/wallet/money'
import { isTempoAccount, PASSKEY_ONLY, useWallet } from './provider'
import { Avatar } from './ui'
import { Welcome } from './welcome'

/**
 * The Kova app on the web: your wallet, with your shop as one of its features. The Shop card on
 * Home opens shop mode, and shop mode's "Wallet" brings you back. The dock is the app's, Pay in
 * the middle.
 */
export function WalletShell({ children }: { children: React.ReactNode }) {
  const { status, profile } = useWallet()
  const path = usePathname()
  const passkeyOnly =
    isTempoAccount(profile) && PASSKEY_ROUTES.some((r) => path === r || path.startsWith(`${r}/`))

  return (
    <div className="w-app">
      <header className="w-top">
        <Brand href="/wallet" />
      </header>

      <main className="w-main">
        {status === 'loading' ? (
          <div className="w-loading" aria-busy="true" />
        ) : status === 'none' ? (
          <Welcome forShop={path.startsWith('/wallet/shop')} />
        ) : passkeyOnly ? (
          <PasskeyOnly />
        ) : (
          children
        )}
      </main>

      {status === 'ready' ? <Dock path={path} /> : null}
    </div>
  )
}

/**
 * What only a Ren wallet with its own passkey does: a Tempo Account sees PasskeyOnly there. Backup
 * says itself how a Tempo Account is recovered (components/wallet/backup.tsx).
 */
const PASSKEY_ROUTES = [
  '/wallet/keys',
  '/wallet/shared',
  '/wallet/private',
  '/wallet/card',
  '/wallet/cash-out',
  '/wallet/other',
  '/wallet/shop',
  '/wallet/accept',
]

/** A Tempo Account on a passkey feature: what it is for, and the way back. */
function PasskeyOnly() {
  return (
    <div className="w-screen">
      <section className="w-passkey-only">
        <span className="w-keys-icon">
          <Icon name="face" size={20} />
        </span>
        <h1>This one needs a Ren passkey</h1>
        <p>{PASSKEY_ONLY}</p>
        <p className="w-fine">
          To use it, forget your Tempo account on this browser under Me, then choose{' '}
          <em>Create my wallet</em>. Your Tempo account keeps its money either way.
        </p>
        <Link href="/wallet" className="pill pill-block" data-tone="coral">
          <span className="pill-label">Back to Home</span>
          <span className="pill-cap">
            <Icon name="home" size={18} />
          </span>
        </Link>
      </section>
    </div>
  )
}

type Tab = { href: string; label: string; icon: IconName; exact?: boolean }

const before: Tab[] = [
  { href: '/wallet', label: 'Home', icon: 'home', exact: true },
  { href: '/wallet/activity', label: 'Activity', icon: 'list' },
]
const after: Tab[] = [
  { href: '/wallet/send', label: 'People', icon: 'user' },
  { href: '/wallet/profile', label: 'Me', icon: 'face' },
]

function Dock({ path }: { path: string }) {
  const on = (t: Tab) => (t.exact ? path === t.href : path.startsWith(t.href))
  const tab = (t: Tab) => (
    <Link
      key={t.href}
      href={t.href}
      className={`w-dock-tab${on(t) ? ' w-dock-on' : ''}`}
      aria-current={on(t) ? 'page' : undefined}
    >
      <Icon name={t.icon} size={22} />
      <span>{t.label}</span>
    </Link>
  )
  return (
    <nav className="w-dock" aria-label="Ren">
      <DockBrand href="/wallet" />
      {before.map(tab)}
      <Link
        href="/wallet/pay"
        className={`w-dock-pay${path.startsWith('/wallet/pay') ? ' w-dock-on' : ''}`}
        aria-label="Pay. Scan a code or paste a link"
      >
        <Icon name="scan" size={22} />
        <span>Pay</span>
      </Link>
      {after.map(tab)}
      <DockFoot />
    </nav>
  )
}

/** On a desk, the sidebar ends with your shop's day and who you are. */
function DockFoot() {
  const { profile, shop, knownShop, network } = useWallet()
  if (!profile) return null
  // A shop is opened with a Ren passkey (PASSKEY_ROUTES), so a Tempo account sees only itself here.
  const shopCard = !isTempoAccount(profile) || shop
  const name = shop?.name ?? knownShop
  const today = shop?.today
  const line = shop
    ? today && today.count > 0
      ? `${formatUsd(toBase(today.total))} today`
      : 'No sales yet today'
    : name
      ? 'Your passkey signs you in'
      : 'Take payments into this wallet'
  return (
    <div className="w-dock-foot">
      {shopCard ? (
        <Link
          href={shop ? '/dashboard' : name ? '/wallet/shop?go=signin' : '/wallet/shop?go=open'}
          className="w-dock-shop"
        >
          <Art name="badge-shop" size={38} />
          <span>
            <strong>{name ?? 'Open a shop'}</strong>
            <small>{line}</small>
          </span>
          <Icon name="chevron" size={16} />
        </Link>
      ) : null}
      <Link href="/wallet/profile" className="w-dock-me">
        <Avatar name={profile.name} id={profile.address} size={34} />
        <span>
          <strong>{profile.name ? profile.name.split(' ')[0] : 'You'}</strong>
          <small>
            {chainName} {network === 'testnet' ? 'testnet' : ''}
          </small>
        </span>
      </Link>
    </div>
  )
}

/** On a desk the dock stands up as a sidebar, and carries the brand at its head. */
export function DockBrand({ href }: { href: string }) {
  return (
    <Link href={href} className="w-dock-brand" aria-label="Ren home">
      <Wordmark height={32} ink="#fff" shadow="#050f1f" />
    </Link>
  )
}
