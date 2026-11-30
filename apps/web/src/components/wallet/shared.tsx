'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { type Address, getAddress, isAddress, isAddressEqual } from 'viem'
import { Icon } from '@/components/brand'
import { getWalletAccount, type WalletAccountView } from '@/lib/wallet/account'
import { balanceOf } from '@/lib/wallet/chain'
import { formatUsd, toBase } from '@/lib/wallet/money'
import {
  answerInvite,
  answerShared,
  makeShared,
  proposeShared,
  type SharedDetail,
  type SharedProposal,
  type SharedWallet,
  sendShared,
  sharedDetail,
  sharedOf,
} from '@/lib/wallet/shared'
import '@/styles/backup.css'
import '@/styles/shared.css'
import { ScreenHead } from './activity'
import { short, useWallet } from './provider'
import { Avatar, CopyButton } from './ui'

/** What went wrong, in words; a cancelled passkey says so. */
function problemOf(e: unknown) {
  const message = e instanceof Error ? e.message : ''
  return /NotAllowed|cancel/i.test(message)
    ? 'The passkey was cancelled. Nothing changed.'
    : message || 'That didn’t work. Nothing changed.'
}

const firstName = (name: string) => name.split(' ')[0] || name

/**
 * Counts real changes to a value after it first arrives (a poll that reads the same balance
 * doesn't count), so the number can flash softly once each time it changes.
 */
function useFlash(value: bigint | null) {
  const seen = useRef<bigint | null>(null)
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (value === null) return
    if (seen.current !== null && seen.current !== value) setCount((n) => n + 1)
    seen.current = value
  }, [value])
  return count
}

// ── The list ────────────────────────────────────────────────────────────────────────────────

/**
 * Shared wallets (Tempo T14): one wallet several people control, with a threshold such as any two
 * of three. Invitations to join, the ones you're in, and a way to make one.
 */
