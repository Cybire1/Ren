'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Icon, type IconName } from '@/components/brand'
import { Odometer } from '@/components/odometer'
import { moveProblem } from '@/lib/wallet/signed'
import { KeysCard } from './keys'
import type { KeyView } from './keys-state'
import { useWallet } from './provider'
import { Avatar, Snow } from './ui'

/**
 * Who can spend, on Home: every key you gave that hasn't ended, as a stack of cards. Your passkey
 * isn't in it: it can always spend.
 */

export const keyEnded = (key: KeyView) =>
  key.status === 'expired' || Date.parse(key.expires_at) < Date.now()

/** The keys that can spend right now, most left first. */
export function spenders(given: KeyView[]): KeyView[] {
  return given
    .filter((k) => k.status === 'active' && !keyEnded(k) && k.remaining !== null)
    .sort((a, b) => Number(b.remaining) - Number(a.remaining))
}

const usd = (value: string | number | null | undefined) => `$${Number(value ?? 0).toFixed(2)}`
/** A limit as people say it: $25, or $12.50 when it has cents. */
const limitUsd = (value: string) => {
  const n = Number(value)
  return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`
}

/** First word of a key's name, for the bar's labels. */
export const shortName = (key: KeyView) =>
  key.kind === 'card'
    ? 'Card'
    : ((key.kind === 'allowance' ? (key.holder_name ?? key.label) : key.label).split(' ')[0] ?? '')

const NOUN: Record<KeyView['kind'], string> = {
  agent: 'AI agent',
  allowance: 'Family',
  card: 'Card',
}
const ICON: Record<KeyView['kind'], IconName> = { agent: 'code', allowance: 'user', card: 'card' }

export function WhoCanSpend() {
  const { keys } = useWallet()
  if (keys.status === 'unavailable') return null
  const ready = keys.status === 'ready'
  const rows = ready ? keys.given.filter((k) => k.status !== 'revoked' && !keyEnded(k)) : []

  return (
    <section className="who" aria-labelledby="who-title">
      <div className="who-head">
        <h2 id="who-title" className="who-title">
          Who can spend
        </h2>
        <Link
          href="/wallet/keys/new?from=home"
          className="who-add"
          aria-label="Add someone who can spend"
        >
          Add
          <span className="who-add-cap" aria-hidden="true">
            <Icon name="plus" size={18} />
          </span>
        </Link>
      </div>

      {keys.approvals.length ? <KeysCard /> : null}

      {!ready ? <WhoLocked /> : rows.length === 0 ? <KeyInvite /> : <KeyStack rows={rows} />}

      {ready && keys.given.some((k) => k.status === 'revoked' || keyEnded(k)) ? (
        <Link href="/wallet/keys" className="who-all">
          Ended and removed keys
          <Icon name="chevron" size={14} />
        </Link>
      ) : null}
    </section>
  )
}

/** While the list loads, its outline; if it couldn't be read, one tap to open it with the passkey. */
function WhoLocked() {
  const { keys } = useWallet()
  const [problem, setProblem] = useState<string | null>(null)
  const opening = keys.status === 'signing-in'
  return (
    <div className="who-locked">
      <div className="who-ghosts" aria-hidden="true">
        {[62, 48, 56].map((w) => (
          <span key={w} className="who-ghost">
            <i />
            <b style={{ width: `${w}%` }} />
          </span>
        ))}
      </div>
      {/* Loading takes no passkey: the button is only for when the list couldn't be read. */}
      {keys.status === 'loading' ? null : (
        <button
          type="button"
          className="who-show"
          disabled={opening}
          onClick={() => {
            setProblem(null)
            keys
              .signIn()
              .catch((error) => setProblem(moveProblem(error, 'They didn’t open. Try again.')))
          }}
        >
          <Icon name="face" size={18} />
          {opening ? 'Opening…' : 'Show who can spend'}
        </button>
      )}
      {problem ? <p className="form-error">{problem}</p> : null}
    </div>
  )
}

/** The ways to start, behind the AI agent: each opens its own sheet. */
const INVITES: {
  kind: string
  name: string
  example: string
  label: string
  icon: IconName
  href: string
}[] = [
  {
    kind: 'card',
    name: 'A Ren Card',
    example: 'Like $100 a day',
    label: 'Link a Ren Card, with a limit like $100 a day',
    icon: 'card',
    href: '/wallet/card',
  },
  {
    kind: 'family',
    name: 'Your family',
    example: 'Like $40 a week',
    label: 'Give your family an allowance, like $40 a week',
    icon: 'user',
    href: '/wallet/keys/allowance',
  },
]

/**
 * No keys yet: the stack's shape with the three ways to start. A card and your family show their
 * top edge; an AI agent sits in front as a key you could give, its limit picked right on it.
 */
function KeyInvite() {
  return (
    <ul className="ks ks-invite" aria-label="Give someone a key">
      {INVITES.map((invite, i) => (
        <li
          key={invite.kind}
          className="ks-strip"
          style={{ zIndex: i + 1, '--tint': i === 0 ? '28%' : '46%' } as React.CSSProperties}
        >
          <Link href={invite.href} className="ks-strip-pick" aria-label={invite.label}>
            <span className="ks-icon" style={{ width: 30, height: 30 }}>
              <Icon name={invite.icon} size={15} />
            </span>
            <span className="ks-strip-name">{invite.name}</span>
            <span className="ks-strip-left">{invite.example}</span>
            <span className="ks-plus" aria-hidden="true">
              <Icon name="plus" size={14} />
            </span>
          </Link>
        </li>
      ))}
      <li className="ks-front-slot" style={{ zIndex: INVITES.length + 1 }}>
        <AgentInvite />
      </li>
    </ul>
  )
}

/** Daily limits to pick from on the AI agent card. The pick carries into the agent's sheet. */
const AGENT_LIMITS = ['10', '25', '50', '100']

/**
 * The front of the empty stack: what an AI agent's key would look like, as a raspberry card with
 * its daily limit picked right here. No explaining; the amount and one button say it.
 */
function AgentInvite() {
  const [limit, setLimit] = useState('25')
  return (
    <div className="ks-front ks-agent">
      <div className="ks-front-head">
        <span className="ks-icon" style={{ width: 42, height: 42 }}>
          <Icon name="code" size={20} />
        </span>
        <strong className="ks-agent-name">An AI agent</strong>
      </div>
      <p className="ks-agent-amount">
        <strong>
          $<Odometer value={limit} />
        </strong>
        <span>a day</span>
      </p>
      <fieldset className="ks-agent-limits" aria-label="Daily limit">
        {AGENT_LIMITS.map((value) => (
          <button
            key={value}
            type="button"
            className="ks-agent-limit"
            aria-pressed={value === limit}
            onClick={() => setLimit(value)}
          >
            ${value}
          </button>
        ))}
      </fieldset>
      <Link href={`/wallet/keys/agent?limit=${limit}`} className="ks-agent-go">
        Give it a key
        <Icon name="arrow" size={18} />
      </Link>
    </div>
  )
}

/** How deep each card behind the front one sits: its share of raspberry, nearest first. */
const TINT = [46, 28, 16, 10]
/** Cards shown behind the front one; the rest are on the keys page. */
const BEHIND = 4

const lastUsed = (key: KeyView) => (key.last_used_at ? Date.parse(key.last_used_at) : 0)

/**
 * Your keys as a stack of cards, the way a wallet holds them: the one in front shows what it has
 * left and the limit Tempo holds it to; each card behind shows its top edge, and a tap brings it
 * forward. Frozen and waiting keys sit at the back.
 */
function KeyStack({ rows }: { rows: KeyView[] }) {
  const [chosen, setChosen] = useState<string | null>(null)
  const live = spenders(rows).sort((a, b) => lastUsed(b) - lastUsed(a))
  const front = rows.find((k) => k.id === chosen) ?? live[0] ?? rows[0]
  if (!front) return null
  const rest = rows.filter((k) => k.id !== front.id)
  // Nearest the front: the live keys used most lately. Furthest: frozen and waiting ones.
  const near = rest
    .filter((k) => k.status === 'active')
    .sort((a, b) => lastUsed(b) - lastUsed(a) || Number(b.remaining) - Number(a.remaining))
  const off = rest.filter((k) => k.status !== 'active')
  const behind = [...near, ...off].slice(0, BEHIND)
  const hidden = rest.length - behind.length
  const strips = behind.reverse()

  return (
    <>
      <ul className="ks" aria-label="Who can spend">
        {strips.map((key, i) => (
          <Strip
            key={key.id}
            spender={key}
            depth={strips.length - 1 - i}
            layer={i + 1}
            onPick={() => setChosen(key.id)}
          />
        ))}
        <li className="ks-front-slot" style={{ zIndex: strips.length + 1 }}>
          <FrontCard key={front.id} spender={front} />
        </li>
      </ul>
      {hidden > 0 ? (
        <Link href="/wallet/keys" className="who-all">
          {hidden} more {hidden === 1 ? 'key' : 'keys'}
          <Icon name="chevron" size={14} />
        </Link>
      ) : null}
    </>
  )
}

const nameOf = (key: KeyView) =>
  key.kind === 'allowance' && key.holder_name ? key.holder_name : key.label

function Face({ spender: key, size }: { spender: KeyView; size: number }) {
  if (key.kind === 'allowance')
    return <Avatar name={nameOf(key)} id={key.holder ?? key.id} size={size} />
  return (
    <span className="ks-icon" style={{ width: size, height: size }}>
      <Icon name={ICON[key.kind]} size={Math.round(size * 0.48)} />
    </span>
  )
}

/** A card behind the front one: its top edge, with who it is and what it has left. */
function Strip({
  spender: key,
  depth,
  layer,
  onPick,
}: {
  spender: KeyView
  depth: number
  layer: number
  onPick: () => void
}) {
  const on = key.status === 'active'
  const name = nameOf(key)
  const style = { zIndex: layer, '--tint': `${TINT[depth] ?? 10}%` } as React.CSSProperties
  return (
    <li className={`ks-strip${on ? '' : ' ks-strip-off'}`} style={style}>
      <button
        type="button"
        className="ks-strip-pick"
        onClick={onPick}
        aria-label={`${name}: ${on ? `${usd(key.remaining)} ${key.period === 'week' ? 'this week' : 'left today'}` : key.status === 'frozen' ? 'frozen' : 'not on yet'}. Show in front`}
      >
        <Face spender={key} size={30} />
        <span className="ks-strip-name">{name}</span>
        {on ? (
          <span className="ks-strip-left">
            <strong>{usd(key.remaining)}</strong>{' '}
            {key.period === 'week' ? 'this week' : 'left today'}
          </span>
        ) : (
          <span className="ks-chip">
            {key.status === 'frozen' ? (
              <>
                <Snow size={12} /> Frozen
              </>
            ) : (
              'Not on yet'
            )}
          </span>
        )}
      </button>
    </li>
  )
}

/** The key in front: what it has left of its limit, the switch that freezes it, when it ends. */
function FrontCard({ spender: key }: { spender: KeyView }) {
  const { keys } = useWallet()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const on = key.status === 'active'
  const frozen = key.status === 'frozen'
  const name = nameOf(key)
  const limit = Number(key.limit)
  const fill =
    on && key.remaining !== null && limit > 0 ? Math.min(1, Number(key.remaining) / limit) : 0
  const asks = Number(key.rules?.approve_above ?? 0)
  const sub =
    key.kind === 'agent' && asks > 0
      ? `${NOUN[key.kind]} · asks above ${limitUsd(key.rules?.approve_above ?? '0')}`
      : `${NOUN[key.kind]} · ${limitUsd(key.limit)} a ${key.period}`
  const ends = new Date(key.expires_at).toLocaleDateString([], { month: 'short', day: 'numeric' })

  const toggle = async () => {
    setBusy(true)
    setProblem(null)
    try {
      await (on ? keys.freeze(key) : keys.unfreeze(key))
    } catch (error) {
      setProblem(moveProblem(error, 'It didn’t go through. Nothing changed.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className={`ks-front${on ? '' : ' ks-front-off'}`}>
      <div className="ks-front-head">
        <Face spender={key} size={42} />
        <div className="ks-front-who">
          <Link href={`/wallet/keys/${key.id}`} className="ks-front-open">
            {name}
          </Link>
          <span>{sub}</span>
        </div>
        {on || frozen ? (
          <button
            type="button"
            className="ks-freeze"
            aria-pressed={frozen}
            aria-label={frozen ? `Unfreeze ${name}` : `Freeze ${name}`}
            disabled={busy}
            onClick={() => void toggle()}
          >
            <Snow size={18} />
          </button>
        ) : null}
      </div>

      {on ? (
        <>
          <p className="ks-front-amount">
            <strong>{usd(key.remaining)}</strong>
            <span>
              left of {limitUsd(key.limit)} {key.period === 'week' ? 'this week' : 'today'}
            </span>
          </p>
          <div className="ks-bar" aria-hidden="true">
            <span style={{ width: `${(fill * 100).toFixed(1)}%` }} />
          </div>
        </>
      ) : (
        <p className="ks-front-amount ks-front-amount-off">
          <strong>{frozen ? 'Frozen' : 'Not on yet'}</strong>
          <span>
            {frozen
              ? 'Nothing leaves until you unfreeze it'
              : key.holder
                ? 'Open it to switch it on'
                : 'Waiting for them to accept'}
          </span>
        </p>
      )}

      <p className="ks-front-foot">
        <Icon name="lock" size={13} />
        <span>Set on Tempo. {key.kind === 'card' ? 'It can’t' : 'They can’t'} raise it.</span>
        <span className="ks-front-ends">Ends {ends}</span>
      </p>
      {problem ? (
        <p className="ks-problem" role="alert">
          {problem}
        </p>
      ) : null}
    </article>
  )
}
