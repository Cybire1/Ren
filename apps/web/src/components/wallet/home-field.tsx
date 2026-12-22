'use client'

import Link from 'next/link'
import { Awning } from '@/components/awning'
import { Art, Icon, type IconName } from '@/components/brand'
import { GUMMY } from '@/components/gummy'
import { Odometer } from '@/components/odometer'
import { onTempo } from '@/lib/chain'
import { baseToNumber, formatLocal, formatUsd, toBase } from '@/lib/wallet/money'
import { type Entry, isUnnamed, useWallet } from './provider'
import { Avatar, Face } from './ui'
import { spenders } from './who'

/**
 * The top of Home: the balance on one dark card drawn like a vault door, a small Reni in dusk
 * rose holding the key at its edge, and how much your keys could still spend today. Under it,
 * the four things you do with your money as tiles. "Who can spend" follows (who.tsx).
 */
export function HomeField({ fresh }: { fresh: Entry | null }) {
  const { profile, hideBalance } = useWallet()
  if (!profile) return null
  return (
    <div className="vault-top">
      <section className="vault" aria-label="Your balance">
        <span className="vault-rings" aria-hidden="true">
          <svg viewBox="0 0 600 600" role="presentation">
            {RINGS.map((r) => (
              <circle key={r} cx={300} cy={300} r={r} />
            ))}
          </svg>
        </span>
        <Art name="reni-key-quiet" size={96} className="vault-reni" priority />
        <Amount />
        <div className="vault-foot">
          {fresh && !hideBalance ? <Landed entry={fresh} /> : <Gate />}
        </div>
      </section>

      <nav className="vault-tiles" aria-label="Move money">
        {ACTIONS.map((a) => (
          <Link
            key={a.label}
            href={a.href}
            className={`vault-tile${a.primary ? ' vault-tile-pay' : ''}`}
            aria-label={a.hint}
          >
            <Icon name={a.icon} size={24} />
            <span>{a.label}</span>
          </Link>
        ))}
      </nav>
    </div>
  )
}

/** The rings of the vault door, centred on Reni. */
const RINGS = [52, 84, 116, 148, 180, 212, 244, 276]

type Action = { label: string; icon: IconName; hint: string; href: string; primary?: boolean }

const ACTIONS: Action[] = [
  { label: 'Pay', icon: 'scan', hint: 'Pay: scan a code', href: '/wallet/pay', primary: true },
  { label: 'Send', icon: 'send', hint: 'Send money', href: '/wallet/send' },
  { label: 'Request', icon: 'receive', hint: 'Request money', href: '/wallet/request' },
  { label: 'Add money', icon: 'plus', hint: 'Add money', href: '/wallet/add' },
]

const dollars = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })

/**
 * How much could leave today: what every live key has left, added up. Your own passkey isn't in
 * it: everything else needs your Face ID. Until the passkey opens the keys, one tap shows it.
 */
function Gate() {
  const { keys } = useWallet()
  if (keys.status === 'unavailable' || keys.status === 'loading') return null
  if (keys.status !== 'ready') {
    const opening = keys.status === 'signing-in'
    return (
      <button
        type="button"
        className="vault-pill vault-pill-quiet"
        disabled={opening}
        onClick={() => void keys.signIn().catch(() => undefined)}
      >
        <Icon name="face" size={15} />
        {opening ? 'Opening…' : 'See what can leave today'}
      </button>
    )
  }
  const live = spenders(keys.given)
  if (live.length === 0)
    return (
      <span className="vault-pill">
        <Icon name="lock" size={14} />
        Nothing leaves without you
      </span>
    )
  const total = live.reduce((sum, k) => sum + Number(k.remaining ?? 0), 0)
  return (
    <span className="vault-pill">
      <Icon name="lock" size={14} />
      <span>
        <strong>{dollars(total)}</strong> can leave today
      </span>
    </span>
  )
}

