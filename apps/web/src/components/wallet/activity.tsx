'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { Icon } from '@/components/brand'
import { chainName, explorerName, onTempo } from '@/lib/chain'
import { baseToNumber, formatLocal, formatUsd } from '@/lib/wallet/money'
import { type Entry, isUnnamed, useWallet } from './provider'
import { Avatar, EntryBadge, EntryRow, incoming, signed } from './ui'

/** A screen's title, with the way back. */
export function ScreenHead({
  title,
  back = '/wallet',
  onBack,
  children,
}: {
  title: string
  back?: string
  /** A step back within the screen itself, rather than to another page. */
  onBack?: () => void
  children?: React.ReactNode
}) {
  return (
    <div className="w-head">
      {onBack ? (
        <button type="button" className="round" aria-label="Back" onClick={onBack}>
          <Icon name="back" size={20} />
        </button>
      ) : (
        <Link href={back} className="round" aria-label="Back">
          <Icon name="back" size={20} />
        </Link>
      )}
      <h1>{title}</h1>
      <span className="w-head-end">{children}</span>
    </div>
  )
}

const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

const monthOf = (at: number) => {
  const d = new Date(at)
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime()
}
const addMonths = (start: number, n: number) => {
  const d = new Date(start)
  return new Date(d.getFullYear(), d.getMonth() + n, 1).getTime()
}
const net = (e: Entry) => (incoming(e) ? BigInt(e.amount) : -BigInt(e.amount))

/** A day's net in a calendar cell: cents under $100, whole dollars to $999, then $1.2k. */
function compact(value: bigint) {
  const n = Math.abs(Number(value)) / 1e6
  const sign = value < 0n ? '−' : '+'
  if (n >= 1000) return `${sign}$${(n / 1000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/, '')}k`
  if (n >= 100) return `${sign}$${Math.round(n)}`
  return `${sign}$${n.toFixed(2)}`
}

function dayTitle(at: number) {
  const d = new Date(at)
  const date = d.toLocaleDateString([], { day: 'numeric', month: 'long' })
  if (d.toDateString() === new Date().toDateString()) return `Today, ${date}`
  if (d.toDateString() === new Date(Date.now() - 86_400_000).toDateString())
    return `Yesterday, ${date}`
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })
}

/**
 * Everything that moved, the app's Activity, as a month: each day of the calendar shows who its
 * biggest payment was with and what the day came to; pick a day for its payments. It's Ren's
 * record of the chain, so it's the same history on every device.
 */
