'use client'

import { useEffect, useState } from 'react'
import { Art, Icon } from '@/components/brand'
import { homeSite, onTempo } from '@/lib/chain'
import { passkeyHome } from '@/lib/passkey'
import type { Recovery } from '@/lib/wallet/account'
import { balanceOf } from '@/lib/wallet/chain'
import {
  currencyInfo,
  type DisplayCurrency,
  displayCurrencies,
  formatUsd,
  guessCurrency,
} from '@/lib/wallet/money'
import '@/styles/backup.css'
import { Steps } from './backup'
import { InAppNote } from './in-app'
import { short, useWallet } from './provider'
import { TempoWordmark } from './tempo-mark'
import { Avatar } from './ui'

type Step =
  | { at: 'start' }
  | { at: 'name' }
  | { at: 'waiting'; what: 'create' | 'open' | 'tempo' }
  | { at: 'recover' }

/**
 * Your Kova wallet on the web. One passkey is one Kova account: the passkey the Kova app made
 * opens the same wallet here, with your name, currency and people, and a wallet made here opens
 * in the app ("I already have Kova"). Nothing to install, no seed phrase, nothing kept but who you are.
 */
export function Welcome({ forShop = false }: { forShop?: boolean }) {
  const { create, open, openWithTempo } = useWallet()
  const [step, setStep] = useState<Step>({ at: 'start' })
  const [name, setNameText] = useState('')
  const [currency, setCurrency] = useState<DisplayCurrency>('USD')
  const [error, setError] = useState<string | null>(null)
  const [home, setHome] = useState(true)

  useEffect(() => {
    setCurrency(guessCurrency())
    setHome(passkeyHome())
  }, [])

  const openWallet = async () => {
    setError(null)
    setStep({ at: 'waiting', what: 'open' })
    try {
      // Home takes over from here, and asks for a name if the wallet never had one.
      await open()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The passkey didn’t work. Try again.')
      setStep({ at: 'start' })
    }
  }

  /** Sign in with Tempo: Tempo's window, then your Tempo account is your Ren wallet. */
  const tempoWallet = async () => {
    setError(null)
    setStep({ at: 'waiting', what: 'tempo' })
    try {
      await openWithTempo()
    } catch (e) {
      const { tempoProblem } = await import('@/lib/wallet/tempo-id')
      setError(tempoProblem(e))
      setStep({ at: 'start' })
    }
  }

  const finish = async () => {
    const clean = name.trim()
    if (clean.length < 1) return setError('Write the name people know you by.')
    setError(null)
    setStep({ at: 'waiting', what: 'create' })
    try {
      await create(clean, currency)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The passkey didn’t work. Try again.')
      setStep({ at: 'name' })
    }
  }

  if (step.at === 'recover') return <Recover onBack={() => setStep({ at: 'start' })} />

  const making = step.at === 'waiting' && step.what === 'create'
  if (step.at === 'name' || making)
    return (
      <form
        className="wl2 wl2-name"
        onSubmit={(e) => {
          e.preventDefault()
          void finish()
        }}
      >
        <section className="slab wl2-slab">
          <div className="slab-top">
            <button
              type="button"
              className="slab-round"
              aria-label="Back"
              disabled={making}
              onClick={() => setStep({ at: 'start' })}
            >
              <Icon name="back" size={20} />
            </button>
          </div>
          <h1 className="wl2-title wl2-title-name">What should people call you?</h1>
          <label className="wl2-namefield" htmlFor="w-name">
            <Avatar name={name || '?'} size={52} />
            <span className="sr-only">Your name</span>
            <input
              id="w-name"
              value={name}
              onChange={(e) => setNameText(e.target.value)}
              placeholder="Your name"
              maxLength={40}
              autoComplete="name"
              // biome-ignore lint/a11y/noAutofocus: the one field on this step
              autoFocus
            />
          </label>
          <p className="wl2-seen">
            People see <strong>{name.trim() || 'your name'}</strong> when you pay or ask them for
            money.
          </p>
        </section>

        <div className="wl2-ways">
          <label className="wl2-currency">
            <span>Show my money in</span>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as DisplayCurrency)}
            >
              {displayCurrencies.map((code) => (
                <option key={code} value={code}>
                  {currencyInfo[code].symbol} {currencyInfo[code].name}
                </option>
              ))}
            </select>
          </label>
          {error ? <p className="form-error">{error}</p> : null}
          <button type="submit" className="pill pill-block" data-tone="coral" disabled={making}>
            <span className="pill-label">
              {making ? 'Waiting for your passkey…' : 'Create with my passkey'}
            </span>
            <span className="pill-cap">
              <Icon name="face" size={18} />
            </span>
          </button>
          <p className="wl2-fine">Your device keeps the passkey. Ren never sees it.</p>
        </div>
      </form>
    )

  const waiting = step.at === 'waiting'
  return (
    <div className="wl2">
      <section className="slab wl2-slab">
        <div className="slab-top">
          <span className="slab-word">
            <span className="slab-dot" aria-hidden="true" />
            Ren
          </span>
        </div>
        <div className="wl2-body">
          <h1 className="wl2-title">
            {forShop ? 'Your shop, in your wallet.' : 'Decide who can spend your money.'}
          </h1>
          <SpendDemo />
        </div>
        <Art name="reni-key" size={150} className="wl2-reni" priority />
      </section>

      <div className="wl2-ways">
        <p className="wl2-lead">
          {forShop ? (
            'Sales land in your Ren wallet, and one passkey opens both.'
          ) : (
            <>
              An AI agent, family, a card: each gets a limit <TempoWordmark height={11} /> holds.
              Freeze any of them in one tap.
            </>
          )}
        </p>
        <InAppNote />
        {!home ? (
          <p className="form-note">
            Open your Ren wallet at <a href={`${homeSite}/wallet`}>{new URL(homeSite).host}</a>.
          </p>
        ) : null}
        {error ? <p className="form-error">{error}</p> : null}
        <div className="wl-pills">
          <button
            type="button"
            className="pill pill-block"
            data-tone="coral"
            disabled={waiting || !home}
            onClick={() => setStep({ at: 'name' })}
          >
            <span className="pill-label">Create my wallet</span>
            <span className="pill-cap">
              <Icon name="plus" size={18} />
            </span>
          </button>
          <button
            type="button"
            className="pill pill-block"
            disabled={waiting || !home}
            onClick={() => void openWallet()}
          >
            <span className="pill-label">
              {waiting && step.what === 'open' ? 'Waiting for your passkey…' : 'Open my Ren wallet'}
            </span>
            <span className="pill-cap">
              {waiting && step.what === 'open' ? (
                <span className="spinner" aria-hidden="true" />
              ) : (
                <Icon name="face" size={18} />
              )}
            </span>
          </button>
        </div>
        <p className="wl-more">
          {onTempo ? (
            <>
              <button type="button" disabled={waiting} onClick={() => void tempoWallet()}>
                {waiting && step.what === 'tempo' ? 'Waiting for Tempo…' : 'Sign in with Tempo'}
              </button>
              <span aria-hidden="true">·</span>
            </>
          ) : null}
          <button
            type="button"
            disabled={waiting || !home}
            onClick={() => setStep({ at: 'recover' })}
          >
            Recover with a backup
          </button>
        </p>
      </div>
    </div>
  )
}

