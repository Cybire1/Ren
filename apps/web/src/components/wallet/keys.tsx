'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type Address, getAddress, isAddress } from 'viem'
import { Art, Icon, type IconName } from '@/components/brand'
import { Odometer } from '@/components/odometer'
import { chainName, explorerAddressUrl } from '@/lib/chain'
import { sessionCovers } from '@/lib/wallet/session'
import { moveProblem } from '@/lib/wallet/signed'
import { ScreenHead } from './activity'
import type { KeyPaymentView, KeyView } from './keys-state'
import { short, useWallet } from './provider'
import { FactList, FieldLabel, FieldPage, ScreenField, Sheet, SheetHead } from './screen-field'
import { Fact, Fit, SlideToSend, wait } from './sheet'
import { Avatar, CopyButton, ShareButton, Snow } from './ui'

/**
 * Keys (components/wallet/keys-state.ts): everything that can spend this wallet's dollars short of
 * the wallet itself. An AI agent's key, a person's allowance, a card: each has a limit Tempo
 * enforces, renews daily or weekly, ends on a date, and freezes in one tap. Their screen sits on
 * Home's raspberry field, and anything waiting on you is watermelon.
 */

const dollars = (value: string | null | undefined) => `$${Number(value ?? 0).toFixed(2)}`
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' })
const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const ended = (key: KeyView) => key.status === 'expired' || Date.parse(key.expires_at) < Date.now()

const KIND: Record<KeyView['kind'], { icon: IconName; noun: string }> = {
  agent: { icon: 'code', noun: 'Agent' },
  allowance: { icon: 'user', noun: 'Allowance' },
  card: { icon: 'card', noun: 'Card' },
}

function meter(key: KeyView): number {
  if (key.remaining === null) return 0
  const limit = Number(key.limit)
  return limit > 0 ? Math.max(0, Math.min(1, Number(key.remaining) / limit)) : 0
}

/** One line about where a key stands, for its row. */
function standing(key: KeyView): string {
  if (key.status === 'revoked') return 'Removed'
  if (ended(key)) return `Ended ${shortDate(key.expires_at)}`
  if (key.status === 'frozen') return 'Frozen: it can’t spend'
  if (key.status === 'pending')
    return key.kind === 'allowance'
      ? key.holder
        ? `${key.holder_name ?? 'They'} accepted. Switch it on`
        : 'Waiting for them to open your link'
      : 'Not on Tempo yet'
  const left =
    key.remaining === null
      ? ''
      : `${dollars(key.remaining)} left ${key.period === 'week' ? 'this week' : 'today'} · `
  return `${left}until ${shortDate(key.expires_at)}`
}

/** A dollar figure as people say it: $32, or $18.40 when it has cents. */
const sayUsd = (value: number) => (Number.isInteger(value) ? `$${value}` : `$${value.toFixed(2)}`)

const SAY_KIND: Record<KeyView['kind'], string> = {
  agent: 'AI agent',
  allowance: 'Family',
  card: 'Card',
}

const DAY = 86_400_000

/**
 * What an agent paid on each of the last seven days, from the payments Ren made for it. A weekly
 * key shows the days of its week (today in raspberry, the days still to come empty); a daily key
 * shows the week up to today.
 */
function SpentDays({ keyView: key, payments }: { keyView: KeyView; payments: KeyPaymentView[] }) {
  const midnight = new Date()
  midnight.setHours(24, 0, 0, 0)
  const end =
    key.period === 'week' && key.period_ends_at ? Date.parse(key.period_ends_at) : +midnight
  const start = end - 7 * DAY
  const now = Date.now()
  const days = Array.from({ length: 7 }, (_, i) => {
    const from = start + i * DAY
    const sum = payments
      .filter((p) => p.status === 'paid')
      .map((p) => ({ at: Date.parse(p.created_at), amount: Number(p.amount) }))
      .filter((p) => p.at >= from && p.at < from + DAY)
      .reduce((total, p) => total + p.amount, 0)
    return { from, sum, today: now >= from && now < from + DAY, ahead: from > now }
  })
  // Against the key's own limit, so a bar shows how much of it went that day.
  const top = Math.max(Number(key.limit), ...days.map((d) => d.sum), 0.01)
  return (
    <div className="sp-days" role="img" aria-label="What it paid each day">
      {days.map((d) => (
        <span
          key={d.from}
          className={`sp-day${d.today ? ' sp-today' : ''}${d.ahead ? ' sp-ahead' : ''}`}
        >
          <span className="sp-bar">
            <i
              style={{ height: `${d.sum > 0 ? Math.max(8, Math.round((d.sum / top) * 100)) : 0}%` }}
            />
          </span>
          <small>{new Date(d.from).toLocaleDateString([], { weekday: 'narrow' })}</small>
        </span>
      ))}
    </div>
  )
}

// ── Home ────────────────────────────────────────────────────────────────────────────────────

/** Keys on Home: a payment an agent is waiting on comes first; otherwise who can spend. */
export function KeysCard() {
  const { keys } = useWallet()
  const waiting = keys.approvals[0]
  if (waiting)
    return (
      <Link href="/wallet/keys" className="w-keyscard w-keyscard-ask">
        <span className="w-keyscard-icon">
          <Icon name="bell" size={20} />
        </span>
        <span className="w-keyscard-text">
          <small>{waiting.key.label ?? 'An agent'} asks</small>
          <strong>Pay {dollars(waiting.amount)}?</strong>
          <span>
            {waiting.origin
              ? new URL(waiting.origin).host
              : (waiting.description ?? short(waiting.to))}
          </span>
        </span>
        <span className="w-keyscard-go">
          {keys.approvals.length > 1 ? `${keys.approvals.length} waiting` : 'Answer'}
        </span>
      </Link>
    )
  const live = keys.given.filter((k) => k.status === 'active' && !ended(k))
  const agents = live.filter((k) => k.kind === 'agent').length
  const people = live.filter((k) => k.kind === 'allowance').length
  const summary =
    keys.status !== 'ready'
      ? 'For agents and people'
      : agents + people === 0
        ? 'None yet: only your passkey can spend'
        : [
            agents ? `${agents} agent${agents === 1 ? '' : 's'}` : '',
            people ? `${people} allowance${people === 1 ? '' : 's'}` : '',
          ]
            .filter(Boolean)
            .join(' · ')
  return (
    <Link href="/wallet/keys" className="w-keyscard">
      <span className="w-keyscard-icon w-keyscard-icon-key">
        <Icon name="key" size={20} />
      </span>
      <span className="w-keyscard-text">
        <small>Keys</small>
        <strong>Who can spend</strong>
        <span>{summary}</span>
      </span>
      <span className="w-privcard-go w-keyscard-arrow" aria-hidden="true">
        <Icon name="arrow" size={18} />
      </span>
    </Link>
  )
}

// ── The list ────────────────────────────────────────────────────────────────────────────────