/** What just landed, for a moment, where the gate sits. */
function Landed({ entry }: { entry: Entry }) {
  const { network } = useWallet()
  const testnet = network === 'testnet'
  return (
    <span className="vault-pill vault-pill-quiet vault-landed" key={entry.id}>
      {entry.kind === 'added' ? (
        <Art name="badge-add" size={22} className="w-face" />
      ) : (
        <Avatar name={entry.name} id={entry.address} size={22} />
      )}
      <span>
        <strong>{formatUsd(BigInt(entry.amount), { sign: true })}</strong>{' '}
        {entry.kind === 'added'
          ? testnet
            ? 'test dollars'
            : 'added'
          : `from ${isUnnamed(entry.name) ? 'someone' : entry.name.split(' ')[0]}`}
        , just now
      </span>
    </span>
  )
}

/** "Balance" (tap to hide it), then the amount, smaller as the figures grow so Reni keeps his room. */
function Amount() {
  const { balance, balanceUnread, profile, rates, hideBalance, setHideBalance, network } =
    useWallet()
  const usd = balance === null ? null : formatUsd(balance)
  const point = usd ? usd.lastIndexOf('.') : -1
  const whole = usd === null ? null : usd.slice(1, point)
  const cents = usd === null ? '' : usd.slice(point)
  const figures = whole?.replace(/\D/g, '').length ?? 1
  const size =
    figures <= 3 ? 'xl' : figures === 4 ? 'l' : figures === 5 ? 'm' : figures <= 7 ? 's' : 'xs'
  const currency = profile?.currency ?? 'USD'
  const local =
    balance !== null && currency !== 'USD'
      ? formatLocal(baseToNumber(balance), currency, rates)
      : null

  return (
    <>
      <div className="vault-label">
        <button
          type="button"
          className="vault-eye"
          onClick={() => setHideBalance(!hideBalance)}
          aria-label={hideBalance ? 'Show balance' : 'Hide balance'}
        >
          Balance <Icon name={hideBalance ? 'eyeOff' : 'eye'} size={15} />
        </button>
        {local ? <span>≈ {hideBalance ? '••••' : local}</span> : null}
        {network === 'testnet' ? <span>Test dollars</span> : null}
      </div>

      <p className="vault-amount" data-size={size}>
        <span className="hf-sr">
          {hideBalance ? 'Balance hidden' : `Balance ${usd ?? 'loading'}`}
        </span>
        {hideBalance ? (
          <span className="vault-hidden" aria-hidden="true">
            ••••••
          </span>
        ) : whole === null ? (
          balanceUnread ? (
            <span className="vault-note">Can’t reach Tempo right now. Ren keeps trying.</span>
          ) : (
            <span className="vault-wait" aria-hidden="true" />
          )
        ) : (
          <>
            <span aria-hidden="true">$</span>
            <span aria-hidden="true">
              <Odometer value={whole} />
            </span>
            <span className="vault-cents" aria-hidden="true">
              {cents}
            </span>
          </>
        )}
      </p>
    </>
  )
}

// ── The tiles ────────────────────────────────────────────────────────────────────────────────

type DoorKind = 'keys' | 'private' | 'code' | 'shop' | 'shared'

type Door = {
  kind: DoorKind
  label: string
  value: string
  line?: string
  href: string
  /** How many things here need you: a count on the tile. */
  ask?: number
  /** The private balance is open: the glass says so instead of showing dots. */
  open?: boolean
}

/**
 * The rest of the wallet, as on the iPhone's Home (apps/mobile src/ui/Doors.tsx): a bento where a
 * wide tile in colour sits beside a narrow plain one, and the wide one swaps sides on the next row.
 * Each tile carries its own art, so it reads at a glance.
 */