export function SharedListScreen() {
  const { profile, signMessage } = useWallet()
  const [data, setData] = useState<{ wallets: SharedWallet[]; invites: SharedWallet[] } | null>(
    null,
  )
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!profile) return
    setData(await sharedOf(profile.address).catch(() => ({ wallets: [], invites: [] })))
  }, [profile])
  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), 6000)
    return () => clearInterval(timer)
  }, [load])

  if (!profile) return null

  const answer = async (id: string, decision: 'join' | 'decline') => {
    setBusy(`${id}:${decision}`)
    setError(null)
    try {
      await answerInvite(profile.address, signMessage, id, decision, profile.name)
      await load()
    } catch (e) {
      setError(problemOf(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="w-screen sh">
      <ScreenHead title="Shared wallets" />
      <section className="bk-hero" data-state="off">
        <span className="bk-badge">
          <Icon name="user" size={14} /> New on Tempo
        </span>
        <h1>One wallet, a few of you.</h1>
        <p>
          Rent, a trip, a team. Choose how many must say yes, like any two of three, and Tempo won’t
          let a payment go without them.
        </p>
      </section>

      {data?.invites.length ? (
        <>
          <h2 className="bk-label">Invites</h2>
          {data.invites.map((w, i) => {
            const from = w.members.find((m) => isAddressEqual(m.wallet, w.created_by))
            return (
              <article
                key={w.id}
                className="sh-card sh-invite"
                style={{ '--i': i } as React.CSSProperties}
              >
                <div className="sh-card-head">
                  <span className="sh-mark">
                    <Icon name="user" size={18} />
                  </span>
                  <span>
                    <strong>{w.name}</strong>
                    <small>
                      {from ? firstName(from.name) : 'Someone'} invited you · any {w.threshold} of{' '}
                      {w.members.length} approve
                    </small>
                  </span>
                </div>
                <Faces wallet={w} />
                <div className="sh-actions">
                  <button
                    type="button"
                    className="mini"
                    disabled={busy !== null}
                    onClick={() => void answer(w.id, 'decline')}
                  >
                    {busy === `${w.id}:decline` ? 'One moment…' : 'Decline'}
                  </button>
                  <button
                    type="button"
                    className="mini mini-ink"
                    disabled={busy !== null}
                    onClick={() => void answer(w.id, 'join')}
                  >
                    {busy === `${w.id}:join` ? 'Joining…' : 'Join'}
                  </button>
                </div>
              </article>
            )
          })}
        </>
      ) : null}

      {error ? <p className="form-error">{error}</p> : null}

      <h2 className="bk-label">Yours</h2>
      {data === null ? (
        <div className="w-loading" aria-busy="true" />
      ) : data.wallets.length === 0 ? (
        <p className="sh-empty">None yet. Make one, and invite the people you share with.</p>
      ) : (
        data.wallets.map((w, i) => <SharedCard key={w.id} wallet={w} index={i} />)
      )}

      <Link href="/wallet/shared/new" className="pill pill-block bk-go" data-tone="coral">
        <span className="pill-label">New shared wallet</span>
        <span className="pill-cap">
          <Icon name="plus" size={18} />
        </span>
      </Link>
    </div>
  )
}

function Faces({ wallet }: { wallet: SharedWallet }) {
  return (
    <div className="sh-faces">
      {wallet.members.map((m) => (
        <span key={m.wallet} className="sh-face" data-status={m.status}>
          <Avatar name={m.name} id={m.wallet} size={34} />
          <small>{firstName(m.name)}</small>
        </span>
      ))}
    </div>
  )
}

function SharedCard({ wallet, index }: { wallet: SharedWallet; index: number }) {
  const waiting = wallet.members.filter((m) => m.status === 'invited')
  const stagger = { '--i': index } as React.CSSProperties
  const body = (
    <>
      <div className="sh-card-head">
        <span className="sh-mark">
          <Icon name="user" size={18} />
        </span>
        <span>
          <strong>{wallet.name}</strong>
          <small>
            Any {wallet.threshold} of {wallet.members.length} approve
            {wallet.status === 'inviting'
              ? ` · waiting for ${waiting.map((m) => firstName(m.name)).join(', ')}`
              : ''}
          </small>
        </span>
        {wallet.status === 'ready' ? <Icon name="chevron" size={18} /> : null}
      </div>
      <Faces wallet={wallet} />
    </>
  )
  return wallet.status === 'ready' && wallet.address ? (
    <Link href={`/wallet/shared/${wallet.address}`} className="sh-card" style={stagger}>
      {body}
    </Link>
  ) : (
    <article className="sh-card" data-state="inviting" style={stagger}>
      {body}
    </article>
  )
}

// ── Making one ──────────────────────────────────────────────────────────────────────────────

export function NewSharedScreen() {
  const { profile, contacts, signMessage } = useWallet()
  const router = useRouter()
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<{ wallet: Address; name: string }[]>([])
  const [typed, setTyped] = useState('')
  const [threshold, setThreshold] = useState(2)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!profile) return null

  const total = picked.length + 1
  const toggle = (wallet: Address, who: string) =>
    setPicked((now) =>
      now.some((p) => isAddressEqual(p.wallet, wallet))
        ? now.filter((p) => !isAddressEqual(p.wallet, wallet))
        : now.length >= 7
          ? now
          : [...now, { wallet, name: who }],
    )
  const addTyped = () => {
    const value = typed.trim()
    if (!isAddress(value)) return setError('That isn’t a Ren address.')
    if (isAddressEqual(value, profile.address)) return setError('You’re in it already.')
    setError(null)
    toggle(getAddress(value), short(value))
    setTyped('')
  }
  const make = async () => {
    if (!name.trim()) return setError('Give it a name.')
    if (picked.length < 1) return setError('Add at least one other person.')
    setBusy(true)
    setError(null)
    try {
      await makeShared(profile.address, signMessage, {
        name: name.trim(),
        yourName: profile.name,
        threshold: Math.min(threshold, total),
        members: picked,
      })
      router.push('/wallet/shared')
    } catch (e) {
      setError(problemOf(e))
      setBusy(false)
    }
  }
  const people = contacts.filter(
    (c) => isAddress(c.address) && !isAddressEqual(c.address, profile.address),
  )

  return (
    <div className="w-screen sh">
      <ScreenHead title="New shared wallet" />
      <label className="sr-only" htmlFor="sh-name">
        Name
      </label>
      <input
        id="sh-name"
        className="bk-input"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Name it: Rent, Lagos trip, Team"
        maxLength={40}
      />

      <h2 className="bk-label">Who’s in it</h2>
      <div className="sh-people">
        <span className="sh-person" data-on="yes" aria-disabled="true">
          <Avatar name={profile.name || 'You'} id={profile.address} size={32} />
          <span>{profile.name ? `${firstName(profile.name)} (you)` : 'You'}</span>
        </span>
        {people.map((c) => {
          const on = picked.some((p) => isAddressEqual(p.wallet, c.address as Address))
          return (
            <button
              key={c.address}
              type="button"
              className="sh-person"
              data-on={on ? 'yes' : 'no'}
              aria-pressed={on}
              onClick={() => toggle(getAddress(c.address), c.name)}
            >
              <Avatar name={c.name} id={c.address} size={32} />
              <span>{c.name}</span>
            </button>
          )
        })}
        {picked
          .filter((p) => !people.some((c) => isAddressEqual(c.address as Address, p.wallet)))
          .map((p) => (
            <button
              key={p.wallet}
              type="button"
              className="sh-person"
              data-on="yes"
              aria-pressed="true"
              onClick={() => toggle(p.wallet, p.name)}
            >
              <Avatar name={p.name} id={p.wallet} size={32} />
              <span>{p.name}</span>
            </button>
          ))}
      </div>
      <div className="sh-add">
        <input
          className="bk-input"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder="Or paste a Ren address"
          aria-label="Add someone by their Ren address"
        />
        <button type="button" className="mini mini-ink" onClick={addTyped}>
          Add
        </button>
      </div>

      <h2 className="bk-label">How many must approve a payment</h2>
      <div className="sh-threshold">
        <span
          className="sh-threshold-pill"
          aria-hidden="true"
          style={{ '--n': total, '--at': Math.min(threshold, total) - 1 } as React.CSSProperties}
        />
        {Array.from({ length: total }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            type="button"
            data-on={Math.min(threshold, total) === n ? 'yes' : 'no'}
            aria-pressed={Math.min(threshold, total) === n}
            onClick={() => setThreshold(n)}
          >
            <strong>{n}</strong>
            <small>of {total}</small>
          </button>
        ))}
      </div>
      <p className="bk-fine">
        {Math.min(threshold, total) === 1
          ? 'Anyone in it can pay on their own.'
          : `Any ${Math.min(threshold, total)} of the ${total} of you must say yes before money leaves. Tempo checks it, not Ren.`}
      </p>

      {error ? <p className="form-error">{error}</p> : null}
      <button
        type="button"
        className="pill pill-block bk-go"
        data-tone="coral"
        disabled={busy}
        onClick={() => void make()}
      >
        <span className="pill-label">{busy ? 'Making it…' : 'Make it and invite them'}</span>
        <span className="pill-cap">
          <Icon name="arrow" size={18} />
        </span>
      </button>
      <p className="bk-fine">
        Each person joins from their own Ren. Its address works as soon as everyone has.
      </p>
    </div>
  )
}