/** Your own passkey: the one key with no limit. */
function Passkey() {
  return (
    <div className="sf-passkey">
      <span className="sf-you" aria-hidden="true">
        <Icon name="face" size={18} />
      </span>
      <span className="w-entry-text">
        <span className="w-entry-name">Your passkey</span>
        <span className="w-entry-sub">Full access. Only you hold it.</span>
      </span>
      <span className="sf-you-chip">You</span>
    </div>
  )
}

/** A key's outline under the glass, before your passkey shows the real ones. */
function Ghost({ short: shorter }: { short?: boolean }) {
  return (
    <div className="sf-ghost">
      <span className="sf-ghost-disc" />
      <span className="sf-ghost-bars">
        <span className="sf-ghost-bar" style={{ width: shorter ? '42%' : '58%' }} />
        <span className="sf-ghost-bar" style={{ width: shorter ? '66%' : '80%' }} />
      </span>
    </div>
  )
}

/** Signed out of the keys: your passkey, the outline of the rest, and one tap to open them. */
function KeysLocked() {
  const { keys } = useWallet()
  const [problem, setProblem] = useState<string | null>(null)
  const signIn = async () => {
    setProblem(null)
    try {
      await keys.signIn()
    } catch (error) {
      setProblem(moveProblem(error, 'Your keys didn’t open. Try again.'))
    }
  }
  return (
    <>
      <SheetHead>Your keys</SheetHead>
      <div className="sf-locked">
        <Passkey />
        <div className="sf-ghosts" aria-hidden="true">
          <Ghost />
          <Ghost short />
        </div>
        <button
          type="button"
          className="pill"
          data-tone="coral"
          disabled={keys.status === 'signing-in'}
          onClick={() => void signIn()}
        >
          <span className="pill-label">
            {keys.status === 'signing-in' ? 'Opening…' : 'Show your keys'}
          </span>
          <span className="pill-cap">
            <Icon name="face" size={18} />
          </span>
        </button>
      </div>
      <p className="sf-note">Your passkey signs you in. It moves no money.</p>
      {problem ? <p className="form-error">{problem}</p> : null}
    </>
  )
}

/**
 * Who can spend, as faces on the field: you first, then each key that can spend today. Before
 * your passkey opens the keys only you are known, and a locked face stands in for the rest.
 */
function Holders({ keys }: { keys: KeyView[] | null }) {
  const shown = (keys ?? []).slice(0, 4)
  const more = (keys?.length ?? 0) - shown.length
  const line =
    keys === null
      ? 'Show your keys to see who else can'
      : keys.length === 0
        ? 'Only you, for now'
        : `You and ${keys.length} ${keys.length === 1 ? 'key' : 'keys'}`
  return (
    <div className="sf-holders">
      <div className="sf-faces" aria-hidden="true">
        <span className="sf-face sf-face-you">
          <Icon name="face" size={20} />
        </span>
        {shown.map((k) => (
          <span key={k.id} className={`sf-face sf-face-${k.kind}`}>
            <Icon name={KIND[k.kind].icon} size={19} />
          </span>
        ))}
        {more > 0 ? <span className="sf-face sf-face-glass">+{more}</span> : null}
        {keys === null ? (
          <span className="sf-face sf-face-glass">
            <Icon name="lock" size={18} />
          </span>
        ) : null}
      </div>
      <p>{line}</p>
    </div>
  )
}

/**
 * The keys' own screen, as on the iPhone (apps/mobile src/app/keys/index.tsx): who can spend on the
 * raspberry field, then on the sheet anything waiting for you, your keys, and new ones.
 */
export function KeysScreen() {
  const { keys, profile } = useWallet()
  if (!profile) return null

  const ready = keys.status === 'ready'
  const live = keys.given.filter((k) => k.status !== 'revoked')
  const removed = keys.given.filter((k) => k.status === 'revoked')
  const spending = live.filter((k) => k.status === 'active' && !ended(k))

  return (
    <FieldPage>
      <ScreenField title="Keys">
        <FieldLabel icon="key">Who can spend</FieldLabel>
        <p className="sf-title">
          Your dollars,
          <br />
          your rules
        </p>
        <Holders keys={ready ? spending : null} />
      </ScreenField>

      <Sheet
        main={
          keys.status === 'unavailable' ? (
            <p className="w-sheet-problem" role="alert">
              <Icon name="info" size={18} />
              Keys aren’t switched on for this site yet.
            </p>
          ) : !ready ? (
            <KeysLocked />
          ) : (
            <>
              {keys.approvals.length ? (
                <>
                  <SheetHead>Waiting for you</SheetHead>
                  <div className="w-asks">
                    {keys.approvals.map((payment) => (
                      <Ask key={payment.id} payment={payment} />
                    ))}
                  </div>
                </>
              ) : null}

              <SheetHead>Your keys</SheetHead>
              <div className="sf-keys">
                <div className="sf-group">
                  <Passkey />
                </div>
                {live.length ? (
                  <div className="sf-group">
                    {live.map((key) => (
                      <KeyRow key={key.id} keyView={key} />
                    ))}
                  </div>
                ) : null}
              </div>

              <SheetHead>New key</SheetHead>
              <div className="sf-group">
                <NewRow
                  href="/wallet/keys/agent"
                  icon="code"
                  label="New agent key"
                  sub="For Claude or any AI agent"
                />
                <NewRow
                  href="/wallet/keys/allowance"
                  icon="user"
                  label="Give an allowance"
                  sub="A weekly limit for someone"
                />
              </div>

              {keys.received.length ? (
                <>
                  <SheetHead>Given to you</SheetHead>
                  <div className="sf-group">
                    {keys.received.map((key) => (
                      <KeyRow key={key.id} keyView={key} received />
                    ))}
                  </div>
                </>
              ) : null}

              {removed.length ? (
                <details className="w-keys-removed">
                  <summary>Removed ({removed.length})</summary>
                  <div className="sf-group">
                    {removed.map((key) => (
                      <KeyRow key={key.id} keyView={key} />
                    ))}
                  </div>
                </details>
              ) : null}
            </>
          )
        }
        side={
          <>
            <SheetHead>How keys work</SheetHead>
            <FactList
              label="How keys work"
              facts={[
                {
                  icon: 'lock',
                  title: `${chainName} enforces the limit`,
                  text: 'A key pays only in dollars, up to its limit each day or week, until its end date. Not even Ren can raise it.',
                },
                {
                  icon: 'bell',
                  title: 'Agents ask before big payments',
                  text: 'Above the line you set, an agent waits for your yes before it pays.',
                },
                {
                  icon: 'key',
                  title: 'Freeze in one tap',
                  text: `Freezing stops a key at once and sets its limit on ${chainName} to zero. Removing it is for good.`,
                },
              ]}
            />
          </>
        }
      />
    </FieldPage>
  )
}

