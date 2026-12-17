'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Art, Icon } from '@/components/brand'
import { chainName, onTempo } from '@/lib/chain'
import { formatUsd } from '@/lib/wallet/money'
import { ScreenHead } from './activity'
import { isTempoAccount, useWallet } from './provider'

type Stage =
  | { at: 'ready' }
  | { at: 'adding' }
  | { at: 'done'; balance: bigint }
  | { at: 'problem'; message: string }

/** Money in. On the test network, Ren sends $5 of test dollars a day and pays every fee; on mainnet, dollars to your address. */
export function AddMoney() {
  const { network, addTestDollars, profile } = useWallet()
  const [stage, setStage] = useState<Stage>({ at: 'ready' })
  // A Ren wallet can take dollars from the owner's Tempo account; a Tempo account is that account.
  const fromTempo = onTempo && !isTempoAccount(profile)

  if (network !== 'testnet')
    return (
      <div className="w-screen">
        <ScreenHead title="Add money" />
        <div className="w-empty w-empty-art">
          <Art name="reni-catch" size={160} />
          <strong>
            Send {onTempo ? 'OUSD' : 'AUSD'} on {chainName} to your address
          </strong>
          <span>
            {onTempo
              ? 'Card and bank top-ups are coming to Ren on Tempo. For now, send OUSD from another wallet or an exchange. Other dollars on Tempo show up too, ready to turn into OUSD.'
              : 'Pay by card or bank with Ramp Network, or send AUSD on Monad from an exchange or another wallet.'}
          </span>
        </div>
        {/* Ramp sells AUSD on Monad: there is no card or bank route on Tempo yet. */}
        {onTempo ? null : <CardOrBank />}
        {fromTempo ? (
          <FromTempoWallet onAdded={(balance) => setStage({ at: 'done', balance })} />
        ) : null}
        {chainDeposits ? <FromAnotherChain /> : null}
        <Link href="/wallet/receive" className="pill pill-block" data-tone="ink">
          <span className="pill-label">Show my address</span>
          <span className="pill-cap">
            <Icon name="arrow" size={18} />
          </span>
        </Link>
      </div>
    )

  if (stage.at === 'done')
    return (
      <div className="w-screen w-moment">
        <Art name="scene-coin-rain" size={260} className="w-moment-art" />
        <h1 className="w-hero-title">Money’s in.</h1>
        <p className="w-lead">
          Your balance is {formatUsd(stage.balance)}. Pay a shop, or send some to a friend.
        </p>
        <div className="w-moment-actions">
          <Link href="/wallet" className="pill pill-block" data-tone="ink">
            <span className="pill-label">Back to home</span>
            <span className="pill-cap">
              <Icon name="home" size={18} />
            </span>
          </Link>
        </div>
      </div>
    )

  return (
    <div className="w-screen">
      <ScreenHead title="Add money" />
      <div className="w-add">
        <Art name="reni-catch" size={150} className="w-add-art" />
        <h1 className="w-title">Free test dollars</h1>
        <p className="w-lead">
          Ren is running on {chainName}’s test network. It sends you $5 of test dollars a day to try
          every payment for real, and pays the gas.
        </p>
        <dl className="w-review-card">
          <div className="w-review-row">
            <dt>Amount</dt>
            <dd>$5, once a day</dd>
          </div>
          <div className="w-review-row">
            <dt>From</dt>
            <dd>Ren, on {chainName} testnet</dd>
          </div>
          <div className="w-review-row">
            <dt>Arrives</dt>
            <dd>In about a second</dd>
          </div>
        </dl>
        {stage.at === 'problem' ? <p className="form-error">{stage.message}</p> : null}
        <button
          type="button"
          className="pill pill-block"
          data-tone="coral"
          disabled={stage.at === 'adding'}
          onClick={async () => {
            setStage({ at: 'adding' })
            try {
              setStage({ at: 'done', balance: await addTestDollars() })
            } catch (e) {
              setStage({
                at: 'problem',
                message:
                  e instanceof Error
                    ? e.message
                    : 'The test-dollar faucet didn’t answer. Try again.',
              })
            }
          }}
        >
          <span className="pill-label">
            {stage.at === 'adding' ? 'Adding test dollars…' : 'Add test dollars'}
          </span>
          <span className="pill-cap">
            <Icon name="plus" size={18} />
          </span>
        </button>
        {fromTempo ? (
          <FromTempoWallet onAdded={(balance) => setStage({ at: 'done', balance })} />
        ) : null}
        {chainDeposits ? <FromAnotherChain /> : null}
      </div>
    </div>
  )
}

