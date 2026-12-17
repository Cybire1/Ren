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
      <div className="w-welcome w-welcome-name">
        <h1 className="w-title">What should people call you?</h1>
        <form
          className="w-namecard"
          onSubmit={(e) => {
            e.preventDefault()
            void finish()
          }}
        >
          <div className="w-namecard-top">
            <Avatar name={name || '?'} size={40} />
            <span>Asks you for money</span>
          </div>
          <label className="sr-only" htmlFor="w-name">
            Your name
          </label>
          <input
            id="w-name"
            className="w-namecard-input"
            value={name}
            onChange={(e) => setNameText(e.target.value)}
            placeholder="Your name"
            maxLength={40}
            autoComplete="name"
            // biome-ignore lint/a11y/noAutofocus: the one field on this step
            autoFocus
          />
          <label className="w-namecard-currency">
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
        </form>
        <p className="w-fine">
          Your passkey protects this wallet, and your phone or computer keeps it, as it does your
          passwords. Ren never sees it.
        </p>
        <button
          type="button"
          className="textlink w-back-link"
          onClick={() => setStep({ at: 'start' })}
        >
          Back
        </button>
      </div>
    )

  return (
    <div className="w-welcome">
      <Art name="scene-welcome" size={420} className="w-welcome-art" priority />
      <h1 className="w-hero-title">Tap. Paid. Anywhere.</h1>
      <p className="w-lead">
        {forShop
          ? 'Your shop lives in your Ren wallet: its sales land there, and your passkey opens both. Open your wallet, or make one, then your shop.'
          : 'Your Ren wallet, in your browser. The same one as in the Ren app: one passkey, one wallet.'}
      </p>

      <InAppNote />

      {!home ? (
        <p className="form-note">
          Open your Ren wallet at <a href={`${homeSite}/wallet`}>{new URL(homeSite).host}</a>.
        </p>
      ) : null}

      <div className="w-ways">
        <button
          type="button"
          className="shop-wallet shop-wallet-make"
          disabled={step.at === 'waiting' || !home}
          onClick={() => void openWallet()}
        >
          <span className="wallet-glyph">
            {step.at === 'waiting' && step.what === 'open' ? (
              <span className="spinner w-spinner-light" aria-hidden="true" />
            ) : (
              <Icon name="face" size={16} />
            )}
          </span>
          <span>
            {step.at === 'waiting' && step.what === 'open'
              ? 'Waiting for your passkey…'
              : 'Open my Ren wallet'}
            <small className="wallet-sub">
              With the passkey from the Ren app, or one you made here
            </small>
          </span>
          <Icon name="arrow" size={18} />
        </button>
        <button
          type="button"
          className="shop-wallet shop-wallet-make"
          disabled={step.at === 'waiting' || !home}
          onClick={() => setStep({ at: 'name' })}
        >
          <span className="wallet-glyph wallet-glyph-coral">
            <Icon name="plus" size={16} />
          </span>
          <span>
            Create my wallet
            <small className="wallet-sub">
              Protected by your passkey. Nothing to install, no seed phrase.
            </small>
          </span>
          <Icon name="arrow" size={18} />
        </button>
      </div>
      {onTempo ? (
        <>
          <div className="w-or" aria-hidden="true">
            <span>or</span>
          </div>
          <button
            type="button"
            className="shop-wallet shop-wallet-make w-tempo-id"
            disabled={step.at === 'waiting'}
            onClick={() => void tempoWallet()}
          >
            <span className="wallet-glyph">
              {step.at === 'waiting' && step.what === 'tempo' ? (
                <span className="spinner w-spinner-light" aria-hidden="true" />
              ) : (
                <Icon name="bolt" size={16} />
              )}
            </span>
            <span>
              {step.at === 'waiting' && step.what === 'tempo'
                ? 'Waiting for Tempo…'
                : 'Sign in with Tempo'}
              <small className="wallet-sub">
                Use your Tempo account, with your email or a passkey
              </small>
            </span>
            <Icon name="arrow" size={18} />
          </button>
        </>
      ) : null}
      {error ? <p className="form-error">{error}</p> : null}
      {onTempo ? (
        <button
          type="button"
          className="textlink w-back-link"
          disabled={step.at === 'waiting' || !home}
          onClick={() => setStep({ at: 'recover' })}
        >
          Lost your phone? Recover with a backup
        </button>
      ) : null}
      <p className="w-fine">
        On a Mac or iPhone, iCloud Keychain brings the Ren app’s passkey here. Anywhere else, choose
        “Use a phone” and scan the code with the phone that has Ren.
      </p>
    </div>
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
