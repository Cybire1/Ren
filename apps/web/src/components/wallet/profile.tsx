'use client'

import {
  gummyOf,
  PICTURE_EMOJI,
  PICTURE_TONES,
  type Picture,
  pictureCode,
  readPicture,
} from '@kova/monad'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { type ReactNode, useEffect, useState } from 'react'
import { Art, Icon, type IconName } from '@/components/brand'
import { chainName, homeSite, onTempo } from '@/lib/chain'
import { personLink } from '@/lib/wallet/links'
import {
  currencyInfo,
  type DisplayCurrency,
  displayCurrencies,
  formatUsd,
  rateLabel,
} from '@/lib/wallet/money'
import { SESSION_IDLE_MS, SESSION_LIMIT, TAP_LIMIT, useSessionState } from '@/lib/wallet/session'
import { ScreenHead } from './activity'
import { short, useWallet } from './provider'
import { Avatar, Face, PassCode, Tray } from './ui'

/** A smaller name when its longest word wouldn't fit beside the code at full size. */
function nameSize(name: string): string | undefined {
  const longest = Math.max(0, ...name.split(/\s+/).map((word) => word.length))
  if (longest > 11) return 'yp-name-s'
  if (longest > 7 || name.length > 16) return 'yp-name-m'
  return undefined
}

/** "$50", for limits that are always whole dollars. */
const whole = (base: bigint) => formatUsd(base).replace(/\.00$/, '')

/**
 * You. Your Ren pass on top (name, address, the code people scan to pay you), round Copy, Share and
 * Scan under it, then short rows that each answer one thing: is the passkey open, is there a backup,
 * what your money shows in, and the ways money leaves. The passkey's rules open in a tray.
 */