export function Activity() {
  const { activity, activityLoaded, activityUnread, profile, rates } = useWallet()
  const locked = activity.some((e) => e.locked)
  const thisMonth = monthOf(Date.now())
  const [month, setMonth] = useState(thisMonth)
  const [picked, setPicked] = useState<number | null>(null)
  const first = useMemo(
    () => activity.reduce((m, e) => Math.min(m, monthOf(e.at)), thisMonth),
    [activity, thisMonth],
  )
  const next = addMonths(month, 1)

  const { inn, out, days } = useMemo(() => {
    let inn = 0n
    let out = 0n
    const days = new Map<number, { entries: Entry[]; net: bigint; biggest: Entry }>()
    for (const e of activity) {
      if (e.at < month || e.at >= next) continue
      if (incoming(e)) inn += BigInt(e.amount)
      else out += BigInt(e.amount)
      const k = new Date(e.at).getDate()
      const day = days.get(k)
      if (!day) days.set(k, { entries: [e], net: net(e), biggest: e })
      else {
        day.entries.push(e)
        day.net += net(e)
        if (BigInt(e.amount) > BigInt(day.biggest.amount)) day.biggest = e
      }
    }
    return { inn, out, days }
  }, [activity, month, next])

  const date = new Date(month)
  const length = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  const lead = (date.getDay() + 6) % 7
  const today = month === thisMonth ? new Date().getDate() : null
  const latest = [...days.keys()].reduce((m, d) => Math.max(m, d), 0)
  const selected = picked ?? (latest || today || 1)
  const day = days.get(selected)
  const title = date.toLocaleDateString(
    [],
    date.getFullYear() === new Date().getFullYear()
      ? { month: 'long' }
      : { month: 'long', year: 'numeric' },
  )
  const go = (n: number) => {
    setMonth(addMonths(month, n))
    setPicked(null)
  }
  const balance = inn - out

  return (
    <div className="w-screen">
      <ScreenHead title="Activity" />

      <section
        className="w-cal"
        aria-label={`${title}: ${formatUsd(inn)} in, ${formatUsd(out)} out`}
      >
        <div className="w-cal-head">
          <h2>{title}</h2>
          <span className="w-cal-arrows">
            <button
              type="button"
              className="round"
              aria-label="Month before"
              disabled={month <= first}
              onClick={() => go(-1)}
            >
              <Icon name="back" size={18} />
            </button>
            <button
              type="button"
              className="round"
              aria-label="Month after"
              disabled={month >= thisMonth}
              onClick={() => go(1)}
            >
              <Icon name="chevron" size={18} />
            </button>
          </span>
        </div>
        <p className="w-cal-totals">
          <span>
            In <b className="w-in">{formatUsd(inn)}</b>
          </span>
          <span>
            Out <b>{formatUsd(out)}</b>
          </span>
          {profile && profile.currency !== 'USD' && balance !== 0n ? (
            <span>
              ≈{' '}
              {formatLocal(
                baseToNumber(balance < 0n ? -balance : balance),
                profile.currency,
                rates,
              )}{' '}
              net
            </span>
          ) : null}
        </p>

        <div className="w-cal-grid">
          {WEEK.map((d, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the week's letters repeat, their place is the key
            <span key={i} className="w-cal-dow" aria-hidden="true">
              {d}
            </span>
          ))}
          {Array.from({ length: lead }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: blank cells before the first, nothing else to key by
            <span key={`lead${i}`} aria-hidden="true" />
          ))}
          {Array.from({ length }, (_, i) => {
            const n = i + 1
            const info = days.get(n)
            const future = today !== null && n > today
            const label = new Date(date.getFullYear(), date.getMonth(), n).toLocaleDateString([], {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            })
            return (
              <button
                key={n}
                type="button"
                className={`w-cal-day${info ? ' w-cal-busy' : ''}${n === today ? ' w-cal-today' : ''}`}
                aria-pressed={n === selected}
                aria-current={n === today ? 'date' : undefined}
                aria-label={
                  info
                    ? `${label}, ${info.entries.length} ${info.entries.length === 1 ? 'payment' : 'payments'}, ${formatUsd(info.net, { sign: true })}`
                    : `${label}, nothing`
                }
                disabled={future}
                onClick={() => setPicked(n)}
              >
                <span className="w-cal-n">{n}</span>
                {info ? (
                  <>
                    <EntryBadge entry={info.biggest} size={20} />
                    <span className={`w-cal-net${info.net > 0n ? ' w-in' : ''}`}>
                      {compact(info.net)}
                    </span>
                  </>
                ) : null}
              </button>
            )
          })}
        </div>
      </section>

      {locked ? <ReadNotes /> : null}

      {activity.length === 0 && !activityLoaded ? (
        activityUnread ? (
          <div className="w-empty">
            <strong>Your history didn’t load</strong>
            <span>Ren keeps trying. Your money is where it was.</span>
          </div>
        ) : (
          <div className="w-loading" aria-busy="true" />
        )
      ) : activity.length === 0 ? (
        <div className="w-empty">
          <strong>Nothing here yet</strong>
          <span>Pay a shop or send money and it shows up here.</span>
        </div>
      ) : (
        <section className="w-day" aria-live="polite">
          <div className="w-day-head">
            <h2>{dayTitle(new Date(date.getFullYear(), date.getMonth(), selected).getTime())}</h2>
            {day ? (
              <span className={day.net > 0n ? 'w-in' : undefined}>
                {formatUsd(day.net, { sign: true })}
              </span>
            ) : null}
          </div>
          <div className="w-day-card">
            {day ? (
              day.entries.map((e) => <EntryRow key={e.id} entry={e} />)
            ) : (
              <p className="w-day-none">Nothing moved this day.</p>
            )}
          </div>
        </section>
      )}
    </div>
  )
}

const verb = { paid: 'Paid', sent: 'Sent', received: 'Received', added: 'Added' } as const
const direction = { paid: 'to', sent: 'to', received: 'from', added: 'from' } as const

