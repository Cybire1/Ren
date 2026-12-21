'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { Icon, type IconName } from '@/components/brand'
import { Odometer } from '@/components/odometer'
import { formatUsd } from '@/lib/wallet/money'

/**
 * Home's raspberry field for a screen of its own, as on the iPhone (apps/mobile
 * src/ui/ScreenField.tsx): a back button and the screen's name in white, then whatever the screen
 * leads with. `night` is the same field taken almost to black, for the private balance. The rest of
 * the screen rides up over it in a `Sheet`. On a desk the field spans the page, as Home's does.
 */
export function ScreenField({
  title,
  tone = 'raspberry',
  back = '/wallet',
  children,
}: {
  title: string
  tone?: 'raspberry' | 'night'
  back?: string
  children: ReactNode
}) {
  return (
    <section className={`hf sf sf-${tone}`} aria-label={title}>
      <div className="sf-bar">
        <Link href={back} className="hf-glass sf-back" aria-label="Back">
          <Icon name="back" size={20} />
        </Link>
        <h1>{title}</h1>
        <span aria-hidden="true" />
      </div>
      {children}
    </section>
  )
}

/** The screen under the field, a page with the field above it. */
export function FieldPage({ tone, children }: { tone?: 'night'; children: ReactNode }) {
  return <div className={`w-screen hf-page${tone ? ` hf-page-${tone}` : ''}`}>{children}</div>
}

/** The black sheet that rides up over a field: a main column, and a side one on a desk. */
export function Sheet({ main, side }: { main: ReactNode; side?: ReactNode }) {
  return (
    <div className="hf-sheet">
      <div className="hf-sheet-main">{main}</div>
      {side ? <div className="hf-sheet-side">{side}</div> : null}
    </div>
  )
}

/** A small label over the field's figure: "Private balance", "Who can spend". */
export function FieldLabel({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <p className="sf-label">
      <Icon name={icon} size={16} />
      {children}
    </p>
  )
}

/** A glass chip on the field: "Test dollars", "In Tempo's private zone". */
export function FieldChips({ children }: { children: ReactNode }) {
  return <div className="hf-chips">{children}</div>
}

/** Home's round glass actions, for the things a field's screen does. */
export function FieldActions({
  label,
  actions,
}: {
  label: string
  actions: { label: string; icon: IconName; hint?: string; href: string }[]
}) {
  return (
    <nav className="hf-actions" data-count={actions.length} aria-label={label}>
      {actions.map((a) => (
        <Link key={a.label} href={a.href} className="hf-action" aria-label={a.hint ?? a.label}>
          <span className="hf-orb">
            <Icon name={a.icon} size={26} />
          </span>
          <span>{a.label}</span>
        </Link>
      ))}
    </nav>
  )
}

/** A dollar figure at Home's size: the whole dollars large, the sign and cents small. */
export function FieldFigure({ value, label }: { value: bigint; label: string }) {
  const usd = formatUsd(value)
  const point = usd.lastIndexOf('.')
  const whole = usd.slice(1, point)
  const figures = whole.replace(/\D/g, '').length
  return (
    <p
      className="hf-amount sf-figure"
      data-size={figures <= 3 ? 'xl' : figures <= 5 ? 'l' : figures <= 7 ? 'm' : 's'}
    >
      <span className="hf-sr">
        {label} {usd}
      </span>
      <span className="hf-sign" aria-hidden="true">
        $
      </span>
      <span aria-hidden="true">
        <Odometer value={whole} className="hf-whole" />
      </span>
      <span className="hf-cents" aria-hidden="true">
        {usd.slice(point)}
      </span>
    </p>
  )
}

/** A section's name in the sheet, the size of Home's "Recent". */
export function SheetHead({ children }: { children: ReactNode }) {
  return <h2 className="sf-head">{children}</h2>
}

/** A few short facts in one card, a row each: what the screen promises and how. */
export function FactList({
  label,
  facts,
}: {
  label: string
  facts: { icon: IconName; title: string; text: string }[]
}) {
  return (
    <ul className="sf-facts" aria-label={label}>
      {facts.map((f) => (
        <li key={f.title}>
          <span className="sf-fact-disc" aria-hidden="true">
            <Icon name={f.icon} size={19} />
          </span>
          <span className="sf-fact-body">
            <strong className="sf-fact-title">{f.title}</strong>
            <span className="sf-fact-text">{f.text}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}
