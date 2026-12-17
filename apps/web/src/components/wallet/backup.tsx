'use client'

import { useCallback, useEffect, useState } from 'react'
import { Art, Icon, type IconName } from '@/components/brand'
import type { SignerView } from '@/lib/wallet/account'
import { changeProblem } from '@/lib/wallet/signed'
import '@/styles/backup.css'
import { ScreenHead } from './activity'
import { short, useWallet } from './provider'

/** Where people usually keep a backup passkey, as its name among the wallet's signers. */
const PLACES: { label: string; hint: string; icon: IconName }[] = [
  { label: 'Security key', hint: 'A YubiKey or similar', icon: 'lock' },
  { label: 'Another phone', hint: 'Yours or someone you trust', icon: 'tap' },
  { label: 'Password manager', hint: '1Password, Google, Bitwarden', icon: 'key' },
]

type Step = 'passkey' | 'tempo' | 'saving'
const STEP_WORDS: Record<Step, string> = {
  passkey: 'Make the backup passkey…',
  tempo: 'Adding it on Tempo…',
  saving: 'Saving…',
}
const STEP_ORDER: Step[] = ['passkey', 'tempo', 'saving']

/** The three steps of a change on Tempo, each lighting as it's reached. */
export function Steps({ at, labels }: { at: Step; labels: [string, string, string] }) {
  const now = STEP_ORDER.indexOf(at)
  return (
    <ol className="bk-steps" aria-label="Progress">
      {labels.map((label, i) => (
        <li key={label} data-state={i < now ? 'done' : i === now ? 'now' : 'next'}>
          {label}
        </li>
      ))}
    </ol>
  )
}

const when = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

/**
 * A backup for your wallet (Tempo T14): your wallet upgrades in place to two signers, the key your
 * Ren passkey gives this wallet and a backup passkey, either of which approves on its own. Same
 * address, same balance, same keys. Lose your phone, and the backup puts a new phone in its place;
 * the lost phone can't approve anything after that.
 */