/** A new key, a row in one card: what it is, who it's for, and a plus. */
function NewRow({
  href,
  icon,
  label,
  sub,
}: {
  href: string
  icon: IconName
  label: string
  sub: string
}) {
  return (
    <Link href={href} className="sf-newrow">
      <span className="sf-fact-disc" aria-hidden="true">
        <Icon name={icon} size={19} />
      </span>
      <span className="w-entry-text">
        <span className="w-entry-name">{label}</span>
        <span className="w-entry-sub">{sub}</span>
      </span>
      <span className="sf-plus" aria-hidden="true">
        <Icon name="plus" size={14} />
      </span>
    </Link>
  )
}

function KeyRow({ keyView: key, received }: { keyView: KeyView; received?: boolean }) {
  const kind = KIND[key.kind]
  const off = key.status !== 'active' || ended(key)
  return (
    <Link
      href={`/wallet/keys/${key.id}`}
      className={`w-entry w-keyrow${off ? ' w-keyrow-off' : ''}`}
    >
      <span className={`w-keybadge w-keybadge-${key.kind}`} aria-hidden="true">
        <Icon name={key.status === 'frozen' ? 'lock' : kind.icon} size={18} />
      </span>
      <span className="w-entry-text">
        <span className="w-entry-name">{received ? `From ${short(key.owner)}` : key.label}</span>
        <span className="w-entry-sub">{standing(key)}</span>
        {key.status === 'active' && !ended(key) && key.remaining !== null ? (
          <span className="w-keymeter" aria-hidden="true">
            <span style={{ width: `${Math.round(meter(key) * 100)}%` }} />
          </span>
        ) : null}
      </span>
      <span className="w-keyrow-end">
        {key.status === 'pending' && key.kind === 'allowance' && key.holder && !received ? (
          <span className="w-chip w-chip-coral">Switch on</span>
        ) : key.status === 'frozen' ? (
          <span className="w-chip w-chip-ink">Frozen</span>
        ) : (
          <span className="w-keyrow-limit">
            {dollars(key.limit)}
            <small>a {key.period}</small>
          </span>
        )}
      </span>
    </Link>
  )
}

/** A payment an agent asked for, over its ask-first line: yes pays it now, within its limits. */
function Ask({ payment }: { payment: KeyPaymentView }) {
  const { keys } = useWallet()
  const [busy, setBusy] = useState<'approve' | 'decline' | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const answer = async (decision: 'approve' | 'decline') => {
    setBusy(decision)
    setProblem(null)
    try {
      const answered = await keys.answer(payment, decision)
      if (answered.status === 'failed') setProblem(answered.reason ?? 'It didn’t go through.')
    } catch (error) {
      setProblem(moveProblem(error, 'It didn’t go through. Nothing changed.'))
    } finally {
      setBusy(null)
    }
  }
  const where = payment.origin
    ? new URL(payment.origin).host
    : (payment.description ?? short(payment.to))
  return (
    <div className="w-ask">
      <div className="w-ask-top">
        <span className="w-keybadge w-keybadge-agent" aria-hidden="true">
          <Icon name="code" size={18} />
        </span>
        <span className="w-ask-who">
          <strong>{payment.key.label ?? 'Your agent'}</strong>
          <small>wants to pay {where}</small>
        </span>
        <span className="w-ask-amount">{dollars(payment.amount)}</span>
      </div>
      {payment.description && payment.origin ? (
        <p className="w-ask-what">“{payment.description}”</p>
      ) : null}
      <div className="w-ask-buttons">
        <button
          type="button"
          className="pill"
          data-tone="light"
          disabled={busy !== null}
          onClick={() => void answer('decline')}
        >
          <span className="pill-label">{busy === 'decline' ? 'Declining…' : 'Decline'}</span>
        </button>
        <button
          type="button"
          className="pill"
          data-tone="ink"
          disabled={busy !== null}
          onClick={() => void answer('approve')}
        >
          <span className="pill-label">{busy === 'approve' ? 'Paying…' : 'Approve'}</span>
          <span className="pill-cap">
            <Icon name="face" size={16} />
          </span>
        </button>
      </div>
      {problem ? <p className="form-error">{problem}</p> : null}
    </div>
  )
}

// ── One key ─────────────────────────────────────────────────────────────────────────────────