const TEMPO_AMOUNTS = [5_000_000n, 10_000_000n, 25_000_000n, 50_000_000n]

/**
 * Dollars from the owner's Tempo account into this Ren wallet (Sign in with Tempo,
 * lib/wallet/tempo-id.ts): Tempo's window opens, they sign in with their email or a passkey and
 * approve the amount, and it lands here in about a second.
 */
function FromTempoWallet({ onAdded }: { onAdded: (balance: bigint) => void }) {
  const { network, profile, refresh, balance } = useWallet()
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState(TEMPO_AMOUNTS[1] ?? 10_000_000n)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  if (!profile) return null

  const add = async () => {
    setBusy(true)
    setProblem(null)
    const tempo = await import('@/lib/wallet/tempo-id')
    try {
      await tempo.payWithTempo(network, {
        to: profile.address,
        amount,
        note: 'To my Ren wallet',
      })
      await refresh()
      onAdded((balance ?? 0n) + amount)
    } catch (e) {
      setProblem(tempo.tempoProblem(e))
    } finally {
      setBusy(false)
    }
  }

  if (!open)
    return (
      <button type="button" className="w-add-chain" onClick={() => setOpen(true)}>
        <span>
          <strong>From Tempo Wallet</strong>
          <small>Your Tempo account, with your email or a passkey</small>
        </span>
        <Icon name="bolt" size={18} />
      </button>
    )

  return (
    <section className="w-add-tempo" aria-label="Add from Tempo Wallet">
      <div className="w-add-tempo-head">
        <strong>From Tempo Wallet</strong>
        <small>Tempo asks you to approve this one payment</small>
      </div>
      <fieldset className="w-add-tempo-amounts">
        <legend className="sr-only">How much</legend>
        {TEMPO_AMOUNTS.map((a) => (
          <button
            key={a.toString()}
            type="button"
            aria-pressed={a === amount}
            data-on={a === amount ? 'yes' : 'no'}
            disabled={busy}
            onClick={() => setAmount(a)}
          >
            ${(a / 1_000_000n).toString()}
          </button>
        ))}
      </fieldset>
      {problem ? <p className="form-error">{problem}</p> : null}
      <button
        type="button"
        className="pill pill-block"
        data-tone="coral"
        disabled={busy}
        onClick={() => void add()}
      >
        <span className="pill-label">
          {busy ? 'Waiting for Tempo…' : `Add $${(amount / 1_000_000n).toString()} from Tempo`}
        </span>
        <span className="pill-cap">
          {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="bolt" size={18} />}
        </span>
      </button>
    </section>
  )
}

/**
 * Deposits from other chains (Aurora Intents). Off until it can work end to end: it needs mainnet,
 * a working Monad route and AUSD as a destination. NEXT_PUBLIC_KOVA_CHAIN_DEPOSITS=1 shows it, on
 * Monad only.
 */
const chainDeposits = !onTempo && process.env.NEXT_PUBLIC_KOVA_CHAIN_DEPOSITS === '1'

function FromAnotherChain() {
  return (
    <Link href="/wallet/add/chain" className="w-add-chain">
      <span>
        <strong>From another chain</strong>
        <small>USDC, USDT, ETH, SOL or BTC, from 30+ chains</small>
      </span>
      <Icon name="arrow" size={18} />
    </Link>
  )
}

/** Ramp Network's checkout in a new tab; it sends AUSD on Monad to this wallet. */
function CardOrBank() {
  const { profile } = useWallet()
  const [top, setTop] = useState<{ live: boolean; url: string | null } | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const address = profile?.address
  const currency = profile?.currency
  // Fetched ahead, so the tap opens Ramp at once (a tab opened after a wait counts as a pop-up).
  useEffect(() => {
    if (!address) return
    void fetch(
      `/api/wallet/${address}/top-up?currency=${currency}&return_to=${encodeURIComponent('https://mykova.app/wallet')}`,
    )
      .then((r) => (r.ok ? r.json() : null))
      .then(setTop)
      .catch(() => setTop(null))
  }, [address, currency])
  return (
    <button
      type="button"
      className="w-add-chain"
      onClick={() => {
        if (top?.live && top.url) window.open(top.url, '_blank', 'noopener')
        else setNote('Opens on Monad mainnet: buys AUSD straight into this wallet.')
      }}
    >
      <span>
        <strong>Card or bank</strong>
        <small>{note ?? 'Card, Apple Pay or bank, with Ramp Network'}</small>
      </span>
      <Icon name="card" size={18} />
    </button>
  )
}