export function Doors({ withKeys = true }: { withKeys?: boolean }) {
  const { keys, privacy, shop, knownShop } = useWallet()

  const live = keys.given.filter(
    (k) => k.status === 'active' && !(Date.parse(k.expires_at) < Date.now()),
  ).length
  const asks = keys.approvals.length
  const keyDoor: Door = {
    kind: 'keys',
    label: 'Keys',
    value: 'Who can spend',
    line:
      asks > 0
        ? `${asks} to approve`
        : live > 0
          ? `${live} can spend`
          : keys.status === 'ready'
            ? 'Only you, for now'
            : 'Agents and people',
    href: '/wallet/keys',
    ask: asks,
  }

  const shown = privacy.status === 'ready' && privacy.balance !== null
  const hidden: Door = privacy.zone
    ? {
        kind: 'private',
        label: 'Private',
        value: shown
          ? formatUsd(privacy.balance ?? 0n)
          : privacy.status === 'opening'
            ? 'Opening…'
            : privacy.status === 'unreachable'
              ? 'Not answering'
              : 'Hidden',
        href: '/wallet/private',
        open: shown,
      }
    : { kind: 'code', label: 'Get paid', value: 'Your code', href: '/wallet/receive' }

  const name = shop?.name ?? knownShop
  const today = shop?.today
  const shopDoor: Door = {
    kind: 'shop',
    label: name ? 'Your shop' : 'Shop',
    value: name ?? 'Open a shop',
    line: shop
      ? today && today.count > 0
        ? `${formatUsd(toBase(today.total))} today`
        : 'No sales yet today'
      : name
        ? 'Your passkey signs you in'
        : 'Take payments here',
    href: shop ? '/dashboard' : name ? '/wallet/shop?go=signin' : '/wallet/shop?go=open',
  }

  const shared: Door = {
    kind: 'shared',
    label: 'Shared',
    value: 'Pay together',
    line: 'Two of three approve',
    href: '/wallet/shared',
  }

  return (
    <div className={`doors${withKeys ? '' : ' doors-nokeys'}`}>
      {withKeys ? <Tile door={keyDoor} wide /> : null}
      <Tile door={hidden} />
      <Tile door={shopDoor} />
      {onTempo ? <Tile door={shared} wide /> : null}
    </div>
  )
}

const FILL: Record<DoorKind, 'raspberry' | 'night' | 'coral' | 'card'> = {
  keys: 'raspberry',
  private: 'night',
  code: 'card',
  shop: 'card',
  shared: 'coral',
}

function Tile({ door, wide }: { door: Door; wide?: boolean }) {
  const { kind, label, value, line, href, ask = 0 } = door
  return (
    <Link
      href={href}
      className={`door door-${FILL[kind]} door-${kind}${wide ? ' door-wide' : ''}`}
      aria-label={[label, value, line].filter(Boolean).join('. ')}
    >
      <DoorArt door={door} />
      <span className="door-text">
        <small>{label}</small>
        <strong>{value}</strong>
        {wide && line ? <span>{line}</span> : null}
      </span>
      {ask > 0 ? <span className="door-count">{ask}</span> : null}
    </Link>
  )
}

function DoorArt({ door }: { door: Door }) {
  switch (door.kind) {
    case 'keys':
      return <Art name="reni-key" size={128} className="door-reni" />
    case 'private':
      return (
        <span className="door-glass" aria-hidden="true">
          <Icon name="lock" size={17} />
          {door.open ? (
            <em>Only you</em>
          ) : (
            <span className="door-dots">
              <i />
              <i />
              <i />
              <i />
            </span>
          )}
        </span>
      )
    case 'code':
      return (
        <span className="door-badge" aria-hidden="true">
          <Icon name="code" size={24} />
        </span>
      )
    case 'shop':
      return <Awning height={46} stripe={22} className="door-awning" />
    case 'shared':
      return (
        <span className="door-faces" aria-hidden="true">
          <Face picture={GUMMY} seed="Mia Okafor" name="" size={64} />
          <Face picture={GUMMY} seed="Tunde Bello" name="" size={64} />
          <Face picture={GUMMY} seed="Zara Ahmed" name="" size={64} />
        </span>
      )
  }
}