export function KeyScreen({ id }: { id: string }) {
  const { keys, profile, network, contacts } = useWallet()
  const router = useRouter()
  const key = keys.given.find((k) => k.id === id) ?? keys.received.find((k) => k.id === id)
  const mine = Boolean(key && profile && key.owner.toLowerCase() === profile.address.toLowerCase())
  const [payments, setPayments] = useState<KeyPaymentView[] | null>(null)
  const [paymentsFailed, setPaymentsFailed] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [tray, setTray] = useState<'limit' | 'remove' | null>(null)
  const connectRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (keys.status === 'signed-out') void keys.signInOnce().catch(() => {})
  }, [keys])

  useEffect(() => {
    if (!key || !mine) return
    let live = true
    const load = () =>
      void keys
        .payments(key)
        .then((rows) => {
          if (!live) return
          setPayments(rows)
          setPaymentsFailed(false)
        })
        .catch(() => live && setPaymentsFailed(true))
    load()
    const timer = setInterval(load, 8000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [key, keys, mine])

  if (!profile) return null
  if (!key)
    return (
      <div className="w-screen">
        <ScreenHead title="Key" back="/wallet/keys" />
        <div className="w-empty w-empty-art">
          <Art name="reni-peek" size={120} className="w-bob" />
          <strong>
            {keys.status === 'ready'
              ? 'No such key'
              : keys.status === 'signing-in'
                ? 'Opening your keys…'
                : 'Sign in to see this key'}
          </strong>
        </div>
        {keys.status === 'signed-out' ? <KeysLocked /> : null}
      </div>
    )

  const act = async (what: string, run: () => Promise<unknown>) => {
    setBusy(what)
    setProblem(null)
    try {
      await run()
      return true
    } catch (error) {
      setProblem(moveProblem(error, 'It didn’t go through. Nothing changed.'))
      return false
    } finally {
      setBusy(null)
    }
  }

  const live = key.status === 'active' && !ended(key)
  const frozen = key.status === 'frozen' && !ended(key)
  const name = key.kind === 'allowance' && key.holder_name ? key.holder_name : key.label
  const gone = key.status === 'revoked' || ended(key)
  const manage = mine && !gone && key.status !== 'pending'
  const agent = mine && key.kind === 'agent'
  const command = keys.connect
    ? `claude mcp add --transport http ren ${keys.connect.mcp_url} --header "Authorization: Bearer ${token ?? 'YOUR_TOKEN'}"`
    : null
  const back = () => (window.history.length > 1 ? router.back() : router.push('/wallet'))
  const closeTray = () => busy === null && setTray(null)
  const paid = (payments ?? []).filter((p) => p.status === 'paid')
  const weekTotal = paid
    .filter((p) => Date.parse(p.created_at) > Date.now() - 7 * DAY)
    .reduce((total, p) => total + Number(p.amount), 0)

  return (
    <div className="w-screen w-key-screen sp kd">
      <ScreenHead title={mine ? SAY_KIND[key.kind] : `From ${short(key.owner)}`} onBack={back} />

      <KeyHero keyView={key} name={name} />

      {manage ? (
        <div className="kd-actions">
          <KeyAction
            label={frozen ? 'Unfreeze' : 'Freeze'}
            lit={frozen}
            busy={busy === 'freeze' || busy === 'unfreeze'}
            disabled={busy !== null}
            onClick={() =>
              void act(frozen ? 'unfreeze' : 'freeze', () =>
                frozen ? keys.unfreeze(key) : keys.freeze(key),
              )
            }
          >
            <Snow size={22} />
          </KeyAction>
          <KeyAction
            label="Limit"
            disabled={!live || busy !== null}
            onClick={() => {
              setProblem(null)
              setTray('limit')
            }}
          >
            <Icon name="pen" size={21} />
          </KeyAction>
          {agent ? (
            <KeyAction
              label="Connect"
              onClick={() => connectRef.current?.scrollIntoView({ behavior: 'smooth' })}
            >
              <Icon name="bolt" size={21} />
            </KeyAction>
          ) : null}
          <KeyAction
            label="Remove"
            disabled={busy !== null}
            onClick={() => {
              setProblem(null)
              setTray('remove')
            }}
          >
            <Icon name="trash" size={21} />
          </KeyAction>
        </div>
      ) : null}

      {problem && tray === null ? (
        <p className="w-sheet-problem" role="alert">
          <Icon name="info" size={18} />
          {problem}
        </p>
      ) : null}
      {manage && frozen ? <p className="kd-hint">Unfreeze it to change its limit.</p> : null}

      {mine && key.kind === 'allowance' && key.status === 'pending' ? (
        <div className="kd-card kd-call">
          <strong>
            {key.holder ? `${key.holder_name ?? short(key.holder)} accepted` : 'Waiting for them'}
          </strong>
          <span>
            {key.holder
              ? `Switch it on and they can spend up to ${sayUsd(Number(key.limit))} a ${key.period}.`
              : 'Once they open your link in Ren, you switch it on here.'}
          </span>
          {key.holder ? (
            <button
              type="button"
              className="kd-go"
              disabled={busy !== null}
              onClick={() => void act('on', () => keys.switchOn(key))}
            >
              {busy === 'on' ? 'Switching on…' : 'Switch it on'}
              <Icon name="face" size={18} />
            </button>
          ) : null}
        </div>
      ) : null}

      {agent && payments && payments.length > 0 && !gone ? (
        <section className="kd-section" aria-label="Last 7 days">
          <h2 className="kd-h">Last 7 days</h2>
          <div className="kd-card">
            <p className="kd-week-total">
              <strong>${weekTotal.toFixed(2)}</strong> paid
            </p>
            <SpentDays keyView={key} payments={payments} />
          </div>
        </section>
      ) : null}

      {key.rules && !gone ? (
        <section className="kd-section">
          <h2 className="kd-h">Where {key.kind === 'agent' ? 'it' : name} can pay</h2>
          <div className="sp-chips">
            {key.rules.payees === 'anyone' ? (
              <span className="sp-chip">
                <Icon name="globe" size={15} /> Anyone
              </span>
            ) : (
              key.rules.payees.map((payee) => {
                const known = contacts.find((c) => c.address.toLowerCase() === payee.toLowerCase())
                return (
                  <span key={payee} className="sp-chip">
                    <Avatar name={known?.name ?? payee} id={payee} size={22} />
                    {known?.name ?? short(payee)}
                  </span>
                )
              })
            )}
          </div>
        </section>
      ) : null}

      <section className="kd-section">
        <h2 className="kd-h">Rules</h2>
        <div className="sp-set kd-rules">
          <div className="sp-row">
            <span className="sp-row-name">Limit</span>
            <span className="sp-row-value">
              {sayUsd(Number(key.limit))} a {key.period}
            </span>
          </div>
          {key.rules ? (
            <>
              <div className="sp-row">
                <span className="sp-row-name">Most per payment</span>
                <span className="sp-row-value">{sayUsd(Number(key.rules.per_payment))}</span>
              </div>
              <div className="sp-row">
                <span className="sp-row-name">Asks you above</span>
                <span className="sp-row-value">
                  {Number(key.rules.approve_above) >= Number(key.rules.per_payment)
                    ? 'Never asks'
                    : sayUsd(Number(key.rules.approve_above))}
                </span>
              </div>
            </>
          ) : null}
          {key.kind === 'allowance' && key.holder ? (
            <div className="sp-row">
              <span className="sp-row-name">Held by</span>
              <span className="sp-row-value">{key.holder_name ?? short(key.holder)}</span>
            </div>
          ) : null}
          <div className="sp-row">
            <span className="sp-row-name">{ended(key) ? 'Ended' : 'Ends'}</span>
            <span className="sp-row-value">
              {new Date(key.expires_at).toLocaleDateString([], {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}
            </span>
          </div>
          {key.key_id && key.status !== 'pending' ? (
            <a
              className="sp-row sp-row-link"
              href={explorerAddressUrl(network, key.owner)}
              target="_blank"
              rel="noreferrer"
            >
              <span className="sp-row-name">Key on {chainName}</span>
              <span className="sp-row-value">
                {short(key.key_id)} <Icon name="external" size={14} />
              </span>
            </a>
          ) : null}
        </div>
      </section>

      {agent && !gone && key.status !== 'pending' ? (
        <section className="kd-section" aria-label="Connect your agent" ref={connectRef}>
          <h2 className="kd-h">Connect your agent</h2>
          <div className="kd-card w-connect">
            <p className="w-quiet">
              Your agent pays through Ren with this token. {chainName} still holds the limit.
            </p>
            {command ? (
              <div className="w-snippet">
                <code>{command}</code>
                {token ? <CopyButton text={command} label="Copy" /> : null}
              </div>
            ) : null}
            {token ? (
              <p className="w-fine">Shown once. The old token stopped working.</p>
            ) : (
              <button
                type="button"
                className="kd-quiet"
                disabled={busy !== null}
                onClick={() => void act('token', async () => setToken(await keys.newToken(key)))}
              >
                <Icon name="refresh" size={16} />
                {busy === 'token' ? 'Making…' : 'Make a new token'}
              </button>
            )}
          </div>
        </section>
      ) : null}

      {agent ? (
        <section className="kd-section">
          <h2 className="kd-h">What it paid</h2>
          {payments === null && paymentsFailed ? (
            <p className="w-quiet">Its payments didn’t load. Ren keeps trying.</p>
          ) : payments === null ? (
            <p className="w-quiet">Loading…</p>
          ) : payments.length === 0 ? (
            <div className="w-empty w-empty-art">
              <Art name="reni-sleep" size={96} className="w-bob" />
              <strong>Nothing yet</strong>
              <span>Its payments show up here.</span>
            </div>
          ) : (
            <div className="w-entries">
              {payments.map((payment) => (
                <PaymentRow key={payment.id} payment={payment} />
              ))}
            </div>
          )}
        </section>
      ) : null}

      {tray === 'limit' ? (
        <KeyTray label={`${name}’s limit`} locked={busy !== null} onClose={closeTray}>
          {(close) => (
            <LimitPicker
              keyView={key}
              name={name}
              busy={busy === 'limit'}
              problem={problem}
              onClose={close}
              onSave={(limit) =>
                void act('limit', () => keys.setLimit(key, limit)).then(
                  (done) => done && setTray(null),
                )
              }
            />
          )}
        </KeyTray>
      ) : null}
      {tray === 'remove' ? (
        <KeyTray label={`Remove ${name}`} locked={busy !== null} onClose={closeTray}>
          {(close) => (
            <div className="kd-remove">
              <Art name="reni-oops" size={104} />
              <strong>Remove {name}?</strong>
              <span>It stops now, and {chainName} revokes the key for good.</span>
              {problem ? (
                <p className="kd-problem" role="alert">
                  {problem}
                </p>
              ) : null}
              <div className="kd-two">
                <button type="button" className="kd-keep" onClick={close}>
                  Keep it
                </button>
                <button
                  type="button"
                  className="kd-go"
                  disabled={busy !== null}
                  onClick={() =>
                    void act('remove', () => keys.remove(key)).then((done) => {
                      if (done) router.push('/wallet')
                    })
                  }
                >
                  {busy === 'remove' ? 'Removing…' : 'Remove'}
                </button>
              </div>
            </div>
          )}
        </KeyTray>
      ) : null}
    </div>
  )
}

/** "just now", "10 min ago", "3 h ago", "2 days ago". */
function ago(iso: string | null): string | null {
  if (!iso) return null
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  return `${days} day${days === 1 ? '' : 's'} ago`
}

/** The key itself, the same card as Home's front one, grown: who, what's left, the bar, Tempo. */
function KeyHero({ keyView: key, name }: { keyView: KeyView; name: string }) {
  const on = key.status === 'active' && !ended(key)
  const frozen = key.status === 'frozen' && !ended(key)
  const limit = Number(key.limit)
  const left = key.remaining === null ? limit : Number(key.remaining)
  const fill = on && limit > 0 ? Math.min(1, left / limit) : 0
  const [whole, cents] = left.toFixed(2).split('.')
  const used = ago(key.last_used_at)
  const per = key.period === 'week' ? 'this week' : 'today'
  // Within a day it refills at a time ("00:00"); further off, on a day ("Thu").
  const refills = key.period_ends_at
    ? Date.parse(key.period_ends_at) - Date.now() < DAY
      ? clock(key.period_ends_at)
      : new Date(key.period_ends_at).toLocaleDateString([], { weekday: 'short' })
    : null
  const state =
    key.status === 'revoked'
      ? 'Removed'
      : ended(key)
        ? 'Ended'
        : frozen
          ? 'Frozen'
          : key.status === 'pending'
            ? 'Not on yet'
            : null
  return (
    <section
      className={`kd-hero${on ? '' : ' kd-hero-off'}`}
      aria-live="polite"
      aria-label={
        on ? `${name}: $${left.toFixed(2)} left of ${sayUsd(limit)} ${per}` : `${name}: ${state}`
      }
    >
      <div className="kd-hero-head">
        {key.kind === 'allowance' ? (
          <Avatar name={name} id={key.holder ?? key.id} size={48} />
        ) : (
          <span className="kd-face" aria-hidden="true">
            <Icon name={KIND[key.kind].icon} size={22} />
          </span>
        )}
        <span className="kd-who">
          <strong>{name}</strong>
          <span>
            {SAY_KIND[key.kind]} · {used ? `used ${used}` : 'not used yet'}
          </span>
        </span>
        {state ? (
          <span className={`kd-state${frozen ? ' kd-state-frozen' : ''}`}>
            {frozen ? <Snow size={12} /> : null}
            {state}
          </span>
        ) : null}
      </div>
      {on ? (
        <>
          <p className="kd-amount" aria-hidden="true">
            <span className="kd-whole">
              $<Odometer value={Number(whole).toLocaleString('en-US')} />
            </span>
            <span className="kd-cents">.{cents}</span>
          </p>
          <p className="kd-left">
            left of {sayUsd(limit)} {per}
          </p>
          <span className="kd-bar" aria-hidden="true">
            <i style={{ width: `${Math.round(fill * 1000) / 10}%` }} />
          </span>
        </>
      ) : (
        <div className="kd-off">
          <p>
            <strong>{sayUsd(limit)}</strong> a {key.period}
          </p>
          <span>
            {frozen
              ? 'Nothing leaves until you unfreeze it.'
              : key.status === 'pending'
                ? key.holder
                  ? 'Switch it on below.'
                  : 'Waiting for them to accept.'
                : key.status === 'revoked'
                  ? 'This key can’t spend again.'
                  : 'Its time ran out.'}
          </span>
        </div>
      )}
      <p className="kd-foot">
        <Icon name="lock" size={13} />
        <span>
          Set on {chainName}. {key.kind === 'allowance' ? 'They' : 'It'} can’t raise it.
        </span>
        {on && refills ? <span className="kd-refills">Refills {refills}</span> : null}
      </p>
    </section>
  )
}

/** A round button under the card: freeze, limit, connect, remove. */
function KeyAction({
  label,
  lit,
  busy,
  disabled,
  onClick,
  children,
}: {
  label: string
  lit?: boolean
  busy?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className={`kd-action${lit ? ' kd-action-lit' : ''}${busy ? ' kd-action-busy' : ''}`}
      aria-pressed={lit === undefined ? undefined : lit}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="kd-disc">{children}</span>
      <span className="kd-action-label">{label}</span>
    </button>
  )
}

/** A tray over the screen: rises from the bottom (a floating panel on wide screens). */
function KeyTray({
  label,
  locked,
  onClose,
  children,
}: {
  label: string
  locked: boolean
  onClose: () => void
  children: (close: () => void) => ReactNode
}) {
  const [closing, setClosing] = useState(false)
  const close = useCallback(() => {
    if (locked) return
    setClosing(true)
    setTimeout(onClose, 240)
  }, [locked, onClose])
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKeyDown)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = overflow
    }
  }, [close])
  return (
    <>
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close"
        className={`w-sheet-scrim${closing ? ' w-sheet-out' : ''}`}
        onClick={close}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={`w-sheet kd-tray${closing ? ' w-sheet-out' : ''}`}
      >
        <button type="button" className="w-sheet-grab" aria-label="Close" onClick={close} />
        {children(close)}
      </div>
    </>
  )
}