/** One payment, as a receipt: who, what for, when, how long it took, what it cost, and proof on the chain's explorer. */
export function Receipt({ id }: { id: string }) {
  const { activity, renameContact } = useWallet()
  const entry = activity.find((e) => e.id === id || e.txHash.toLowerCase() === id.toLowerCase())
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')

  if (!entry)
    return (
      <div className="w-screen">
        <ScreenHead title="Receipt" back="/wallet/activity" />
        <div className="w-empty">
          <strong>Looking for this payment</strong>
          <span>
            It shows here as soon as Ren’s record of {chainName} has it, usually within a second or
            two.
          </span>
        </div>
      </div>
    )

  const person = entry.kind === 'sent' || entry.kind === 'received'
  const fee =
    entry.kind === 'paid'
      ? '$0.00, covered by Ren'
      : entry.kind === 'sent'
        ? '$0.00, covered by Ren'
        : '$0.00'
  return (
    <div className="w-screen">
      <ScreenHead title="Receipt" back="/wallet/activity" />
      <article className="w-receipt">
        <div className="w-receipt-top">
          {person ? (
            <Avatar name={entry.name} id={entry.address} size={64} />
          ) : (
            <EntryBadge entry={entry} size={64} />
          )}
          <span className="w-receipt-verb">
            {verb[entry.kind]} {direction[entry.kind]}
          </span>
          {person && naming ? (
            <form
              className="w-receipt-rename"
              onSubmit={(e) => {
                e.preventDefault()
                if (entry.address && name.trim()) renameContact(entry.address, name)
                setNaming(false)
              }}
            >
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Their name"
                maxLength={40}
                aria-label="Their name"
              />
              <button type="submit" className="mini mini-ink">
                Save
              </button>
            </form>
          ) : (
            <strong className="w-receipt-name">
              {entry.name}
              {person ? (
                <button
                  type="button"
                  className="w-receipt-pen"
                  aria-label={isUnnamed(entry.name) ? 'Add their name' : 'Rename'}
                  onClick={() => {
                    setName(isUnnamed(entry.name) ? '' : entry.name)
                    setNaming(true)
                  }}
                >
                  <Icon name="pen" size={14} />
                </button>
              ) : null}
            </strong>
          )}
          <span className={`w-receipt-amount${incoming(entry) ? ' w-in' : ''}`}>
            {signed(entry)}
          </span>
        </div>
        <dl className="w-receipt-rows">
          <div>
            <dt>When</dt>
            <dd>
              {new Date(entry.at).toLocaleString([], {
                day: 'numeric',
                month: 'long',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </dd>
          </div>
          {entry.private || entry.locked ? (
            <div className="w-receipt-note">
              <dt>
                <Icon name="lock" size={14} /> Private note
              </dt>
              <dd>
                {entry.locked ? <ReadNotes inline /> : entry.detail}
                <small>
                  {entry.locked
                    ? 'Sealed for the two of you. Your passkey opens it.'
                    : entry.private === 'both'
                      ? 'Sealed: only the two of you can read it'
                      : 'Sealed: only you can read it'}
                </small>
              </dd>
            </div>
          ) : (
            <div>
              <dt>For</dt>
              <dd>{entry.detail}</dd>
            </div>
          )}
          {entry.ms ? (
            <div>
              <dt>Took</dt>
              <dd>{(entry.ms / 1000).toFixed(1)} seconds</dd>
            </div>
          ) : null}
          <div>
            <dt>Fee</dt>
            <dd>{fee}</dd>
          </div>
          <div>
            <dt>Amount</dt>
            <dd>
              {formatUsd(BigInt(entry.amount))} {onTempo ? 'OUSD' : 'AUSD'}
            </dd>
          </div>
        </dl>
        {entry.explorer ? (
          <a className="w-receipt-proof" href={entry.explorer} target="_blank" rel="noreferrer">
            View on {explorerName} <Icon name="external" size={16} />
          </a>
        ) : null}
      </article>
      {person && entry.address ? (
        <Link
          href={`/wallet/send/${entry.address}?name=${encodeURIComponent(entry.name)}`}
          className="pill pill-block w-receipt-again"
          data-tone="coral"
        >
          <span className="pill-label">
            {entry.kind === 'received'
              ? `Send some back to ${entry.name.split(' ')[0]}`
              : `Send ${entry.name.split(' ')[0]} more`}
          </span>
          <span className="pill-cap">
            <Icon name="send" size={18} />
          </span>
        </Link>
      ) : null}
    </div>
  )
}

/** Private notes stay sealed after a reload (their key lives in memory); the passkey opens them. */
function ReadNotes({ inline }: { inline?: boolean }) {
  const { readNotes } = useWallet()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const read = async () => {
    setBusy(true)
    setProblem(null)
    try {
      await readNotes()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Your passkey didn’t open them.')
    } finally {
      setBusy(false)
    }
  }
  if (inline)
    return (
      <button type="button" className="textlink" onClick={() => void read()} disabled={busy}>
        {busy ? 'Opening…' : 'Read it'}
      </button>
    )
  return (
    <div className="w-notes-locked">
      <span className="w-notes-locked-icon">
        <Icon name="lock" size={18} />
      </span>
      <span className="w-notes-locked-text">
        <strong>Private notes are sealed</strong>
        <small>
          {problem ??
            'Only you and the people you pay can read them. Your passkey opens them here.'}
        </small>
      </span>
      <button
        type="button"
        className="w-notes-locked-btn"
        onClick={() => void read()}
        disabled={busy}
      >
        {busy ? 'Opening…' : 'Read'}
      </button>
    </div>
  )
}
