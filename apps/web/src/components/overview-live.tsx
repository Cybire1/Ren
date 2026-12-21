'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { Icon } from '@/components/brand'
import type { PaymentIntent, Summary, Terminal } from '@/lib/api'
import { ago, usd } from '@/lib/format'
import { PairSheet } from './pair-sheet'
import { ShopDay } from './shop-day'
import { Sources } from './sources'
import { Tape } from './tape'

/**
 * The overview, kept live: the total rolls, new payments print on the tape, and the day's
 * bars and each phone's takings follow within a couple of seconds.
 */
export function OverviewLive({
  initialSummary,
  initialIntents,
  initialTerminals,
  hasWebhook,
}: {
  initialSummary: Summary
  initialIntents: PaymentIntent[]
  initialTerminals: Terminal[]
  hasWebhook: boolean
}) {
  const [summary, setSummary] = useState(initialSummary)
  const [intents, setIntents] = useState(initialIntents)
  const [terminals, setTerminals] = useState(initialTerminals)
  const [connected, setConnected] = useState(true)
  const [pairing, setPairing] = useState(false)
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const [hop, setHop] = useState(0)
  const seen = useRef(new Set(initialIntents.map((i) => `${i.id}:${i.status}`)))
  const [, setNow] = useState(0)

  useEffect(() => {
    let cancelled = false
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    const tick = async () => {
      try {
        const response = await fetch(`/api/feed?tz=${encodeURIComponent(tz)}`)
        if (response.status === 401) return window.location.assign('/signin?expired=1')
        if (!response.ok) throw new Error(String(response.status))
        const data = (await response.json()) as {
          summary: Summary
          intents: PaymentIntent[]
          terminals: Terminal[]
        }
        if (cancelled) return
        const landed = data.intents.filter((i) => !seen.current.has(`${i.id}:${i.status}`))
        for (const intent of data.intents) seen.current.add(`${intent.id}:${intent.status}`)
        setSummary(data.summary)
        setIntents(data.intents)
        setTerminals(data.terminals)
        setConnected(true)
        if (landed.length) {
          setFresh(new Set(landed.map((i) => i.id)))
          if (landed.some((i) => i.status === 'paid')) setHop((n) => n + 1)
        }
      } catch {
        if (!cancelled) setConnected(false)
      }
      setNow(Date.now()) // keeps "3 min ago" honest
    }
    tick()
    const id = setInterval(tick, 2000)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [])

  const stallToday = (summary.by_stall ?? []).reduce((sum, s) => sum + Number(s.total), 0)

  const steps = [
    {
      done: terminals.length > 0,
      short: 'Phone paired',
      cta: 'Pair a phone',
      action: () => setPairing(true),
    },
    {
      done: summary.all_time.count > 0,
      short: 'First payment',
      cta: 'Start a charge',
      href: '/charge',
    },
    {
      done: hasWebhook,
      short: 'Webhook added',
      cta: 'Add a webhook',
      href: '/dashboard/developers',
    },
  ]
  const next = steps.find((s) => !s.done)
  const doneCount = steps.filter((s) => s.done).length + 1

  return (
    <div className="ov sd">
      <header className="sd-head">
        <div>
          <h1>{summary.merchant.name}</h1>
          <p>
            {new Date().toLocaleDateString([], {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            })}
            {summary.last_paid_at ? ` · last sale ${ago(summary.last_paid_at)}` : ''}
          </p>
        </div>
      </header>

      <ShopDay summary={summary} />

      {next ? (
        <section className="setup" aria-label="Get set up">
          <p>
            <strong>
              {doneCount} of {steps.length + 1} set up
            </strong>
          </p>
          <ol className="setup-steps">
            {[{ done: true, short: 'Shop opened' }, ...steps].map((step) => (
              <li key={step.short} data-done={step.done ? 'true' : undefined}>
                <span className="setup-check" aria-hidden="true">
                  {step.done ? <Icon name="check" size={12} /> : null}
                </span>
                {step.short}
                <span className="sr-only">{step.done ? ', done' : ', to do'}</span>
              </li>
            ))}
          </ol>
          {next.href ? (
            <Link href={next.href} className="mini mini-ink">
              {next.cta} <Icon name="arrow" size={14} />
            </Link>
          ) : (
            <button type="button" className="mini mini-ink" onClick={next.action}>
              {next.cta} <Icon name="arrow" size={14} />
            </button>
          )}
        </section>
      ) : null}

      <div className="sd-tiles">
        <Link href="/dashboard/payments?status=requires_payment" className="sd-tile">
          <span className="sd-tile-icon" aria-hidden="true">
            <Icon name="clock" size={20} />
          </span>
          <strong>
            {summary.open_intents > 0 ? `${summary.open_intents} waiting` : 'Waiting'}
          </strong>
          <span>{summary.open_intents > 0 ? 'Charges not paid yet' : 'Every charge is paid'}</span>
        </Link>
        <Link href="/dashboard/stalls" className="sd-tile">
          <span className="sd-tile-icon" aria-hidden="true">
            <Icon name="stall" size={20} />
          </span>
          <strong>{usd(stallToday)}</strong>
          <span>From your stall pages today</span>
        </Link>
      </div>

      <Sources
        terminals={terminals}
        byTerminal={summary.by_terminal}
        byStall={summary.by_stall ?? []}
        onAdd={() => setPairing(true)}
      />

      <Tape intents={intents} fresh={fresh} connected={connected} hop={hop} />

      {pairing ? (
        <PairSheet
          known={terminals.map((t) => t.id)}
          onPaired={(list) => setTerminals(list)}
          onClose={() => setPairing(false)}
        />
      ) : null}
    </div>
  )
}