// ── One shared wallet ───────────────────────────────────────────────────────────────────────

export function SharedWalletScreen({ account }: { account: string }) {
  const { profile, network, contacts, signMessage, deviceKey } = useWallet()
  const [detail, setDetail] = useState<SharedDetail | null>(null)
  const [view, setView] = useState<WalletAccountView | null>(null)
  const [balance, setBalance] = useState<bigint | null>(null)
  const [paying, setPaying] = useState(false)
  const [to, setTo] = useState('')
  const [typed, setTyped] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const address = isAddress(account) ? getAddress(account) : null

  const load = useCallback(async () => {
    if (!profile || !address) return
    const [d, v, b] = await Promise.all([
      sharedDetail(profile.address, address).catch((e) => {
        setError(problemOf(e))
        return null
      }),
      getWalletAccount(address).catch(() => null),
      balanceOf(network, address).catch(() => null),
    ])
    if (d) setDetail(d)
    if (v) setView(v)
    if (b !== null) setBalance(b)
  }, [address, network, profile])
  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), 5000)
    return () => clearInterval(timer)
  }, [load])
  const flash = useFlash(balance)

  if (!profile || !address) return null
  if (!detail || !view)
    return (
      <div className="w-screen sh">
        <ScreenHead title="Shared wallet" />
        {error ? (
          <p className="form-error">{error}</p>
        ) : (
          <div className="w-loading" aria-busy="true" />
        )}
      </div>
    )

  const nameOf = (wallet: Address) =>
    isAddressEqual(wallet, profile.address)
      ? 'You'
      : (detail.members.find((m) => isAddressEqual(m.wallet, wallet))?.name ?? short(wallet))
  const payee = (wallet: Address) =>
    contacts.find((c) => isAddress(c.address) && isAddressEqual(c.address, wallet))?.name ??
    short(wallet)

  const value = (() => {
    try {
      return typed ? toBase(typed) : 0n
    } catch {
      return 0n
    }
  })()

  const propose = async () => {
    if (!isAddress(to)) return setError('Choose who it pays.')
    if (value <= 0n) return setError('Type an amount.')
    if (balance !== null && value > balance) return setError('That’s more than it has.')
    setBusy('propose')
    setError(null)
    try {
      const key = await deviceKey(value)
      const made = await proposeShared({
        network,
        wallet: profile.address,
        sign: signMessage,
        key,
        view,
        to: getAddress(to),
        amount: value,
        note: note.trim(),
      })
      // One approval is enough here: it goes now.
      if (made.ready) await sendShared(network, view, made)
      setPaying(false)
      setTyped('')
      setNote('')
      await load()
    } catch (e) {
      setError(problemOf(e))
    } finally {
      setBusy(null)
    }
  }

  const answer = async (proposal: SharedProposal, decision: 'approve' | 'decline') => {
    setBusy(`${proposal.id}:${decision}`)
    setError(null)
    try {
      const key = await deviceKey(BigInt(proposal.amount))
      await answerShared({
        network,
        wallet: profile.address,
        sign: signMessage,
        key,
        view,
        proposal,
        decision,
      })
      await load()
    } catch (e) {
      setError(problemOf(e))
    } finally {
      setBusy(null)
    }
  }

  const send = async (proposal: SharedProposal) => {
    setBusy(`${proposal.id}:send`)
    setError(null)
    try {
      await sendShared(network, view, proposal)
      await load()
    } catch (e) {
      setError(problemOf(e))
    } finally {
      setBusy(null)
    }
  }

  const open = detail.proposals.filter((p) => p.status === 'open')
  const past = detail.proposals.filter((p) => p.status !== 'open')

  return (
    <div className="w-screen sh">
      <ScreenHead title={detail.name} />
      <section className="sh-balance">
        <small>
          {detail.name} · any {detail.threshold} of {detail.members.length}
        </small>
        <strong key={flash} data-flash={flash ? 'yes' : undefined}>
          {balance === null ? '—' : formatUsd(balance)}
        </strong>
        <span className="sh-address">
          <code>{short(address)}</code>
          <CopyButton text={address} className="w-copy" />
        </span>
      </section>
      <Faces wallet={detail} />

      {error ? <p className="form-error">{error}</p> : null}

      {paying ? (
        <section className="sh-pay">
          <h2>Pay from {detail.name}</h2>
          <div className="sh-people">
            {contacts
              .filter((c) => isAddress(c.address))
              .slice(0, 8)
              .map((c) => (
                <button
                  key={c.address}
                  type="button"
                  className="sh-person"
                  data-on={isAddress(to) && isAddressEqual(to, c.address as Address) ? 'yes' : 'no'}
                  onClick={() => setTo(getAddress(c.address))}
                >
                  <Avatar name={c.name} id={c.address} size={28} />
                  <span>{c.name}</span>
                </button>
              ))}
          </div>
          <input
            className="bk-input"
            value={to}
            onChange={(e) => setTo(e.target.value.trim())}
            placeholder="Their Ren address"
            aria-label="Who it pays"
          />
          <label className="sh-amount">
            <span>$</span>
            <input
              inputMode="decimal"
              value={typed}
              onChange={(e) => setTyped(e.target.value.replace(/[^\d.]/g, '').slice(0, 9))}
              placeholder="0"
              aria-label="Amount"
            />
          </label>
          <input
            className="bk-input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="What’s it for?"
            maxLength={80}
            aria-label="What it’s for"
          />
          <button
            type="button"
            className="pill pill-block bk-go"
            data-tone="coral"
            disabled={busy !== null}
            onClick={() => void propose()}
          >
            <span className="pill-label">
              {busy === 'propose'
                ? 'Asking the others…'
                : `Approve and ask ${detail.threshold - 1} more`}
            </span>
            <span className="pill-cap">
              <Icon name="face" size={18} />
            </span>
          </button>
          <button type="button" className="textlink w-back-link" onClick={() => setPaying(false)}>
            Cancel
          </button>
        </section>
      ) : (
        <button
          type="button"
          className="pill pill-block bk-go"
          data-tone="coral"
          onClick={() => setPaying(true)}
        >
          <span className="pill-label">Pay from {detail.name}</span>
          <span className="pill-cap">
            <Icon name="send" size={18} />
          </span>
        </button>
      )}

      {open.length ? <h2 className="bk-label">Waiting for approval</h2> : null}
      {open.map((p, i) => {
        const mine = p.answers.find((a) => isAddressEqual(a.member, profile.address))
        const yes = p.answers.filter((a) => a.decision === 'approve').length
        return (
          <article key={p.id} className="sh-proposal" style={{ '--i': i } as React.CSSProperties}>
            <div className="sh-proposal-head">
              <strong>{formatUsd(BigInt(p.amount))}</strong>
              <span>
                to {payee(p.to)}
                {p.note ? ` · ${p.note}` : ''}
              </span>
            </div>
            <div className="sh-progress">
              {Array.from({ length: p.threshold }, (_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a fixed number of approval slots
                <i key={i} data-on={i < yes ? 'yes' : 'no'} />
              ))}
              <small>
                {yes} of {p.threshold} approved · asked by {nameOf(p.created_by)}
              </small>
            </div>
            <ul className="sh-answers">
              {p.answers.map((a) => (
                <li key={a.member} data-decision={a.decision}>
                  <Icon name={a.decision === 'approve' ? 'check' : 'close'} size={12} />
                  {nameOf(a.member)}
                </li>
              ))}
            </ul>
            {p.ready ? (
              <button
                type="button"
                className="mini mini-ink"
                disabled={busy !== null}
                onClick={() => void send(p)}
              >
                {busy === `${p.id}:send` ? 'Sending…' : 'Send it'}
              </button>
            ) : mine ? (
              <p className="sh-fine">
                You {mine.decision === 'approve' ? 'approved' : 'declined'}.
              </p>
            ) : (
              <div className="sh-actions">
                <button
                  type="button"
                  className="mini"
                  disabled={busy !== null}
                  onClick={() => void answer(p, 'decline')}
                >
                  {busy === `${p.id}:decline` ? 'One moment…' : 'Decline'}
                </button>
                <button
                  type="button"
                  className="mini mini-ink"
                  disabled={busy !== null}
                  onClick={() => void answer(p, 'approve')}
                >
                  {busy === `${p.id}:approve` ? 'Approving…' : 'Approve'}
                </button>
              </div>
            )}
          </article>
        )
      })}

      <h2 className="bk-label">Payments</h2>
      {past.length === 0 ? (
        <p className="sh-empty">Payments from {detail.name} show up here.</p>
      ) : (
        <ul className="sh-history">
          {past.map((p, i) => (
            <li key={p.id} data-status={p.status} style={{ '--i': i } as React.CSSProperties}>
              <span>
                <strong>{payee(p.to)}</strong>
                <small>
                  {p.status === 'sent'
                    ? `Sent · approved by ${p.answers
                        .filter((a) => a.decision === 'approve')
                        .map((a) => nameOf(a.member))
                        .join(' and ')}`
                    : p.status === 'declined'
                      ? 'Declined'
                      : p.status === 'expired'
                        ? 'Ran out before enough approved'
                        : 'Didn’t go'}
                </small>
              </span>
              <strong>{formatUsd(BigInt(p.amount))}</strong>
            </li>
          ))}
        </ul>
      )}
      <p className="bk-fine">
        Anyone can pay into {detail.name} at its address. Money leaves only when {detail.threshold}{' '}
        of you approve, and Tempo checks every approval.
      </p>
    </div>
  )
}