/** The three kinds of key the demo shows, and what each has spent at each step of its loop. */
const DEMO: {
  name: string
  kind: 'agent' | 'family' | 'card'
  limit: number
  per: 'today' | 'this week'
  spent: number[]
}[] = [
  {
    name: 'AI agent',
    kind: 'agent',
    limit: 25,
    per: 'today',
    spent: [2, 2, 6.6, 6.6, 9, 13.4],
  },
  { name: 'Mia', kind: 'family', limit: 40, per: 'this week', spent: [8, 8, 8, 12.5, 12.5, 12.5] },
  { name: 'Card', kind: 'card', limit: 100, per: 'today', spent: [28, 28, 28, 28, 41, 41] },
]

const demoUsd = (value: number) => (Number.isInteger(value) ? `$${value}` : `$${value.toFixed(2)}`)

/**
 * Who can spend, playing on its own: the agent and Mia spend a little, their rings drain, and the
 * card is frozen and switched back on. It shows what Ren is for before anyone signs in. Nothing
 * moves for anyone who asks for less motion.
 */
function SpendDemo() {
  const [step, setStep] = useState(0)
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const id = window.setInterval(() => setStep((n) => (n + 1) % 6), 1700)
    return () => window.clearInterval(id)
  }, [])
  const c = 2 * Math.PI * 19
  return (
    <ul className="wl2-demo" aria-label="An AI agent, Mia and a card, each with its own limit">
      {DEMO.map((row) => {
        const frozen = row.kind === 'card' && step >= 2 && step <= 3
        const left = row.limit - (row.spent[step] ?? 0)
        const fill = frozen ? 0 : left / row.limit
        return (
          <li key={row.name} className={`wl2-row${frozen ? ' wl2-row-off' : ''}`}>
            <span className="wl2-ring" aria-hidden="true">
              <svg width="46" height="46" viewBox="0 0 46 46" aria-hidden="true">
                <circle cx="23" cy="23" r="19" className="wl2-ring-track" />
                <circle
                  cx="23"
                  cy="23"
                  r="19"
                  className="wl2-ring-fill"
                  strokeDasharray={c}
                  strokeDashoffset={c * (1 - fill)}
                  transform="rotate(-90 23 23)"
                />
              </svg>
              {row.kind === 'family' ? (
                <Avatar name="Mia" id="avatar-3" size={34} />
              ) : (
                <span className="wl2-icon">
                  <Icon name={row.kind === 'agent' ? 'code' : 'card'} size={16} />
                </span>
              )}
            </span>
            <span className="wl2-who">
              <strong>{row.name}</strong>
              <span>
                {demoUsd(row.limit)} a {row.per === 'this week' ? 'week' : 'day'}
              </span>
            </span>
            <span className="wl2-left">
              <strong>{frozen ? 'Frozen' : demoUsd(left)}</strong>
              <span>{frozen ? 'by you' : `left ${row.per}`}</span>
            </span>
            <span className={`wl2-switch${frozen ? '' : ' wl2-switch-on'}`} aria-hidden="true">
              <span />
            </span>
          </li>
        )
      })}
    </ul>
  )
}