/** Limits to pick from in one tap; the steppers move in fives between them. */
const QUICK = [10, 25, 50, 100]
const MAX_LIMIT = 1000

/** "1,250" or "12.50": a limit as the dial shows it. */
const dialUsd = (value: number) =>
  Number.isInteger(value) ? value.toLocaleString('en-US') : value.toFixed(2)

/**
 * A new limit: one big number, nudged in fives or picked in one tap, then set on Tempo with the
 * passkey. Only a key that is on can take one; a frozen key is unfrozen first.
 */
function LimitPicker({
  keyView: key,
  name,
  busy,
  problem,
  onClose,
  onSave,
}: {
  keyView: KeyView
  name: string
  busy: boolean
  problem: string | null
  onClose: () => void
  onSave: (limit: string) => void
}) {
  const current = Number(key.limit)
  const [value, setValue] = useState(current)
  const per = key.period === 'week' ? 'a week' : 'a day'
  const step = (by: number) =>
    setValue((v) => Math.min(MAX_LIMIT, Math.max(5, Math.round(v / 5) * 5 + by)))
  const same = value === current
  return (
    <div className="kd-limit">
      <div className="kd-tray-head">
        <strong>{name}’s limit</strong>
        <button type="button" className="kd-close" aria-label="Close" onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <div className="kd-dial">
        <button
          type="button"
          className="kd-step"
          aria-label="Five dollars less"
          disabled={value <= 5}
          onClick={() => step(-5)}
        >
          <Icon name="minus" size={20} />
        </button>
        <div className="kd-dial-mid">
          <p className="kd-dial-number" aria-live="polite">
            $<Odometer value={dialUsd(value)} />
          </p>
          <span>{per}</span>
        </div>
        <button
          type="button"
          className="kd-step"
          aria-label="Five dollars more"
          disabled={value >= MAX_LIMIT}
          onClick={() => step(5)}
        >
          <Icon name="plus" size={20} />
        </button>
      </div>
      <fieldset className="kd-quick" aria-label="Pick a limit">
        {QUICK.map((amount) => (
          <button
            key={amount}
            type="button"
            aria-pressed={amount === value}
            onClick={() => setValue(amount)}
          >
            ${amount}
          </button>
        ))}
      </fieldset>
      {problem ? (
        <p className="kd-problem" role="alert">
          {problem}
        </p>
      ) : null}
      <button
        type="button"
        className="kd-go"
        disabled={same || busy}
        onClick={() => onSave(String(value))}
      >
        {busy ? `Setting it on ${chainName}…` : `Set it on ${chainName}`}
        <Icon name="face" size={18} />
      </button>
    </div>
  )
}

