'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Icon } from '@/components/brand'
import { chainName, onTempo } from '@/lib/chain'
import { AllowanceCards } from './allowance'
import { Doors, HomeField } from './home-field'
import { OtherDollarsCard } from './other-dollars'
import { isTempoAccount, isUnnamed, useWallet } from './provider'
import { Avatar, EntryRow, isFresh } from './ui'
import { WhoCanSpend } from './who'

/** Today, Yesterday, or the date: the headings Recent is grouped under. */
function dayOf(at: number) {
  const d = new Date(at)
  const today = new Date()
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === new Date(today.getTime() - 86_400_000).toDateString()) return 'Yesterday'
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' })
}

/**
 * Home: the balance on a dark vault card with Reni holding the key, Pay, Send, Request and Add
 * money as tiles, then who can spend your money as a stack of cards (agents, family, cards, each
 * with what it has left and a freeze button), the wallet's other tiles, the people you pay and
 * what just happened. On a desk the card and the tiles sit over the sheet's two columns.
 */
export function Home() {
  const { profile, balance, activity, activityLoaded, activityUnread, contacts } = useWallet()
  if (!profile) return null
  // A Tempo Account is the wallet: what needs a Ren passkey (keys, backup, cards, a shop) stays off.
  const ren = !isTempoAccount(profile)
  const firstRun = balance === 0n && activity.length === 0
  const newest = activity[0]
  const fresh = newest && isFresh(newest) ? newest : null

  const recent: React.ReactNode[] = []
  let lastDay = ''
  for (const [rank, entry] of activity.slice(0, 6).entries()) {
    const day = dayOf(entry.at)
    if (day !== lastDay)
      recent.push(
        <p key={`day-${entry.id}`} className="w-recent-day" data-rank={rank}>
          {day}
        </p>,
      )
    lastDay = day
    recent.push(<EntryRow key={entry.id} entry={entry} rank={rank} />)
  }

  return (
    <div className="w-screen w-home hf-page hf-home home-slab">
      <HomeField fresh={fresh} />

      <div className="hf-sheet">
        <div className="hf-sheet-main">
          {profile.name ? null : <NameYourself />}
          {ren ? (
            <>
              <WhoCanSpend />
              <Doors withKeys={false} />
              <OtherDollarsCard />
              <AllowanceCards />
            </>
          ) : (
            <TempoAccountCard />
          )}
        </div>

        <div className="hf-sheet-side">
          {firstRun ? (
            <FirstSteps />
          ) : (
            <>
              <div className="w-section-row">
                <h2 className="w-section">Send again</h2>
                {contacts.length > 0 ? (
                  <Link href="/wallet/send" className="w-see-all">
                    All people
                  </Link>
                ) : null}
              </div>
              <div className="w-people">
                <Link href="/wallet/send" className="w-person" aria-label="Pay someone new">
                  <span className="w-person-new">
                    <Icon name="plus" size={22} />
                  </span>
                  <span>New</span>
                </Link>
                {contacts.slice(0, 8).map((c) => (
                  <Link
                    key={c.address}
                    href={`/wallet/send/${c.address}?name=${encodeURIComponent(c.name)}${c.currency ? `&cur=${c.currency}` : ''}`}
                    className="w-person"
                    aria-label={`Send to ${c.name}`}
                  >
                    <Avatar name={c.name} id={c.address} size={56} />
                    <span>{isUnnamed(c.name) ? c.address.slice(0, 6) : c.name.split(' ')[0]}</span>
                  </Link>
                ))}
              </div>

              <div className="w-section-row">
                <h2 className="w-section">Recent</h2>
                {activity.length > 3 ? (
                  <Link href="/wallet/activity" className="w-see-all">
                    See all
                  </Link>
                ) : null}
              </div>
              {activity.length === 0 && !activityLoaded ? (
                <p className="w-quiet">
                  {activityUnread
                    ? 'Your payments didn’t load. Ren keeps trying.'
                    : 'Loading your payments…'}
                </p>
              ) : activity.length === 0 ? (
                <p className="w-quiet">Your payments show up here the moment they land.</p>
              ) : (
                <div className="w-entries" data-more={activity.length > 3 ? 'true' : undefined}>
                  {recent}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * A wallet that is the person's Tempo Account (Sign in with Tempo): Tempo holds its keys, and Ren
 * sends from it without asking up to the day's limit Tempo set for Ren.
 */
function TempoAccountCard() {
  const { profile } = useWallet()
  return (
    <Link href="/wallet/profile" className="w-keyscard w-tempo-card">
      <span className="w-keyscard-icon w-keyscard-icon-key">
        <Icon name="bolt" size={20} />
      </span>
      <span className="w-keyscard-text">
        <small>Your Tempo account</small>
        <strong>{profile?.email || 'Signed in with Tempo'}</strong>
        <span>Ren sends up to $50 a day without asking. More, and Tempo asks you.</span>
      </span>
      <span className="w-privcard-go w-keyscard-arrow" aria-hidden="true">
        <Icon name="arrow" size={18} />
      </span>
    </Link>
  )
}

/** A new wallet's first three things, each one tap from here. */
function FirstSteps() {
  const { network } = useWallet()
  const testnet = network === 'testnet'
  const steps = [
    {
      href: '/wallet/add',
      title: testnet ? 'Add test dollars' : 'Add money',
      sub: testnet
        ? `$5 a day, free on ${chainName} testnet`
        : `Send ${onTempo ? 'OUSD' : 'AUSD'} on ${chainName} to your address`,
    },
    { href: '/wallet/pay', title: 'Pay a shop', sub: 'Scan its code or open its link' },
    { href: '/wallet/send', title: 'Send to a friend', sub: 'By name or link. Ren covers the fee' },
  ]
  return (
    <section className="w-steps" aria-label="Three things to try">
      <div className="w-section-row">
        <h2 className="w-section">Three things to try</h2>
        <span className="w-see-all">0 of 3 done</span>
      </div>
      <ol className="w-steps-list">
        {steps.map((step, i) => (
          <li key={step.href}>
            <Link href={step.href} className={`w-step${i === 0 ? ' w-step-next' : ''}`}>
              <span className="w-step-n">{i + 1}</span>
              <span className="w-step-text">
                <strong>{step.title}</strong>
                <span>{step.sub}</span>
              </span>
              <span className="w-step-go">
                <Icon name="chevron" size={16} />
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** A wallet from before names were kept: ask once, like the app's restore does. */
function NameYourself() {
  const { setName } = useWallet()
  const [name, setText] = useState('')
  return (
    <form
      className="w-nameyourself"
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim()) setName(name)
      }}
    >
      <label htmlFor="w-name-yourself">
        <strong>What should people call you?</strong>
        <span>It’s the name people see when you ask them for money.</span>
      </label>
      <div className="w-nameyourself-row">
        <input
          id="w-name-yourself"
          value={name}
          onChange={(e) => setText(e.target.value)}
          placeholder="Your name"
          maxLength={40}
          autoComplete="name"
        />
        <button type="submit" className="pill" data-tone="ink" disabled={!name.trim()}>
          <span className="pill-label">Save</span>
          <span className="pill-cap">
            <Icon name="check" size={18} />
          </span>
        </button>
      </div>
    </form>
  )
}