type RecoverStep = 'passkey' | 'tempo' | 'saving'
const RECOVER_WORDS: Record<RecoverStep, string> = {
  passkey: 'Make this device’s passkey…',
  tempo: 'Your backup approves on Tempo…',
  saving: 'Opening your wallet…',
}

/** The passkey was cancelled, or what went wrong, in words. */
function recoverProblem(e: unknown) {
  const message = e instanceof Error ? e.message : ''
  return /NotAllowed|cancel/i.test(message)
    ? 'The passkey was cancelled. Nothing changed.'
    : message || 'That didn’t work. Nothing changed.'
}

/**
 * Recovering a wallet with its backup passkey (Tempo T14): the backup finds the wallet, this device
 * makes its own Ren passkey, and the backup alone puts that passkey's key in place of the lost
 * phone's. Same address, same balance; the lost phone can't approve anything after.
 */
function Recover({ onBack }: { onBack: () => void }) {
  const { findBackup, recover, network } = useWallet()
  const [found, setFound] = useState<Recovery | null>(null)
  const [balance, setBalance] = useState<bigint | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<'finding' | RecoverStep | null>(null)
  const [error, setError] = useState<string | null>(null)

  const find = async () => {
    setError(null)
    setBusy('finding')
    try {
      const recovery = await findBackup()
      setFound(recovery)
      setBalance(await balanceOf(network, recovery.account.address).catch(() => null))
    } catch (e) {
      setError(recoverProblem(e))
    } finally {
      setBusy(null)
    }
  }

  const finish = async () => {
    if (!found) return
    const clean = name.trim()
    if (!clean) return setError('Write the name people know you by.')
    setError(null)
    try {
      await recover(found, clean, guessCurrency(), setBusy)
    } catch (e) {
      setError(recoverProblem(e))
      setBusy(null)
    }
  }

  if (!found)
    return (
      <div className="w-welcome w-welcome-name">
        <section className="bk-hero" data-state="off">
          <span className="bk-badge">
            <Icon name="key" size={14} /> Recover
          </span>
          <h1>Get your wallet back.</h1>
          <p>
            Use the backup passkey you saved. Your wallet comes back at the same address, with
            everything in it.
          </p>
        </section>
        {error ? <p className="form-error">{error}</p> : null}
        <button
          type="button"
          className="pill pill-block bk-go"
          data-tone="coral"
          disabled={busy !== null}
          onClick={() => void find()}
        >
          <span className="pill-label">
            {busy === 'finding' ? 'Waiting for your backup…' : 'Use my backup passkey'}
          </span>
          <span className="pill-cap">
            <Icon name="key" size={18} />
          </span>
        </button>
        <p className="w-fine">
          It’s the passkey you added under You, then Backup. Your browser asks which one to use.
        </p>
        <button type="button" className="textlink w-back-link" onClick={onBack}>
          Back
        </button>
      </div>
    )

  return (
    <div className="w-welcome w-welcome-name">
      <h1 className="w-title">Found your wallet</h1>
      <div className="bk-recover-found">
        <small>Backed up with {found.passkey.label}</small>
        <strong>{balance === null ? '…' : formatUsd(balance)}</strong>
        <code>{short(found.account.address)}</code>
      </div>
      <label className="sr-only" htmlFor="bk-name">
        Your name
      </label>
      <input
        id="bk-name"
        className="bk-input"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Your name"
        maxLength={40}
        autoComplete="name"
      />
      {error ? <p className="form-error">{error}</p> : null}
      <button
        type="button"
        className="pill pill-block bk-go"
        data-tone="coral"
        disabled={busy !== null}
        onClick={() => void finish()}
      >
        <span className="pill-label">
          {busy && busy !== 'finding' ? RECOVER_WORDS[busy] : 'Recover it on this device'}
        </span>
        <span className="pill-cap">
          <Icon name="face" size={18} />
        </span>
      </button>
      {busy && busy !== 'finding' ? (
        <Steps at={busy} labels={['This device’s passkey', 'Backup approves', 'Wallet open']} />
      ) : null}
      <p className="w-fine">
        This device makes its own Ren passkey, and your backup approves the swap on Tempo. Your lost
        phone can’t approve anything after this. People you saved on the lost phone may not come
        back.
      </p>
      <button type="button" className="textlink w-back-link" onClick={onBack}>
        Back
      </button>
    </div>
  )
}
