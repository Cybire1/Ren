'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { type Address, getAddress, isAddress, isAddressEqual } from 'viem'
import { Art, Icon } from '@/components/brand'
import { getWalletAccount, type WalletAccountView } from '@/lib/wallet/account'
import { balanceOf } from '@/lib/wallet/chain'
import { formatUsd, toBase } from '@/lib/wallet/money'
import {
  answerInvite,
  answerShared,
  claimInvite,
  confirmShared,
  dropSeat,
  invitePreview,
  inviteUrl,
  makeShared,
  proposeShared,
  reopenSeat,
  type SharedDetail,
  type SharedInvitePreview,
  type SharedLink,
  type SharedProposal,
  type SharedWallet,
  sendShared,
  sharedDetail,
  sharedLinks,
  sharedOf,
} from '@/lib/wallet/shared'
import { changeProblem } from '@/lib/wallet/signed'
import '@/styles/backup.css'
import '@/styles/shared.css'
import { ScreenHead } from './activity'
import { short, useWallet } from './provider'
import { Avatar, CopyButton } from './ui'

/** What went wrong, in words; a cancelled passkey says so. */
const problemOf = (e: unknown) => changeProblem(e)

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
  const { profile, signMessage, keys } = useWallet()
  const [data, setData] = useState<{ wallets: SharedWallet[]; invites: SharedWallet[] } | null>(
    null,
  )
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The list didn't load: kept apart from an empty one, so nobody is told they have none.
  const [unloaded, setUnloaded] = useState(false)

  // The first read may ask for the passkey; the refreshes after it never do.
  const load = useCallback(
    async (ask = true) => {
      if (!profile) return
      try {
        const token = ask ? await keys.token() : keys.tokenIfOpen()
        if (!token) return
        setData(await sharedOf(profile.address, token))
        setUnloaded(false)
      } catch {
        setUnloaded(true)
      }
    },
    [profile, keys.token, keys.tokenIfOpen],
  )
  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(false), 6000)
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
                      {peopleIn(w)} approve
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
      {data === null && unloaded ? (
        <p className="form-error">
          Your shared wallets didn’t load. Ren keeps trying; nothing changed.
        </p>
      ) : data === null ? (
        <div className="w-loading" aria-busy="true" />
      ) : data.wallets.length === 0 ? (
        <p className="sh-empty">None yet. Make one, and invite the people you share with.</p>
      ) : (
        data.wallets.map((w, i) => (
          <SharedCard key={w.id} wallet={w} index={i} me={profile.address} onChange={load} />
        ))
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

/** Everyone in it, and the seats still waiting for someone to open their link. */
function Faces({ wallet }: { wallet: SharedWallet }) {
  return (
    <div className="sh-faces">
      {wallet.members.map((m) => (
        <span key={m.wallet} className="sh-face" data-status={m.status}>
          <Avatar name={m.name} id={m.wallet} size={34} />
          <small>{firstName(m.name)}</small>
        </span>
      ))}
      {(wallet.seats ?? [])
        .filter((x) => !x.taken)
        .map((x) => (
          <span key={x.id} className="sh-face" data-status="invited" data-link="yes">
            <Avatar name={x.name} id={x.id} size={34} />
            <small>{firstName(x.name)}</small>
          </span>
        ))}
    </div>
  )
}

/** Everyone it will have: the people in it, and the seats nobody has taken yet. */
const peopleIn = (w: SharedWallet) =>
  w.members.length + (w.seats ?? []).filter((x) => !x.taken).length

function SharedCard({
  wallet,
  index,
  me,
  onChange,
}: {
  wallet: SharedWallet
  index: number
  me: Address
  onChange: () => Promise<void>
}) {
  const mine = isAddressEqual(wallet.created_by, me)
  const maker = wallet.members.find((m) => isAddressEqual(m.wallet, wallet.created_by))
  const waitingFor = [
    ...wallet.members.filter((m) => m.status === 'invited').map((m) => firstName(m.name)),
    ...(wallet.seats ?? []).filter((x) => !x.taken).map((x) => firstName(x.name)),
  ]
  const status =
    wallet.status !== 'inviting'
      ? ''
      : wallet.waiting_for_maker
        ? mine
          ? ' · everyone’s in'
          : ` · waiting for ${maker ? firstName(maker.name) : 'its maker'} to check`
        : ` · waiting for ${waitingFor.join(', ')}`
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
            Any {wallet.threshold} of {peopleIn(wallet)} approve{status}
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
      {mine && wallet.status === 'inviting' && wallet.seats?.length ? (
        <Seats wallet={wallet} onChange={onChange} />
      ) : null}
    </article>
  )
}

/**
 * The maker's seats by link, while the wallet waits: the links to send again, who took each one,
 * a new link for one that went to the wrong person, and the check that makes the wallet.
 */
function Seats({ wallet, onChange }: { wallet: SharedWallet; onChange: () => Promise<void> }) {
  const { profile, signMessage } = useWallet()
  // Seat id to its link's code, once the maker asked to see them (a signature, so not on load).
  const [codes, setCodes] = useState<Record<string, string> | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  if (!profile) return null

  const run = async (what: string, act: () => Promise<void>) => {
    setBusy(what)
    setError(null)
    try {
      await act()
      await onChange()
    } catch (e) {
      setError(problemOf(e))
    } finally {
      setBusy(null)
    }
  }
  const showLinks = () =>
    run('links', async () => {
      const links = await sharedLinks(profile.address, signMessage, wallet.id)
      setCodes(Object.fromEntries(links.map((l) => [l.id, l.code])))
    })
  const reopen = (seat: string) =>
    run(`reopen:${seat}`, async () => {
      const r = await reopenSeat(profile.address, signMessage, wallet.id, seat)
      setCodes((now) => ({ ...(now ?? {}), [seat]: r.link.code }))
    })
  const drop = (seat: string) =>
    run(`drop:${seat}`, async () => {
      await dropSeat(profile.address, signMessage, wallet.id, seat)
      setRemoving(null)
    })
  const confirm = () =>
    run('confirm', async () => {
      await confirmShared(profile.address, signMessage, wallet.id)
    })
  const open = wallet.seats.filter((x) => !x.taken)
  const tookIt = (by: Address | null) =>
    by ? wallet.members.find((m) => isAddressEqual(m.wallet, by)) : undefined

  return (
    <div className="sh-seats">
      <div className="sh-seats-head">
        <strong>By link</strong>
        {open.length && !codes ? (
          <button
            type="button"
            className="mini"
            disabled={busy !== null}
            onClick={() => void showLinks()}
          >
            <Icon name="share" size={14} /> {busy === 'links' ? 'One moment…' : 'Show links'}
          </button>
        ) : null}
      </div>
      <ul className="sh-seat-list">
        {wallet.seats.map((seat) => {
          const who = tookIt(seat.taken_by)
          const code = codes?.[seat.id]
          return (
            <li key={seat.id} className="sh-seat" data-taken={seat.taken ? 'yes' : 'no'}>
              <div className="sh-seat-row">
                <Avatar name={who?.name ?? seat.name} id={seat.taken_by ?? seat.id} size={32} />
                <span>
                  <strong>{who ? who.name : seat.name}</strong>
                  <small>
                    {seat.taken && seat.taken_by
                      ? `Took ${firstName(seat.name)}’s link · ${short(seat.taken_by)}`
                      : 'Their link isn’t opened yet'}
                  </small>
                </span>
              </div>
              {code && !seat.taken ? (
                <div className="sh-seat-link">
                  <code title={inviteUrl(code)}>{inviteUrl(code).replace(/^https?:\/\//, '')}</code>
                  <CopyButton text={inviteUrl(code)} className="mini" />
                </div>
              ) : null}
              {removing === seat.id ? (
                <div className="sh-actions">
                  <span className="sh-fine">
                    {seat.taken ? `${firstName(who?.name ?? seat.name)} leaves, and the` : 'The'}{' '}
                    wallet has one person fewer.
                  </span>
                  <button
                    type="button"
                    className="mini"
                    disabled={busy !== null}
                    onClick={() => setRemoving(null)}
                  >
                    Keep
                  </button>
                  <button
                    type="button"
                    className="mini mini-ink"
                    disabled={busy !== null}
                    onClick={() => void drop(seat.id)}
                  >
                    {busy === `drop:${seat.id}` ? 'Removing…' : 'Remove'}
                  </button>
                </div>
              ) : (
                <div className="sh-actions">
                  <button
                    type="button"
                    className="mini"
                    disabled={busy !== null}
                    onClick={() => setRemoving(seat.id)}
                  >
                    Remove
                  </button>
                  {seat.taken ? (
                    <button
                      type="button"
                      className="mini"
                      disabled={busy !== null}
                      onClick={() => void reopen(seat.id)}
                    >
                      {busy === `reopen:${seat.id}` ? 'One moment…' : 'Not them? New link'}
                    </button>
                  ) : null}
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {wallet.waiting_for_maker ? (
        <div className="sh-check">
          <p>
            Everyone’s in. Check that each link reached the right person, then make it: its address
            works from then on.
          </p>
          <button
            type="button"
            className="pill pill-block"
            data-tone="coral"
            disabled={busy !== null}
            onClick={() => void confirm()}
          >
            <span className="pill-label">{busy === 'confirm' ? 'Making it…' : 'Make it'}</span>
            <span className="pill-cap">
              <Icon name="check" size={18} />
            </span>
          </button>
        </div>
      ) : null}
      {error ? <p className="form-error">{error}</p> : null}
    </div>
  )
}

// ── Joining by link ─────────────────────────────────────────────────────────────────────────

/**
 * Someone opened a seat's link: what the wallet is and who's in it, then joining with this wallet's
 * own key. A visitor without a wallet makes one first (the shell's Welcome), then lands back here.
 */
export function JoinSharedScreen({ code }: { code: string }) {
  const { profile, signMessage } = useWallet()
  const [invite, setInvite] = useState<SharedInvitePreview | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [joined, setJoined] = useState(false)

  useEffect(() => {
    void invitePreview(code)
      .then(setInvite)
      .catch((e: unknown) => setProblem(e instanceof Error ? e.message : 'This link didn’t open.'))
  }, [code])
  useEffect(() => {
    if (profile?.name && !profile.name.startsWith('0x')) setName((now) => now || profile.name)
  }, [profile?.name])

  if (!profile) return null

  const join = async () => {
    setBusy(true)
    setError(null)
    try {
      await claimInvite(profile.address, signMessage, code, name.trim() || undefined)
      setJoined(true)
    } catch (e) {
      setError(problemOf(e))
    } finally {
      setBusy(false)
    }
  }

  if (!invite)
    return (
      <div className="w-screen sh">
        <ScreenHead title="Shared wallet" />
        {problem ? (
          <div className="w-empty w-empty-art">
            <Art name="reni-oops" size={130} className="w-bob" />
            <strong>This link didn’t open</strong>
            <span>{problem} Ask whoever sent it for a new one.</span>
          </div>
        ) : (
          <div className="w-loading" aria-busy="true" />
        )}
      </div>
    )

  const { shared, seat } = invite
  const maker = shared.members.find((m) => isAddressEqual(m.wallet, shared.created_by))
  const makerName = maker ? firstName(maker.name) : 'Someone'
  const own = shared.members.some((m) => isAddressEqual(m.wallet, profile.address))
  const closed = shared.status !== 'inviting'
  const gone = !joined && (seat.taken || closed || own)

  return (
    <div className="w-screen sh">
      <ScreenHead title="Shared wallet" />
      <section className="bk-hero sh-join" data-state={joined ? 'on' : 'off'}>
        <span className="bk-badge">
          <Icon name="user" size={14} /> {makerName} invited {firstName(seat.name)}
        </span>
        <h1>{shared.name}</h1>
        <p>
          {shared.threshold === 1
            ? `One wallet for ${shared.people} people. Any of you can pay from it on your own.`
            : `One wallet for ${shared.people} people. Any ${shared.threshold} of you must say yes before money leaves, and Tempo checks it.`}
        </p>
        <div className="sh-faces">
          {shared.members.map((m) => (
            <span key={m.wallet} className="sh-face" data-status={m.status}>
              <Avatar name={m.name} id={m.wallet} size={34} />
              <small>{firstName(m.name)}</small>
            </span>
          ))}
          {/* This seat: yours once you've joined, waiting for you until then. */}
          {gone ? null : (
            <span
              className="sh-face"
              data-status={joined ? 'joined' : 'invited'}
              data-link={joined ? undefined : 'yes'}
            >
              <Avatar name={name || seat.name} id={profile.address} size={34} />
              <small>{joined ? 'You' : firstName(name || seat.name)}</small>
            </span>
          )}
          {(shared.waiting ?? []).map((who, i) => (
            // Seats are only names here, and two can share one.
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list from one read
            <span key={`${who}:${i}`} className="sh-face" data-status="invited" data-link="yes">
              <Avatar name={who} id={`${who}:${i}`} size={34} />
              <small>{firstName(who)}</small>
            </span>
          ))}
        </div>
      </section>

      {joined ? (
        <>
          <p className="sh-fine sh-join-note">
            You’re in. {makerName} checks who joined by link, then the wallet is made, and it shows
            under Shared wallets with its address.
          </p>
          <Link href="/wallet/shared" className="pill pill-block bk-go" data-tone="coral">
            <span className="pill-label">See your shared wallets</span>
            <span className="pill-cap">
              <Icon name="arrow" size={18} />
            </span>
          </Link>
        </>
      ) : gone ? (
        <>
          <p className="form-error">
            {own
              ? 'You’re in this shared wallet already.'
              : closed
                ? `This shared wallet is made already. Ask ${makerName} if you should be in it.`
                : `Someone took this place already. If it was meant for you, ask ${makerName} for a new link.`}
          </p>
          <Link href="/wallet/shared" className="pill pill-block bk-go" data-tone="ink">
            <span className="pill-label">Your shared wallets</span>
            <span className="pill-cap">
              <Icon name="arrow" size={18} />
            </span>
          </Link>
        </>
      ) : (
        <>
          <label className="bk-label" htmlFor="sh-join-name">
            Your name, as the others see it
          </label>
          <input
            id="sh-join-name"
            className="bk-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={seat.name}
            maxLength={40}
          />
          {error ? <p className="form-error">{error}</p> : null}
          <button
            type="button"
            className="pill pill-block bk-go"
            data-tone="coral"
            disabled={busy}
            onClick={() => void join()}
          >
            <span className="pill-label">{busy ? 'Joining…' : `Join ${shared.name}`}</span>
            <span className="pill-cap">
              <Icon name="arrow" size={18} />
            </span>
          </button>
          <p className="bk-fine">
            You approve its payments with this wallet’s passkey, from your own Ren. Joining moves no
            money. {makerName} checks who joined by link before it’s made.
          </p>
        </>
      )}
    </div>
  )
}

// ── Making one ──────────────────────────────────────────────────────────────────────────────

export function NewSharedScreen() {
  const { profile, contacts, signMessage } = useWallet()
  const router = useRouter()
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<{ wallet: Address; name: string }[]>([])
  const [typed, setTyped] = useState('')
  // People without a Ren address yet, by name: each gets a link to join with.
  const [seats, setSeats] = useState<{ key: string; name: string }[]>([])
  const [seatName, setSeatName] = useState('')
  const [threshold, setThreshold] = useState(2)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Made, with links to send: shown once, here.
  const [made, setMade] = useState<{ name: string; links: SharedLink[] } | null>(null)
  if (!profile) return null
  if (made) return <SendLinks name={made.name} links={made.links} />

  const others = picked.length + seats.length
  const total = others + 1
  const full = others >= MAX_OTHERS
  const toggle = (wallet: Address, who: string) =>
    setPicked((now) =>
      now.some((p) => isAddressEqual(p.wallet, wallet))
        ? now.filter((p) => !isAddressEqual(p.wallet, wallet))
        : full
          ? now
          : [...now, { wallet, name: who }],
    )
  const addSeat = () => {
    const who = seatName.trim()
    if (!who) return setError('Write the name of who the link is for.')
    if (full) return setError(`A shared wallet has ${MAX_OTHERS + 1} people at most.`)
    setError(null)
    setSeats((now) => [...now, { key: crypto.randomUUID(), name: who }])
    setSeatName('')
  }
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
    if (others < 1) return setError('Add at least one other person.')
    setBusy(true)
    setError(null)
    try {
      const shared = await makeShared(profile.address, signMessage, {
        name: name.trim(),
        yourName: profile.name,
        threshold: Math.min(threshold, total),
        members: picked,
        links: seats.map((seat) => ({ name: seat.name })),
      })
      if (shared.links.length) setMade({ name: shared.name, links: shared.links })
      else router.push('/wallet/shared')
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

      <h2 className="bk-label">Not on Ren yet? Invite by link</h2>
      {seats.length ? (
        <div className="sh-people">
          {seats.map((seat) => (
            <button
              key={seat.key}
              type="button"
              className="sh-person"
              data-on="yes"
              data-link="yes"
              aria-label={`Remove the link for ${seat.name}`}
              onClick={() => setSeats((now) => now.filter((x) => x.key !== seat.key))}
            >
              <span className="sh-link-mark" aria-hidden="true">
                <Icon name="share" size={14} />
              </span>
              <span>{seat.name}</span>
              <Icon name="close" size={14} />
            </button>
          ))}
        </div>
      ) : null}
      <form
        className="sh-add"
        onSubmit={(e) => {
          e.preventDefault()
          addSeat()
        }}
      >
        <input
          className="bk-input"
          value={seatName}
          onChange={(e) => setSeatName(e.target.value)}
          placeholder="Their name"
          maxLength={40}
          aria-label="Name of who the link is for"
        />
        <button type="submit" className="mini mini-ink">
          Add link
        </button>
      </form>
      <p className="bk-fine">
        They open the link, make a Ren wallet if they need one, and join. You check who joined
        before the wallet is made.
      </p>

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
        {seats.length
          ? 'Each person joins from their own Ren. Its address works once everyone has, and you’ve checked who came by link.'
          : 'Each person joins from their own Ren. Its address works as soon as everyone has.'}
      </p>
    </div>
  )
}

/** Everyone but the maker: a shared wallet has eight people at most (the API's MAX_SHARED_MEMBERS). */
const MAX_OTHERS = 7

/**
 * Just made, with seats by link: each link, to send to its person. They're shown to the maker only,
 * here and again from the list while nobody has taken them.
 */
function SendLinks({ name, links }: { name: string; links: SharedLink[] }) {
  return (
    <div className="w-screen sh">
      <ScreenHead title="Send the links" />
      <section className="bk-hero" data-state="off">
        <span className="bk-badge">
          <Icon name="share" size={14} /> {name}
        </span>
        <h1>{links.length === 1 ? 'One link to send.' : `${links.length} links to send.`}</h1>
        <p>
          Send each to its person only: whoever opens it first takes that place. You’ll see who did,
          and the wallet is made once you’ve checked.
        </p>
      </section>
      <ul className="sh-links">
        {links.map((l, i) => (
          <SeatLink key={l.id} link={l} index={i} />
        ))}
      </ul>
      <Link href="/wallet/shared" className="pill pill-block bk-go" data-tone="coral">
        <span className="pill-label">Done</span>
        <span className="pill-cap">
          <Icon name="check" size={18} />
        </span>
      </Link>
    </div>
  )
}

/** One seat's link: who it's for, and ways to send it. */
function SeatLink({ link, index }: { link: SharedLink; index: number }) {
  const url = inviteUrl(link.code)
  const [shared, setShared] = useState(false)
  const share = async () => {
    const nav = navigator as Navigator & { share?: (data: ShareData) => Promise<void> }
    const text = `Join our shared wallet on Ren, ${firstName(link.name)}:`
    if (nav.share) await nav.share({ title: 'A shared wallet', text, url }).catch(() => {})
    else {
      await navigator.clipboard.writeText(`${text} ${url}`).catch(() => {})
      setShared(true)
      setTimeout(() => setShared(false), 1600)
    }
  }
  return (
    <li className="sh-link" style={{ '--i': index } as React.CSSProperties}>
      <Avatar name={link.name} id={link.id} size={36} />
      <span>
        <strong>For {link.name}</strong>
        <code title={url}>{url.replace(/^https?:\/\//, '')}</code>
      </span>
      <span className="sh-link-actions">
        <CopyButton text={url} className="mini" />
        <button type="button" className="mini mini-ink" onClick={() => void share()}>
          <Icon name={shared ? 'check' : 'share'} size={16} /> {shared ? 'Copied' : 'Send'}
        </button>
      </span>
    </li>
  )
}

// ── One shared wallet ───────────────────────────────────────────────────────────────────────

export function SharedWalletScreen({ account }: { account: string }) {
  const { profile, network, contacts, signMessage, deviceKey, keys } = useWallet()
  const [detail, setDetail] = useState<SharedDetail | null>(null)
  const [view, setView] = useState<WalletAccountView | null>(null)
  const [balance, setBalance] = useState<bigint | null>(null)
  const [paying, setPaying] = useState(false)
  const [to, setTo] = useState('')
  const [typed, setTyped] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Why the wallet hasn't opened yet (a failed read), apart from a failed action's `error`.
  const [unloaded, setUnloaded] = useState<string | null>(null)
  const address = isAddress(account) ? getAddress(account) : null

  // The first read may ask for the passkey; the refreshes after it never do.
  const load = useCallback(
    async (ask = true) => {
      if (!profile || !address) return
      const token = ask ? keys.token() : Promise.resolve(keys.tokenIfOpen())
      const [d, v, b] = await Promise.all([
        token
          .then((t) => (t ? sharedDetail(profile.address, address, t) : null))
          .catch((e) => {
            setUnloaded(problemOf(e))
            return null
          }),
        getWalletAccount(address).catch(() => {
          setUnloaded('Tempo didn’t answer. Ren keeps trying; nothing changed.')
          return null
        }),
        balanceOf(network, address).catch(() => null),
      ])
      if (d) setDetail(d)
      if (v) setView(v)
      if (d && v) setUnloaded(null)
      if (b !== null) setBalance(b)
    },
    [address, keys.token, keys.tokenIfOpen, network, profile],
  )
  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(false), 5000)
    return () => clearInterval(timer)
  }, [load])
  const flash = useFlash(balance)

  if (!profile || !address) return null
  if (!detail || !view)
    return (
      <div className="w-screen sh">
        <ScreenHead title="Shared wallet" />
        {unloaded ? (
          <p className="form-error">{unloaded}</p>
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
          {balance === null ? '…' : formatUsd(balance)}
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
  const { profile, account, keys } = useWallet()
  const [shared, setShared] = useState<{ wallets: number; invites: number } | null>(null)
  // Home never asks for the passkey: counts show once this tab has signed in.
  const signedIn = keys.status === 'ready'
  useEffect(() => {
    if (!profile || !signedIn) return
    let live = true
    const load = () => {
      const token = keys.tokenIfOpen()
      if (!token) return
      sharedOf(profile.address, token)
        .then((d) => live && setShared({ wallets: d.wallets.length, invites: d.invites.length }))
        .catch(() => {})
    }
    void load()
    const timer = setInterval(load, 10_000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [profile, signedIn, keys.tokenIfOpen])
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
