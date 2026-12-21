'use client'

import { useState } from 'react'
import type { Summary } from '@/lib/api'
import { usd } from '@/lib/format'
import { Odometer } from './odometer'

const hourName = (h: number) =>
  h === 0 ? '12 am' : h < 12 ? `${h} am` : h === 12 ? '12 pm' : `${h - 12} pm`

interface Bar {
  key: string
  value: number
  count: number
  state: 'past' | 'now' | 'future'
  label: string | null
  tip: string
}

/**
 * The shop's day on one card: what came in, how many sales and the busiest hour, then the hours
 * as bars with the busiest in raspberry. Week swaps in the last seven days, best day in raspberry.
 */
export function ShopDay({ summary }: { summary: Summary }) {
  const [range, setRange] = useState<'today' | 'week'>('today')
  const now = new Date().getHours()

  let bars: Bar[]
  if (range === 'today') {
    const active = summary.hourly.filter((h) => h.count > 0).map((h) => h.hour)
    const start = Math.min(8, now, ...active)
    const end = Math.min(23, Math.max(18, now + 1, ...active))
    bars = summary.hourly
      .filter((h) => h.hour >= start && h.hour <= end)
      .map((h) => ({
        key: String(h.hour),
        value: Number(h.total),
        count: h.count,
        state: h.hour < now ? 'past' : h.hour === now ? 'now' : 'future',
        label: h.hour === start || h.hour === end || h.hour === 12 ? hourName(h.hour) : null,
        tip: `${hourName(h.hour)} to ${hourName((h.hour + 1) % 24)}`,
      }))
  } else {
    const days = summary.daily.slice(-7)
    bars = days.map((d, i) => {
      const date = new Date(`${d.date}T12:00:00`)
      return {
        key: d.date,
        value: Number(d.total),
        count: d.count,
        state: i === days.length - 1 ? 'now' : 'past',
        label: date.toLocaleDateString([], { weekday: 'short' }),
        tip: date.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }),
      }
    })
  }

  const max = Math.max(...bars.map((b) => b.value), 0)
  const best = max > 0 ? bars.findIndex((b) => b.value === max) : -1
  const total =
    range === 'today' ? Number(summary.today.total) : bars.reduce((s, b) => s + b.value, 0)
  const sales = range === 'today' ? summary.today.count : bars.reduce((n, b) => n + b.count, 0)
  const bestBar = best >= 0 ? bars[best] : undefined
  const [whole, cents] = usd(total).split('.')

  return (
    <section className="sd-card" aria-label={range === 'today' ? 'Taken today' : 'This week'}>
      <div className="sd-card-top">
        <p className="sd-amount">
          <Odometer value={whole ?? '$0'} />
          <span className="sd-cents">
            .<Odometer value={cents ?? '00'} />
          </span>
        </p>
        <fieldset className="sd-seg" aria-label="Range">
          <button type="button" aria-pressed={range === 'today'} onClick={() => setRange('today')}>
            Today
          </button>
          <button type="button" aria-pressed={range === 'week'} onClick={() => setRange('week')}>
            Week
          </button>
        </fieldset>
      </div>
      <p className="sd-sub">
        {sales === 0
          ? range === 'today'
            ? 'No sales yet today'
            : 'No sales this week yet'
          : `${sales} ${sales === 1 ? 'sale' : 'sales'}${
              bestBar
                ? range === 'today'
                  ? ` · busiest ${bestBar.tip.split(' to ')[0]}`
                  : ` · best day ${new Date(`${bestBar.key}T12:00:00`).toLocaleDateString([], { weekday: 'long' })}`
                : ''
            }`}
      </p>
      <ol
        className="sd-bars"
        data-range={range}
        style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}
      >
        {bars.map((b, i) => {
          const height =
            b.state === 'future' || max === 0
              ? 0
              : Math.max((b.value / max) * 100, b.value > 0 ? 6 : 0)
          return (
            <li
              key={b.key}
              className="sd-bar"
              data-state={b.state}
              data-best={i === best ? 'true' : undefined}
              aria-label={`${b.tip}: ${usd(b.value)}, ${b.count} ${b.count === 1 ? 'sale' : 'sales'}`}
            >
              <span className="sd-col">
                {height > 0 ? <i style={{ height: `${height}%` }} /> : null}
              </span>
              <small>{b.label ?? ' '}</small>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