export function BackupScreen() {
  const { profile, account, addBackup, refreshAccount } = useWallet()
  const [place, setPlace] = useState(PLACES[0]?.label ?? 'Backup passkey')
  const [step, setStep] = useState<Step | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Tempo didn't answer when Ren read who controls the wallet: say so, with a way to ask again.
  const [unread, setUnread] = useState(false)
  const [reading, setReading] = useState(false)
  const read = useCallback(async () => {
    setReading(true)
    const next = await refreshAccount().catch(() => null)
    setUnread(!next)
    setReading(false)
  }, [refreshAccount])
  const tempoSignIn = profile?.via === 'tempo'
  useEffect(() => {
    if (account || tempoSignIn) return
    const t = setTimeout(() => void read(), 4_000)
    return () => clearTimeout(t)
  }, [account, tempoSignIn, read])
  if (!profile) return null

  const here = (profile.signer ?? profile.address).toLowerCase()
  const add = async () => {
    setError(null)
    // Answer the tap at once: opening the wallet may ask for the passkey before anything else shows.
    setStep('passkey')
    try {
      await addBackup(place, setStep)
    } catch (e) {
      setError(changeProblem(e))
    } finally {
      setStep(null)
    }
  }

  if (tempoSignIn)
    return (
      <div className="w-screen bk">
        <ScreenHead title="Backup" />
        <div className="w-empty w-empty-art">
          <Art name="reni-peek" size={120} />
          <strong>Your Tempo account keeps its own keys</strong>
          <span>
            A backup passkey is for a Ren wallet with its own passkey. Your Tempo account is
            recovered through Tempo.
          </span>
        </div>
      </div>
    )

  if (account === null)
    return (
      <div className="w-screen bk">
        <ScreenHead title="Backup" />
        {unread && !reading ? (
          <div className="w-empty w-empty-art">
            <Art name="reni-oops" size={120} />
            <strong>Your wallet didn’t open</strong>
            <span>Tempo didn’t answer. Nothing changed. Try again in a moment.</span>
            <button type="button" className="pill" data-tone="ink" onClick={() => void read()}>
              <span className="pill-label">Try again</span>
              <span className="pill-cap">
                <Icon name="arrow" size={18} />
              </span>
            </button>
          </div>
        ) : (
          <div className="w-loading" aria-busy="true" />
        )}
      </div>
    )

  if (account.config && account.kind === 'personal')
    return (
      <div className="w-screen bk">
        <ScreenHead title="Backup" />
        <section className="bk-hero" data-state="on">
          <span className="bk-badge">
            <Icon name="check" size={14} /> Backed up on Tempo
          </span>
          <h1>Lose your phone, keep your wallet.</h1>
          <p>Either key below approves on its own. Your address and balance never change.</p>
        </section>
        <ul className="bk-signers">
          {account.signers.map((s) => (
            <Signer key={s.address} signer={s} here={s.address.toLowerCase() === here} />
          ))}
        </ul>
        <div className="bk-rules">
          <span>Either one approves</span>
          <span>Same address</span>
          <span>Checked by Tempo</span>
        </div>
        <section className="bk-how">
          <h2>If you lose this phone</h2>
          <ol>
            <li>Open Ren on your new phone or at renpay.app.</li>
            <li>
              Choose <strong>Recover with a backup</strong> and use your backup passkey.
            </li>
            <li>Your wallet comes back here. The lost phone can’t approve anything again.</li>
          </ol>
        </section>
      </div>
    )

  return (
    <div className="w-screen bk">
      <ScreenHead title="Backup" />
      <section className="bk-hero" data-state="off">
        <span className="bk-badge">
          <Icon name="lock" size={14} /> New on Tempo
        </span>
        <h1>Lose your phone, keep your wallet.</h1>
        <p>
          Add a backup passkey. If this phone is ever lost, the backup brings your wallet back at
          the same address, with everything in it.
        </p>
      </section>

      <div className="bk-pair" aria-hidden="true">
        <div className="bk-key" data-on="yes">
          <Icon name="face" size={18} />
          <strong>Your Ren passkey</strong>
          <small>{short(profile.address)}</small>
        </div>
        <span className="bk-or">or</span>
        <div className="bk-key" data-on={step ? 'soon' : 'no'}>
          <Icon name="key" size={18} />
          <strong>{place}</strong>
          <small>Backup</small>
        </div>
      </div>

      <h2 className="bk-label">Where will you keep it?</h2>
      <div className="bk-places">
        {PLACES.map((p) => (
          <button
            key={p.label}
            type="button"
            aria-pressed={place === p.label}
            data-on={place === p.label ? 'yes' : 'no'}
            disabled={step !== null}
            onClick={() => setPlace(p.label)}
          >
            <Icon name={p.icon} size={18} />
            <span>
              <strong>{p.label}</strong>
              <small>{p.hint}</small>
            </span>
          </button>
        ))}
      </div>
      <p className="bk-fine">
        Keep it somewhere other than this phone. When your browser asks where to save it, choose
        that place.
      </p>

      {error ? <p className="form-error">{error}</p> : null}
      <button
        type="button"
        className="pill pill-block bk-go"
        data-tone="coral"
        disabled={step !== null}
        onClick={() => void add()}
      >
        <span className="pill-label">{step ? STEP_WORDS[step] : 'Add a backup passkey'}</span>
        <span className="pill-cap">
          {step ? <span className="spinner" aria-hidden="true" /> : <Icon name="plus" size={18} />}
        </span>
      </button>
      {step ? (
        <Steps at={step} labels={['Backup passkey', 'Added on Tempo', 'Saved']} />
      ) : (
        <p className="bk-fine">
          Your wallet keeps its address, balance and keys. Ren pays the network fee.
        </p>
      )}
    </div>
  )
}

function Signer({ signer, here }: { signer: SignerView; here: boolean }) {
  return (
    <li className="bk-signer">
      <span className="bk-signer-icon" data-kind={signer.kind}>
        <Icon name={signer.kind === 'passkey' ? 'key' : 'face'} size={18} />
      </span>
      <span className="bk-signer-what">
        <strong>
          {signer.label}
          {here ? <em>This device</em> : null}
        </strong>
        <small>
          {signer.kind === 'passkey' ? 'Backup passkey' : 'Ren passkey'} · added{' '}
          {when(signer.added_at)}
        </small>
      </span>
      <code>{short(signer.address)}</code>
    </li>
  )
}
