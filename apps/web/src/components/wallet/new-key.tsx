'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Art, Icon, type IconName } from '@/components/brand'
import { Home } from './home'
import { KeySheet } from './keys'

type Kind = 'agent' | 'family' | 'staff' | 'card'

type Tile = { kind: Kind; name: string; example: string; icon: IconName; href: string | null }

const AGENT: Tile = {
  kind: 'agent',
  name: 'AI agent',
  example: 'Like $25 a day',
  icon: 'code',
  href: '/wallet/keys/agent',
}

const KINDS: Tile[] = [
  AGENT,
  {
    kind: 'family',
    name: 'Family',
    example: 'Like $40 a week',
    icon: 'user',
    href: '/wallet/keys/allowance',
  },
  { kind: 'staff', name: 'Staff', example: 'Refunds up to $50', icon: 'bag', href: null },
  { kind: 'card', name: 'Card', example: 'Like $100 a day', icon: 'card', href: '/wallet/card' },
]

/**
 * "Who's the key for?": the first step of giving someone a limit. Four tiles, one picked; the
 * pill carries the choice to its own sheet. Staff keys aren't built yet, so that tile says so.
 */
export function NewKeySheet({ fromHome }: { fromHome: boolean }) {
  const router = useRouter()
  const [picked, setPicked] = useState<Kind>('agent')
  const choice = KINDS.find((k) => k.kind === picked) ?? AGENT

  return (
    <KeySheet
      label="Who’s the key for?"
      busy={false}
      behind={fromHome ? <Home /> : undefined}
      closeTo={fromHome ? '/wallet' : '/wallet/keys'}
    >
      <div className="nk">
        <Art name="reni-key" size={84} className="nk-reni" />
        <h2 className="nk-title">Who’s the key for?</h2>
        <p className="nk-sub">Pick one. You set the limit next.</p>

        <div className="nk-grid" role="radiogroup" aria-label="Who the key is for">
          {KINDS.map((k) => {
            const on = k.kind === picked
            const soon = k.href === null
            return (
              // biome-ignore lint/a11y/useSemanticElements: a tile in a one-of group; an <input type="radio"> can't take this shape
              <button
                key={k.kind}
                type="button"
                role="radio"
                aria-checked={on}
                aria-disabled={soon || undefined}
                className={`nk-tile${on ? ' nk-on' : ''}${soon ? ' nk-soon' : ''}`}
                onClick={() => !soon && setPicked(k.kind)}
              >
                <span className={`nk-icon nk-icon-${k.kind}`} aria-hidden="true">
                  <Icon name={k.icon} size={22} />
                </span>
                <strong>{k.name}</strong>
                <span>{soon ? 'Coming soon' : k.example}</span>
                {on ? (
                  <i className="nk-check" aria-hidden="true">
                    <Icon name="check" size={14} />
                  </i>
                ) : null}
              </button>
            )
          })}
        </div>

        <button
          type="button"
          className="pill nk-go"
          data-tone="coral"
          onClick={() => choice.href && router.push(choice.href)}
        >
          <span className="pill-label">Continue with {choice.name}</span>
          <span className="pill-cap">
            <Icon name="arrow" size={18} />
          </span>
        </button>
      </div>
    </KeySheet>
  )
}