const PAYMENT_STATUS: Record<KeyPaymentView['status'], { label: string; tone: string }> = {
  paid: { label: 'Paid', tone: 'teal' },
  paying: { label: 'Paying', tone: 'ink' },
  approved: { label: 'Approved', tone: 'teal' },
  pending_approval: { label: 'Asks you', tone: 'coral' },
  denied: { label: 'Refused', tone: 'ink' },
  declined: { label: 'Declined', tone: 'ink' },
  failed: { label: 'Didn’t go', tone: 'ink' },
  expired: { label: 'Lapsed', tone: 'ink' },
}

function PaymentRow({ payment }: { payment: KeyPaymentView }) {
  const status = PAYMENT_STATUS[payment.status]
  const where =
    payment.kind === 'mpp' && payment.origin
      ? new URL(payment.origin).host
      : payment.kind === 'charge'
        ? (payment.description ?? 'A Ren shop')
        : short(payment.to)
  const what =
    payment.kind === 'mpp' ? 'Paid request' : payment.kind === 'charge' ? 'Shop charge' : 'Payment'
  return (
    <div className={`w-entry w-keypay${payment.status === 'paid' ? '' : ' w-keypay-quiet'}`}>
      {payment.kind === 'pay' ? (
        <Avatar name={where} id={payment.to} size={44} />
      ) : (
        <span className="sp-payicon" aria-hidden="true">
          <Icon name={payment.kind === 'mpp' ? 'globe' : 'stall'} size={18} />
        </span>
      )}
      <span className="w-entry-text">
        <span className="w-entry-name">{where}</span>
        <span className="w-entry-sub">
          {payment.reason && payment.status !== 'paid'
            ? payment.reason
            : `${what}, ${new Date(payment.created_at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`}
        </span>
      </span>
      <span className="w-keyrow-end">
        <span className="w-entry-amount">{dollars(payment.amount)}</span>
        <span className={`w-chip w-chip-${status.tone}`}>{status.label}</span>
      </span>
    </div>
  )
}

// ── Making keys ─────────────────────────────────────────────────────────────────────────────

/** The sheet the "new key" flows open in, over the Keys list (or over Home, for the picker). */
export function KeySheet({
  label,
  busy,
  children,
  behind,
  closeTo = '/wallet/keys',
}: {
  label: string
  busy: boolean
  children: ReactNode
  behind?: ReactNode
  closeTo?: string
}) {
  const router = useRouter()
  const [closing, setClosing] = useState(false)
  const close = useCallback(() => {
    if (busy) return
    setClosing(true)
    setTimeout(() => router.push(closeTo), 260)
  }, [busy, router, closeTo])
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKeyDown)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = overflow
    }
  }, [close])
  return (
    <>
      <div aria-hidden="true" inert>
        {behind ?? <KeysScreen />}
      </div>
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close"
        className={`w-sheet-scrim${closing ? ' w-sheet-out' : ''}`}
        onClick={close}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={`w-sheet${closing ? ' w-sheet-out' : ''}`}
      >
        <button type="button" className="w-sheet-grab" aria-label="Close" onClick={close} />
        <Fit>{children}</Fit>
      </div>
    </>
  )
}

function Choice<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div className="w-choice" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        // biome-ignore lint/a11y/useSemanticElements: a pill in a styled one-of group; an <input type="radio"> can't take this shape
        <button
          key={String(option.value)}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          className={`w-choice-item${option.value === value ? ' w-choice-on' : ''}`}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

function Money({
  value,
  onChange,
  label,
}: {
  value: string
  onChange: (value: string) => void
  label: string
}) {
  return (
    <label className="w-moneyin">
      <span>$</span>
      <input
        inputMode="decimal"
        aria-label={label}
        value={value}
        onChange={(e) =>
          onChange(e.target.value.replace(/[^\d.]/g, '').replace(/^(\d*\.\d{0,2}).*$/, '$1'))
        }
      />
    </label>
  )
}

const amountOk = (value: string) => /^\d{1,5}(\.\d{1,2})?$/.test(value) && Number(value) > 0

type Step = 'setup' | 'review' | 'done'