// ── On Home ─────────────────────────────────────────────────────────────────────────────────

/**
 * What Tempo T14 gives a Ren wallet, where people look first: a backup, and shared wallets, with
 * an invite waiting shown the moment there is one.
 */
export function TempoAccountCards() {
  const { profile, account } = useWallet()
  const [shared, setShared] = useState<{ wallets: number; invites: number } | null>(null)
  useEffect(() => {
    if (!profile) return
    let live = true
    const load = () =>
      sharedOf(profile.address)
        .then((d) => live && setShared({ wallets: d.wallets.length, invites: d.invites.length }))
        .catch(() => {})
    void load()
    const timer = setInterval(load, 10_000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [profile])
  if (!profile) return null
  const backedUp = Boolean(account?.config) && account?.kind === 'personal'
  const invites = shared?.invites ?? 0
  return (
    <>
      <Link href="/wallet/shared" className={`w-keyscard${invites ? ' w-keyscard-ask' : ''}`}>
        <span className="w-keyscard-icon sh-home-icon">
          <Icon name="user" size={20} />
        </span>
        <span className="w-keyscard-text">
          <small>Shared wallets · new on Tempo</small>
          <strong>
            {invites
              ? `${invites} invite${invites === 1 ? '' : 's'} waiting`
              : shared?.wallets
                ? `${shared.wallets} shared wallet${shared.wallets === 1 ? '' : 's'}`
                : 'One wallet, a few of you'}
          </strong>
          <span>Any two of three approve each payment</span>
        </span>
        <span className="w-privcard-go w-keyscard-arrow" aria-hidden="true">
          <Icon name="arrow" size={18} />
        </span>
      </Link>
      <Link href="/wallet/backup" className="w-keyscard">
        <span className={`w-keyscard-icon ${backedUp ? 'sh-home-icon' : 'w-keyscard-icon-key'}`}>
          <Icon name={backedUp ? 'check' : 'shield'} size={20} />
        </span>
        <span className="w-keyscard-text">
          <small>Backup · new on Tempo</small>
          <strong>{backedUp ? 'Backed up' : 'Lose your phone, keep your wallet'}</strong>
          <span>
            {backedUp
              ? `${account?.signers.length ?? 2} keys, either one approves`
              : 'Add a backup passkey in a minute'}
          </span>
        </span>
        <span className="w-privcard-go w-keyscard-arrow" aria-hidden="true">
          <Icon name="arrow" size={18} />
        </span>
      </Link>
    </>
  )
}
