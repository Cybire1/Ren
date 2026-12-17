'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { Icon } from '@/components/brand'
import { chainName, homeSite, onTempo } from '@/lib/chain'
import { personLink } from '@/lib/wallet/links'
import {
  currencyInfo,
  type DisplayCurrency,
  displayCurrencies,
  formatUsd,
  rateLabel,
} from '@/lib/wallet/money'
import { SESSION_LIMIT, TAP_LIMIT, useSessionState } from '@/lib/wallet/session'
import { ScreenHead } from './activity'
import { short, useWallet } from './provider'
import { CopyButton, QR } from './ui'

/** "$50", for limits that are always whole dollars. */
const whole = (base: bigint) => formatUsd(base).replace(/\.00$/, '')

/** You, as the app's Profile shows you: your pass, your money's currency, your keys, your shop. */
export function Profile() {
  const {
    profile,
    activity,
    contacts,
    network,
    rates,
    liveRates,
    setCurrency,
    lock,
    signOut,
    account,
  } = useWallet()
  const session = useSessionState()
  const router = useRouter()
  const [origin, setOrigin] = useState(homeSite)
  const [forgetting, setForgetting] = useState(false)
  useEffect(() => setOrigin(window.location.origin), [])
  if (!profile) return null
  // A Tempo Account (Sign in with Tempo): Tempo holds its keys, so the passkey features stay off.
  const ren = profile.via !== 'tempo'

  const payments = activity.filter((e) => e.kind === 'paid' || e.kind === 'sent').length
  const moved = activity.reduce((sum, e) => sum + BigInt(e.amount), 0n)
  const mins = Math.floor(session.msLeft / 60_000)
  const secs = Math.floor((session.msLeft % 60_000) / 1000)
    .toString()
    .padStart(2, '0')

  return (
    <div className="w-screen">
      <ScreenHead title="You" />

      <section className="w-pass">
        <div className="w-pass-text">
          <strong>{profile.name || 'Your wallet'}</strong>
          <span>
            Member since{' '}
            {new Date(profile.createdAt).toLocaleDateString([], {
              month: 'short',
              year: 'numeric',
            })}
          </span>
          <small className="w-pass-label">
            Your address on {chainName} <em>{network === 'testnet' ? 'Testnet' : 'Mainnet'}</em>
          </small>
          <code>{short(profile.address)}</code>
          <CopyButton text={profile.address} className="w-copy w-copy-ink" />
        </div>
        <Link href="/wallet/receive" className="w-pass-qr" aria-label="Show my code">
          <QR
            value={personLink(origin, {
              address: profile.address,
              name: profile.name,
              currency: profile.currency,
            })}
            size={104}
            label="Your Ren code"
          />
        </Link>
      </section>

      <div className="w-stats">
        <span>
          <strong>{payments}</strong> {payments === 1 ? 'Payment' : 'Payments'}
        </span>
        <span>
          <strong>{contacts.length}</strong> {contacts.length === 1 ? 'Person' : 'People'}
        </span>
        <span>
          <strong>{formatUsd(moved)}</strong> Moved
        </span>
      </div>

      {/* One Cash out, as on Home: your accounts, or a new one starting with your own country
          (components/wallet/cash-out-world.tsx); Nigeria goes to naira (components/wallet/naira.tsx). */}
      {onTempo && ren ? (
        <Link href="/wallet/cash-out" className="w-add-chain">
          <span>
            <strong>Cash out</strong>
            <small>To your bank or mobile money</small>
          </span>
          <Icon name="out" size={18} />
        </Link>
      ) : null}

      {/* Shared wallets on Tempo (components/wallet/shared.tsx): any two of three approve. */}
      {onTempo && ren ? (
        <Link href="/wallet/shared" className="w-add-chain">
          <span>
            <strong>Shared wallets</strong>
            <small>One wallet, a few of you. Any two of three approve</small>
          </span>
          <Icon name="user" size={18} />
        </Link>
      ) : null}

      {/* A backup signer on Tempo (components/wallet/backup.tsx): lose the phone, keep the wallet. */}
      {onTempo && ren ? (
        <Link href="/wallet/backup" className="w-add-chain">
          <span>
            <strong>Backup</strong>
            <small>
              {account?.config
                ? `${account.signers.length} keys, either one approves`
                : 'Lose your phone, keep your wallet'}
            </small>
          </span>
          <Icon name={account?.config ? 'check' : 'shield'} size={18} />
        </Link>
      ) : null}

      {/* The dollar card (components/wallet/dollar-card.tsx). */}
      {onTempo && ren ? (
        <Link href="/wallet/card" className="w-add-chain">
          <span>
            <strong>Dollar card</strong>
            <small>A card number that works anywhere online</small>
          </span>
          <Icon name="card" size={18} />
        </Link>
      ) : null}

      {/* Mainnet only: on testnet there's nothing real to cash out. Ramp pays out AUSD on Monad. */}
      {network === 'mainnet' && !onTempo ? (
        <Link href="/wallet/cash-out" className="w-add-chain">
          <span>
            <strong>Cash out</strong>
            <small>To your bank or card, with Ramp Network</small>
          </span>
          <Icon name="out" size={18} />
        </Link>
      ) : null}

      <section className="w-money">
        <div>
          <small>Your money shows in</small>
          <strong>
            {currencyInfo[profile.currency].symbol} {currencyInfo[profile.currency].name}
          </strong>
          <span>
            {profile.currency === 'USD'
              ? 'Dollars, just as they are.'
              : `$1 = ${currencyInfo[profile.currency].symbol}${rates[profile.currency].toLocaleString('en-US', { maximumFractionDigits: 3 })}, ${rateLabel(liveRates)}`}
          </span>
        </div>
        <label className="w-money-change">
          <span className="sr-only">Show my money in</span>
          <select
            value={profile.currency}
            onChange={(e) => setCurrency(e.target.value as DisplayCurrency)}
          >
            {displayCurrencies.map((code) => (
              <option key={code} value={code}>
                {currencyInfo[code].symbol} {currencyInfo[code].name}
              </option>
            ))}
          </select>
          Change
        </label>
      </section>

      {ren ? null : (
        <section className="w-keys">
          <div className="w-keys-head">
            <span className="w-keys-icon">
              <Icon name="bolt" size={20} />
            </span>
            <span>
              <strong>Your Tempo account</strong>
              <small>{profile.email || 'Signed in with Tempo'}</small>
            </span>
          </div>
          <div className="w-rules">
            <span>$50 a day without asking</span>
            <span>More asks in Tempo</span>
            <span>30 days, then sign in again</span>
          </div>
          <p className="w-fine">
            Tempo keeps your account’s keys, and only you can withdraw. This browser keeps one key
            that Tempo limits to $50 a day, and Ren pays the network fee. Shared wallets, Backup and
            the dollar card need a Ren wallet with its own passkey.
          </p>
          <a
            className="w-add-chain"
            href="https://wallet.tempo.xyz"
            target="_blank"
            rel="noreferrer"
          >
            <span>
              <strong>Open Tempo Wallet</strong>
              <small>See or remove what Ren can spend</small>
            </span>
            <Icon name="external" size={18} />
          </a>
        </section>
      )}

      {/* Only a Ren wallet has a passkey session: a Tempo Account approves in Tempo. */}
      {ren ? (
        <section className="w-keys">
          <div className="w-keys-head">
            <span className="w-keys-icon">
              <Icon name="face" size={20} />
            </span>
            <span>
              <strong>Your passkey</strong>
              <small>The same one as the Ren app. It opens this wallet on any device.</small>
            </span>
          </div>
          <div className={`w-session${session.open ? ' w-session-open' : ''}`}>
            <span>
              <strong>{session.open ? `Open for ${mins}:${secs}` : 'Locked'}</strong>
              <small>
                {session.open
                  ? `Pays up to ${formatUsd(session.canApprove)} without your passkey`
                  : 'Your next payment asks for your passkey'}
              </small>
            </span>
            {session.open ? (
              <button type="button" className="mini mini-ink" onClick={lock}>
                <Icon name="lock" size={14} /> Lock
              </button>
            ) : null}
          </div>
          <div className="w-rules">
            <span>{whole(TAP_LIMIT)} a tap</span>
            <span>{whole(SESSION_LIMIT)} a session</span>
            <span>3 quiet minutes</span>
          </div>
          <p className="w-fine">
            Your name and the people you pay are sealed with your passkey. Ren stores them and can’t
            read them.
          </p>
        </section>
      ) : null}

      {forgetting ? (
        <div className="w-forget">
          {ren ? (
            <p>
              This browser forgets your wallet. Your money stays on {chainName}, and your passkey
              opens it again here or in the Ren app: choose <em>Open my Ren wallet</em>.
            </p>
          ) : (
            <p>
              Ren signs out of your Tempo account on this browser. Your money stays in it: choose{' '}
              <em>Sign in with Tempo</em> to come back.
            </p>
          )}
          <div className="w-forget-actions">
            <button type="button" className="mini" onClick={() => setForgetting(false)}>
              Keep it
            </button>
            <button
              type="button"
              className="mini mini-ink"
              onClick={() => {
                signOut()
                router.replace('/wallet')
              }}
            >
              Forget this wallet here
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="textlink w-forget-link"
          onClick={() => setForgetting(true)}
        >
          Forget this wallet on this browser
        </button>
      )}
    </div>
  )
}