export function AgentSheet() {
  const { keys } = useWallet()
  const router = useRouter()
  const [step, setStep] = useState<Step>('setup')
  const [label, setLabel] = useState('')
  const [limit, setLimit] = useState('20')
  const [period, setPeriod] = useState<'day' | 'week'>('day')
  const [perPayment, setPerPayment] = useState('5')
  // Home's agent card can hand over the daily limit picked there.
  useEffect(() => {
    const picked = new URLSearchParams(window.location.search).get('limit')
    if (picked && amountOk(picked)) setLimit(picked)
  }, [])
  const [approveAbove, setApproveAbove] = useState('1')
  const [days, setDays] = useState(30)
  const [onlyListed, setOnlyListed] = useState(false)
  const [listed, setListed] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [made, setMade] = useState<{ id: string; token: string; ms: number } | null>(null)

  useEffect(() => {
    if (keys.status === 'signed-out') void keys.signInOnce().catch(() => {})
  }, [keys])

  const payees = useMemo(() => {
    const found = listed
      .split(/[\s,]+/)
      .filter((a) => isAddress(a))
      .map((a) => getAddress(a) as Address)
    return [...new Set(found)]
  }, [listed])
  const askNever = Number(approveAbove) >= Number(perPayment)
  const setupProblem = !label.trim()
    ? 'Give it a name'
    : !amountOk(limit) || !amountOk(perPayment)
      ? 'Set its limits'
      : Number(perPayment) > Number(limit)
        ? 'A payment can’t be more than its limit'
        : !(Number(approveAbove) >= 0)
          ? 'Set when it asks you'
          : onlyListed && payees.length === 0
            ? 'Add a wallet it may pay'
            : null

  const go = async () => {
    setBusy(true)
    setProblem(null)
    const started = Date.now()
    try {
      const result = await keys.createAgent({
        label: label.trim(),
        limit,
        period,
        days,
        perPayment,
        approveAbove: askNever ? perPayment : approveAbove,
        payees: onlyListed ? payees : 'anyone',
      })
      await wait(Math.max(0, 900 - (Date.now() - started)))
      setMade({ id: result.key.id, token: result.token, ms: result.ms })
      setStep('done')
    } catch (error) {
      setProblem(moveProblem(error, 'It didn’t go through. Nothing changed.'))
    } finally {
      setBusy(false)
    }
  }

  const ends = new Date(Date.now() + days * 86_400_000).toLocaleDateString([], {
    day: 'numeric',
    month: 'long',
  })
  const command =
    made && keys.connect
      ? `claude mcp add --transport http ren ${keys.connect.mcp_url} --header "Authorization: Bearer ${made.token}"`
      : null

  return (
    <KeySheet label="New agent key" busy={busy}>
      <div key={step} className="w-sheet-step">
        {step === 'setup' ? (
          <div className="w-keyform">
            <div className="w-sheet-top">
              <span className="w-keybadge w-keybadge-agent" aria-hidden="true">
                <Icon name="code" size={18} />
              </span>
              <span className="w-sheet-who">
                <strong>New agent key</strong>
                <small>For Claude, or any AI agent that pays</small>
              </span>
            </div>
            <label className="w-field">
              <span>Name</span>
              <input
                value={label}
                maxLength={40}
                placeholder="Research agent"
                onChange={(e) => setLabel(e.target.value)}
              />
            </label>
            <div className="w-field">
              <span>It can spend</span>
              <div className="w-field-row">
                <Money value={limit} onChange={setLimit} label="Limit" />
                <Choice
                  label="Renews"
                  value={period}
                  onChange={setPeriod}
                  options={[
                    { value: 'day', label: 'a day' },
                    { value: 'week', label: 'a week' },
                  ]}
                />
              </div>
            </div>
            <div className="w-field">
              <span>Most one payment can be</span>
              <Money value={perPayment} onChange={setPerPayment} label="Most per payment" />
            </div>
            <div className="w-field">
              <span>Ask me first above</span>
              <div className="w-field-row">
                <Money
                  value={askNever ? perPayment : approveAbove}
                  onChange={setApproveAbove}
                  label="Ask above"
                />
                <Choice
                  label="Asking"
                  value={askNever ? 'never' : 'ask'}
                  onChange={(v) =>
                    setApproveAbove(
                      v === 'never' ? perPayment : String(Math.min(1, Number(perPayment))),
                    )
                  }
                  options={[
                    { value: 'ask', label: 'Ask' },
                    { value: 'never', label: 'Never ask' },
                  ]}
                />
              </div>
            </div>
            <div className="w-field">
              <span>It lasts</span>
              <Choice
                label="Lasts"
                value={days}
                onChange={setDays}
                options={[
                  { value: 1, label: '1 day' },
                  { value: 7, label: '7 days' },
                  { value: 30, label: '30 days' },
                  { value: 90, label: '90 days' },
                ]}
              />
            </div>
            <div className="w-field">
              <span>It may pay</span>
              <Choice
                label="Payees"
                value={onlyListed ? 'listed' : 'anyone'}
                onChange={(v) => setOnlyListed(v === 'listed')}
                options={[
                  { value: 'anyone', label: 'Anyone' },
                  { value: 'listed', label: 'Only wallets I list' },
                ]}
              />
              {onlyListed ? (
                <textarea
                  className="w-field-area"
                  rows={3}
                  placeholder="0x… one wallet a line"
                  value={listed}
                  onChange={(e) => setListed(e.target.value)}
                />
              ) : null}
            </div>
            <button
              type="button"
              className="pill pill-block"
              data-tone="ink"
              disabled={Boolean(setupProblem)}
              onClick={() => setStep('review')}
            >
              <span className="pill-label">{setupProblem ?? 'Review'}</span>
              <span className="pill-cap">
                <Icon name="arrow" size={18} />
              </span>
            </button>
          </div>
        ) : null}

        {step === 'review' ? (
          <div>
            <div className="w-sheet-top">
              <button
                type="button"
                className="round"
                aria-label="Change it"
                disabled={busy}
                onClick={() => setStep('setup')}
              >
                <Icon name="back" size={20} />
              </button>
              <strong className="w-sheet-title">
                {busy ? 'Making the key' : 'Check and create'}
              </strong>
            </div>
            <div className="w-sheet-sum">
              <strong>{label.trim()}</strong>
              <span>
                Up to {dollars(limit)} a {period}, until {ends}
              </span>
            </div>
            <dl className="w-facts">
              <Fact
                label={`${chainName} enforces`}
                value={`${dollars(limit)} a ${period}, dollars only`}
                icon="lock"
                hint={`Ends ${ends}. Not even Ren can raise it.`}
              />
              <Fact
                label="Ren checks"
                value={`${dollars(perPayment)} a payment at most`}
                hint={askNever ? 'Never asks you first' : `Asks you above ${dollars(approveAbove)}`}
              />
              <Fact
                label="May pay"
                value={
                  onlyListed ? `${payees.length} wallet${payees.length === 1 ? '' : 's'}` : 'Anyone'
                }
              />
              <Fact label="Fee" value="$0.00, Ren covers it" />
            </dl>
            {problem ? (
              <p className="w-sheet-problem" role="alert">
                <Icon name="info" size={18} />
                {problem}
              </p>
            ) : null}
            <SlideToSend
              label={problem ? 'Slide to try again' : 'Slide to create the key'}
              busy={busy}
              busyLabel="Creating"
              onSend={() => void go()}
            />
            <p className="w-fine w-center">
              {sessionCovers(0n)
                ? 'Your wallet is open, so this one needs no passkey.'
                : 'Your passkey approves it.'}
            </p>
          </div>
        ) : null}

        {step === 'done' && made ? (
          <div className="w-sheet-sent w-keydone">
            <div className="w-sheet-cheer">
              <Art name="reni-key" size={130} />
              <Art name="sparkle-4" size={26} className="w-spark w-spark-1" />
              <Art name="sparkle-8" size={30} className="w-spark w-spark-2" />
            </div>
            <h2>{label.trim()} is ready</h2>
            <p>
              Its key is on {chainName}. Give your agent this token: it’s shown once, so copy it
              now.
            </p>
            <div className="w-snippet w-snippet-token">
              <code>{made.token}</code>
              <CopyButton text={made.token} label="Copy" />
            </div>
            {command ? (
              <>
                <p className="w-fine">Connect Claude Code in one line:</p>
                <div className="w-snippet">
                  <code>{command}</code>
                  <CopyButton text={command} label="Copy" />
                </div>
              </>
            ) : null}
            <span className="w-sheet-time">
              <Icon name="bolt" size={16} />
              On {chainName} in {(made.ms / 1000).toFixed(2)} s
            </span>
            <button
              type="button"
              className="pill pill-block"
              data-tone="ink"
              onClick={() => router.push(`/wallet/keys/${made.id}`)}
            >
              <span className="pill-label">Done</span>
              <span className="pill-cap">
                <Icon name="check" size={18} />
              </span>
            </button>
          </div>
        ) : null}
      </div>
    </KeySheet>
  )
}