export function Profile() {
  const {
    profile,
    activity,
    contacts,
    network,
    rates,
    liveRates,
    setCurrency,
    lock,
    signOut,
    account,
  } = useWallet()
  const session = useSessionState()
  const router = useRouter()
  const [origin, setOrigin] = useState(homeSite)
  const [forgetting, setForgetting] = useState(false)
  const [tray, setTray] = useState<'passkey' | 'tempo' | 'picture' | null>(null)
  useEffect(() => setOrigin(window.location.origin), [])
  if (!profile) return null
  // A Tempo Account (Sign in with Tempo): Tempo holds its keys, so the passkey features stay off.
  const ren = profile.via !== 'tempo'

  const payments = activity.filter((e) => e.kind === 'paid' || e.kind === 'sent').length
  const moved = activity.reduce((sum, e) => sum + BigInt(e.amount), 0n)
  const link = personLink(origin, {
    address: profile.address,
    name: profile.name,
    currency: profile.currency,
    pic: profile.pic,
  })
  const money = currencyInfo[profile.currency]
  const clock = `${Math.floor(session.msLeft / 60_000)}:${Math.floor(
    (session.msLeft % 60_000) / 1000,
  )
    .toString()
    .padStart(2, '0')}`
  const backedUp = Boolean(account?.config)

  return (
    <div className="w-screen yp">
      <ScreenHead title="You" />

      <section className="yp-pass" aria-label="Your Ren pass">
        <Art name="reni-peek" size={108} className="yp-reni" />
        <div className="yp-pass-top">
          <span>
            Member since{' '}
            {new Date(profile.createdAt).toLocaleDateString([], {
              month: 'short',
              year: 'numeric',
            })}
          </span>
          <span className="yp-net">
            <i aria-hidden="true" />
            {chainName} {network === 'testnet' ? 'testnet' : 'mainnet'}
          </span>
        </div>
        <div className="yp-pass-mid">
          <div className="yp-who">
            <strong className={nameSize(profile.name)}>{profile.name || 'Your wallet'}</strong>
            <code>{short(profile.address)}</code>
          </div>
          <Link href="/wallet/receive" className="yp-code" aria-label="Show your code bigger">
            <PassCode value={link} size={112} label="Your Ren code" />
          </Link>
        </div>
        {payments > 0 || contacts.length > 0 ? (
          <p className="yp-stats">
            <span>
              <b>{payments}</b> {payments === 1 ? 'payment' : 'payments'}
            </span>
            <span>
              <b>{contacts.length}</b> {contacts.length === 1 ? 'person' : 'people'}
            </span>
            <span>
              <b>{formatUsd(moved)}</b> moved
            </span>
          </p>
        ) : null}
      </section>

      <div className="yp-actions">
        <CopyAction text={profile.address} />
        <ShareAction link={link} name={profile.name} />
        <Link href="/wallet/pay" className="yp-action">
          <span className="yp-disc">
            <Icon name="scan" size={22} />
          </span>
          Scan
        </Link>
      </div>

      <div className="yp-group">
        <Row
          icon="user"
          lead={<Avatar name={profile.name || 'You'} id={profile.address} size={34} />}
          label="Picture"
          onClick={() => setTray('picture')}
          value={<span className="yp-value">{PICTURE_KIND[readPicture(profile.pic).kind]}</span>}
        />
        {ren ? (
          <Row
            icon="face"
            label="Passkey"
            onClick={() => setTray('passkey')}
            value={
              session.open ? (
                <span className="yp-open">Open {clock}</span>
              ) : (
                <span className="yp-value">
                  <Icon name="lock" size={14} /> Locked
                </span>
              )
            }
          />
        ) : (
          <Row
            icon="bolt"
            label="Tempo account"
            onClick={() => setTray('tempo')}
            value={<span className="yp-value">{profile.email || 'Signed in'}</span>}
          />
        )}
        {onTempo && ren ? (
          <Row
            icon={backedUp ? 'check' : 'shield'}
            label="Backup"
            href="/wallet/backup"
            value={
              backedUp ? (
                <span className="yp-value">{account?.signers.length} keys</span>
              ) : (
                <span className="yp-pill">Set up</span>
              )
            }
          />
        ) : null}
        <label className="yp-row yp-row-select">
          <span className="yp-row-disc">
            <Icon name="globe" size={17} />
          </span>
          <span className="yp-row-label">
            Money shows in
            {profile.currency === 'USD' ? null : (
              <small>
                $1 = {money.symbol}
                {rates[profile.currency].toLocaleString('en-US', { maximumFractionDigits: 3 })},{' '}
                {rateLabel(liveRates)}
              </small>
            )}
          </span>
          <span className="yp-value">
            {money.symbol} {profile.currency}
          </span>
          <Icon name="chevronDown" size={16} />
          <select
            value={profile.currency}
            onChange={(e) => setCurrency(e.target.value as DisplayCurrency)}
          >
            {displayCurrencies.map((code) => (
              <option key={code} value={code}>
                {currencyInfo[code].symbol} {currencyInfo[code].name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* One Cash out, as on Home (components/wallet/cash-out-world.tsx). On Monad, Ramp pays out
          AUSD, and only on mainnet: on testnet there's nothing real to cash out. */}
      {(onTempo && ren) || (network === 'mainnet' && !onTempo) ? (
        <div className="yp-group">
          <Row icon="out" label="Cash out" href="/wallet/cash-out" />
          {onTempo && ren ? (
            <>
              <Row icon="card" label="Dollar card" href="/wallet/card" />
              <Row icon="user" label="Shared wallets" href="/wallet/shared" />
            </>
          ) : null}
        </div>
      ) : null}

      {forgetting ? (
        <div className="yp-forget" role="alertdialog" aria-label="Forget this wallet here">
          <p>
            {ren
              ? `This browser forgets your wallet. Your money stays on ${chainName}, and your passkey opens it again: choose Open my Ren wallet.`
              : 'Ren signs out of your Tempo account on this browser. Your money stays in it: choose Sign in with Tempo to come back.'}
          </p>
          <div className="kd-two">
            <button type="button" className="kd-keep" onClick={() => setForgetting(false)}>
              Keep it
            </button>
            <button
              type="button"
              className="kd-go"
              onClick={() => {
                signOut()
                router.replace('/wallet')
              }}
            >
              Forget it here
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="yp-forget-link" onClick={() => setForgetting(true)}>
          Forget this wallet on this browser
        </button>
      )}

      {tray === 'passkey' ? (
        <Tray label="Your passkey" locked={false} onClose={() => setTray(null)}>
          {(close) => (
            <div className="yp-tray">
              <div className="kd-tray-head">
                <strong>Your passkey</strong>
                <button type="button" className="kd-close" aria-label="Close" onClick={close}>
                  <Icon name="close" size={16} />
                </button>
              </div>
              <p className={`yp-state${session.open ? ' yp-state-open' : ''}`}>
                <Icon name={session.open ? 'face' : 'lock'} size={22} />
                {session.open ? `Open for ${clock}` : 'Locked'}
              </p>
              <p className="yp-tray-line">
                {session.open
                  ? `Pays up to ${formatUsd(session.canApprove)} without your passkey.`
                  : 'Your next payment asks for your passkey.'}
              </p>
              <div className="yp-rules">
                <span>
                  <b>{whole(TAP_LIMIT)}</b> a tap
                </span>
                <span>
                  <b>{whole(SESSION_LIMIT)}</b> a session
                </span>
                <span>
                  <b>{SESSION_IDLE_MS / 60_000} min</b> quiet, then it locks
                </span>
              </div>
              <p className="yp-tray-fine">
                The same one as the Ren app. It opens this wallet on any device. Your name and the
                people you pay are sealed with it: Ren stores them and can’t read them.
              </p>
              {session.open ? (
                <button
                  type="button"
                  className="kd-go"
                  onClick={() => {
                    lock()
                    close()
                  }}
                >
                  <Icon name="lock" size={18} /> Lock it now
                </button>
              ) : null}
            </div>
          )}
        </Tray>
      ) : null}

      {tray === 'picture' ? (
        <Tray label="Your picture" locked={false} onClose={() => setTray(null)}>
          {(close) => <PictureTray close={close} />}
        </Tray>
      ) : null}

      {tray === 'tempo' ? (
        <Tray label="Your Tempo account" locked={false} onClose={() => setTray(null)}>
          {(close) => (
            <div className="yp-tray">
              <div className="kd-tray-head">
                <strong>Your Tempo account</strong>
                <button type="button" className="kd-close" aria-label="Close" onClick={close}>
                  <Icon name="close" size={16} />
                </button>
              </div>
              <div className="yp-rules">
                <span>
                  <b>$50</b> a day without asking
                </span>
                <span>
                  <b>More</b> asks in Tempo
                </span>
                <span>
                  <b>30 days</b>, then sign in again
                </span>
              </div>
              <p className="yp-tray-fine">
                Tempo keeps your account’s keys, and only you can withdraw. This browser keeps one
                key that Tempo limits to $50 a day. Shared wallets, Backup and the dollar card need
                a Ren wallet with its own passkey.
              </p>
              <a className="kd-go" href="https://wallet.tempo.xyz" target="_blank" rel="noreferrer">
                See what Ren can spend <Icon name="external" size={16} />
              </a>
            </div>
          )}
        </Tray>
      ) : null}
    </div>
  )
}

const PICTURE_KIND = { gummy: 'Gummy', initials: 'Initials', emoji: 'Emoji' } as const

/**
 * Choosing your picture: your Gummy (the default, from your address), your initials or an emoji,
 * each on a colour. Your code and pay link carry it, and your vault keeps it.
 */
function PictureTray({ close }: { close: () => void }) {
  const { profile, setPicture } = useWallet()
  const [draft, setDraft] = useState<Picture>(() => readPicture(profile?.pic))
  if (!profile) return null
  const own = gummyOf(profile.address).tone
  const tone = draft.kind === 'gummy' ? own : draft.tone
  const choose = (kind: Picture['kind']) =>
    setDraft(
      kind === 'gummy'
        ? { kind }
        : kind === 'initials'
          ? { kind, tone }
          : { kind, tone, emoji: draft.kind === 'emoji' ? draft.emoji : 0 },
    )
  return (
    <div className="yp-tray yp-pic">
      <div className="kd-tray-head">
        <strong>Your picture</strong>
        <button type="button" className="kd-close" aria-label="Close" onClick={close}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <div className="yp-pic-face">
        <Face picture={draft} seed={profile.address} name={profile.name || 'You'} size={104} />
      </div>
      <p className="yp-tray-line">Your code and pay link carry it.</p>
      <fieldset className="yp-seg" aria-label="Kind of picture">
        {(['gummy', 'initials', 'emoji'] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            aria-pressed={draft.kind === kind}
            onClick={() => choose(kind)}
          >
            {PICTURE_KIND[kind]}
          </button>
        ))}
      </fieldset>
      {draft.kind === 'gummy' ? (
        <p className="yp-tray-fine">Made from your address, so it’s the same everywhere.</p>
      ) : (
        <fieldset className="yp-swatches" aria-label="Colour">
          {PICTURE_TONES.map((t, i) => (
            <button
              key={t.body}
              type="button"
              className="yp-swatch"
              aria-pressed={draft.tone === i}
              aria-label={`Colour ${i + 1}`}
              style={{ background: t.body }}
              onClick={() => setDraft({ ...draft, tone: i })}
            />
          ))}
        </fieldset>
      )}
      {draft.kind === 'emoji' ? (
        <fieldset className="yp-emoji" aria-label="Emoji">
          {PICTURE_EMOJI.map((emoji, i) => (
            <button
              key={emoji}
              type="button"
              aria-pressed={draft.emoji === i}
              onClick={() => setDraft({ ...draft, emoji: i })}
            >
              {emoji}
            </button>
          ))}
        </fieldset>
      ) : null}
      <button
        type="button"
        className="kd-go"
        onClick={() => {
          setPicture(pictureCode(draft))
          close()
        }}
      >
        Save
      </button>
    </div>
  )
}

/** One row of a group: an icon in a disc (or a picture), the label, its value on the right, a chevron. */
function Row({
  icon,
  lead,
  label,
  value,
  href,
  onClick,
}: {
  icon: IconName
  /** Shown in place of the icon's disc, such as your picture. */
  lead?: ReactNode
  label: string
  value?: ReactNode
  href?: string
  onClick?: () => void
}) {
  const body = (
    <>
      {lead ?? (
        <span className="yp-row-disc">
          <Icon name={icon} size={17} />
        </span>
      )}
      <span className="yp-row-label">{label}</span>
      {value}
      <Icon name="chevron" size={16} />
    </>
  )
  return href ? (
    <Link href={href} className="yp-row">
      {body}
    </Link>
  ) : (
    <button type="button" className="yp-row" onClick={onClick}>
      {body}
    </button>
  )
}

/** Copies your address, and says so under the disc. */
function CopyAction({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="yp-action"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 1600)
        } catch {}
      }}
    >
      <span className={`yp-disc${copied ? ' yp-disc-done' : ''}`}>
        <Icon name={copied ? 'check' : 'copy'} size={22} />
      </span>
      <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
    </button>
  )
}

/** Shares your pay link: the phone's share sheet where there is one, else the link is copied. */
function ShareAction({ link, name }: { link: string; name: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="yp-action"
      onClick={async () => {
        try {
          if (navigator.share) {
            await navigator.share({
              title: name ? `Pay ${name} on Ren` : 'Pay me on Ren',
              url: link,
            })
            return
          }
          await navigator.clipboard.writeText(link)
          setCopied(true)
          setTimeout(() => setCopied(false), 1600)
        } catch {}
      }}
    >
      <span className={`yp-disc${copied ? ' yp-disc-done' : ''}`}>
        <Icon name={copied ? 'check' : 'share'} size={22} />
      </span>
      <span aria-live="polite">{copied ? 'Link copied' : 'Share'}</span>
    </button>
  )
}