export function AllowanceSheet() {
  const { keys, profile } = useWallet()
  const router = useRouter()
  const [step, setStep] = useState<Step>('setup')
  const [label, setLabel] = useState('')
  const [limit, setLimit] = useState('30')
  const [period, setPeriod] = useState<'day' | 'week'>('week')
  const [days, setDays] = useState(30)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [made, setMade] = useState<{ id: string; link: string } | null>(null)

  useEffect(() => {
    if (keys.status === 'signed-out') void keys.signInOnce().catch(() => {})
  }, [keys])

  const setupProblem = !label.trim() ? 'Say who it’s for' : !amountOk(limit) ? 'Set how much' : null
  const go = async () => {
    setBusy(true)
    setProblem(null)
    try {
      const result = await keys.createAllowance({ label: label.trim(), limit, period, days })
      setMade({ id: result.key.id, link: result.link })
      setStep('done')
    } catch (error) {
      setProblem(moveProblem(error, 'It didn’t go through. Nothing changed.'))
    } finally {
      setBusy(false)
    }
  }
  const ends = new Date(Date.now() + days * 86_400_000).toLocaleDateString([], {
    day: 'numeric',
    month: 'long',
  })
  const from = profile?.name && !profile.name.startsWith('0x') ? profile.name : 'Someone'

  return (
    <KeySheet label="Give an allowance" busy={busy}>
      <div key={step} className="w-sheet-step">
        {step === 'setup' ? (
          <div className="w-keyform">
            <div className="w-sheet-top">
              <span className="w-keybadge w-keybadge-allowance" aria-hidden="true">
                <Icon name="user" size={18} />
              </span>
              <span className="w-sheet-who">
                <strong>Give an allowance</strong>
                <small>They spend from your dollars, up to a limit</small>
              </span>
            </div>
            <label className="w-field">
              <span>Who it’s for</span>
              <input
                value={label}
                maxLength={40}
                placeholder="Mum"
                onChange={(e) => setLabel(e.target.value)}
              />
            </label>
            <div className="w-field">
              <span>They can spend</span>
              <div className="w-field-row">
                <Money value={limit} onChange={setLimit} label="Limit" />
                <Choice
                  label="Renews"
                  value={period}
                  onChange={setPeriod}
                  options={[
                    { value: 'week', label: 'a week' },
                    { value: 'day', label: 'a day' },
                  ]}
                />
              </div>
            </div>
            <div className="w-field">
              <span>For</span>
              <Choice
                label="Lasts"
                value={days}
                onChange={setDays}
                options={[
                  { value: 7, label: '7 days' },
                  { value: 30, label: '30 days' },
                  { value: 90, label: '90 days' },
                ]}
              />
            </div>
            <button
              type="button"
              className="pill pill-block"
              data-tone="ink"
              disabled={Boolean(setupProblem)}
              onClick={() => setStep('review')}
            >
              <span className="pill-label">{setupProblem ?? 'Review'}</span>
              <span className="pill-cap">
                <Icon name="arrow" size={18} />
              </span>
            </button>
          </div>
        ) : null}

        {step === 'review' ? (
          <div>
            <div className="w-sheet-top">
              <button
                type="button"
                className="round"
                aria-label="Change it"
                disabled={busy}
                onClick={() => setStep('setup')}
              >
                <Icon name="back" size={20} />
              </button>
              <strong className="w-sheet-title">Check and make the link</strong>
            </div>
            <div className="w-sheet-sum">
              <strong>
                {dollars(limit)} a {period}
              </strong>
              <span>
                For {label.trim()}, until {ends}
              </span>
            </div>
            <dl className="w-facts">
              <Fact
                label="How"
                value="A link you send them"
                hint="They open it in Ren and accept on their phone"
              />
              <Fact
                label="Then"
                value="You switch it on"
                hint="With your passkey, once they’ve accepted"
              />
              <Fact
                label={`${chainName} enforces`}
                value={`${dollars(limit)} a ${period}, dollars only`}
                icon="lock"
              />
            </dl>
            {problem ? (
              <p className="w-sheet-problem" role="alert">
                <Icon name="info" size={18} />
                {problem}
              </p>
            ) : null}
            <SlideToSend
              label="Slide to make the link"
              busy={busy}
              busyLabel="Making"
              onSend={() => void go()}
            />
          </div>
        ) : null}

        {step === 'done' && made ? (
          <div className="w-sheet-sent">
            <div className="w-sheet-cheer">
              <Art name="reni-wave" size={130} />
            </div>
            <h2>Send it to {label.trim()}</h2>
            <p>
              When they open it in Ren and accept, you’ll switch it on here. The link works once,
              for seven days.
            </p>
            <ShareButton
              title="An allowance on Ren"
              text={`${from} gave you an allowance on Ren: ${dollars(limit)} a ${period}. Open this to accept it:`}
              url={made.link}
              label="Send the link"
            />
            <div className="w-snippet">
              <code>{made.link}</code>
              <CopyButton text={made.link} label="Copy" />
            </div>
            <button
              type="button"
              className="w-textbutton"
              onClick={() => router.push(`/wallet/keys/${made.id}`)}
            >
              Done
            </button>
          </div>
        ) : null}
      </div>
    </KeySheet>
  )
}
