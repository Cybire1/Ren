'use client'

import type { PasskeyCredentialMetadata } from '@category-labs/mera'
import { cleanPictureCode, type NetworkId } from '@kova/monad'
import { getNetwork, getToken, STABLECOIN_DEX, type SwapIn } from '@kova/tempo'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { type Address, getAddress, type Hex, isAddress, type LocalAccount } from 'viem'
import { onTempo } from '@/lib/chain'
import {
  createKovaPasskey,
  openKovaPasskey,
  openSigningSession,
  passkeyProblem,
} from '@/lib/passkey'
import { openVault, sealAndUpload, type VaultContents } from '@/lib/vault'
import {
  addBackup as addBackupOnChain,
  approverFor,
  findRecovery,
  getWalletAccount,
  type Recovery,
  recoverWith,
  recoveryFor,
  type WalletAccountView,
  walletsOfKey,
} from '@/lib/wallet/account'
import {
  balanceOf,
  type ChargeToPay,
  addTestDollars as fetchTestDollars,
  type IndexedTransfer,
  type Moved,
  payCharge,
  sendMoney,
  transfersAfter,
} from '@/lib/wallet/chain'
import {
  type OtherHolding,
  otherDollarBalances,
  relayedClient,
  turnIntoDollars as turnIntoDollarsOnChain,
} from '@/lib/wallet/chain-tempo'
import {
  type DisplayCurrency,
  guessCurrency,
  isDisplayCurrency,
  type LiveRates,
  type Rates,
  ratesFrom,
} from '@/lib/wallet/money'
import { fetchNoteKey, noteKeys, openNote, publishNoteKey } from '@/lib/wallet/notes'
import { endSession, sessionAccount, spend, startSession } from '@/lib/wallet/session'
import { payWithTempo, signInWithTempo, signOutOfTempo } from '@/lib/wallet/tempo-id'
import { lockZone, type ZoneConfig } from '@/lib/wallet/zone'
import { type KeysValue, useKeys } from './keys-state'
import { PicturesContext } from './pictures'
import { isZonePortal, type PrivateValue, usePrivate } from './private-state'

/**
 * Kova Pay on the web: your wallet, from your passkey, the one the Kova app uses.
 *
 * This is the app's wallet (apps/mobile src/lib/wallet.tsx) for a browser. Nothing secret is kept:
 * the browser remembers only who you are (address, name, currency, which passkey) so your balance
 * and history show without a prompt. Moving money asks the passkey, and then a signing session
 * approves small amounts for a few minutes, in memory only. Your history is Kova's index of
 * Monad, so it's the same on every device; names and notes you add are sealed in your vault.
 */

export interface Profile {
  address: Address
  /**
   * The key this browser's passkey derives, when it isn't the wallet's own address: a wallet
   * recovered with a backup (Tempo T14) keeps its address, and its new key signs for it.
   */
  signer?: Address
  name: string
  currency: DisplayCurrency
  /** Your picture's code (@kova/monad avatar.ts): initials or an emoji. None means your Gummy. */
  pic?: string
  /** The Ren passkey that opens this wallet. Absent for a Tempo Account. */
  passkey?: PasskeyCredentialMetadata
  /**
   * `tempo`: the wallet is the person's Tempo Account (Sign in with Tempo, lib/wallet/tempo-id.ts).
   * Tempo holds its keys; Ren holds an access key Tempo limits, and features that need a Ren
   * passkey (backup, shared wallets, keys, private dollars, cards, a shop) stay off.
   */
  via?: 'tempo'
  /** The email the Tempo Account signs in with. */
  email?: string
  createdAt: number
}

/** Whether this wallet is a Tempo Account rather than a Ren passkey wallet. */
export const isTempoAccount = (profile: Profile | null) => profile?.via === 'tempo'

/** Said when a Tempo Account reaches something only a Ren passkey wallet does. */
export const PASSKEY_ONLY =
  'This needs a Ren wallet with its own passkey. Your Tempo account sends, receives and pays.'

/** How a Tempo account approves a payment: Ren's access key within its daily limit, else Tempo. */
export const TEMPO_APPROVES =
  'Up to $50 a day goes at once. Above that, Tempo’s window asks you to approve.'

export type EntryKind = 'paid' | 'sent' | 'received' | 'added'

export interface Entry {
  id: string
  kind: EntryKind
  /** Base units (6 decimals). */
  amount: string
  name: string
  detail: string
  /** The other side: who you paid, or who paid you. */
  address?: string
  txHash: string
  explorer?: string
  /** How long a payment made here took, when this browser made it. */
  ms?: number
  at: number
  /** `detail` is a private note: readable by both of you, or (they had no note key) by you alone. */
  private?: 'both' | 'you'
  /** A private note this browser can't open until the passkey is used (the key lives in memory). */
  locked?: boolean
  /** Dollars between your balance and your private balance (a Tempo Zone), not to a person. */
  zone?: boolean
}

export interface ShopToday {
  name: string
  today: { total: string; count: number } | null
}

export interface Contact {
  address: string
  name: string
  currency?: DisplayCurrency
  /** The picture their link carried, if they chose one. */
  pic?: string
}

/** What this browser adds to a payment it made: who it was for and what for. Chain history has neither. */
interface Note {
  name: string
  detail: string
  ms: number
  kind: 'paid' | 'sent' | 'added'
  to: string
  amount: string
  at: number
  explorer: string
  private?: 'both' | 'you'
}

const PROFILE = 'kova.web.profile.v1'
const HIDE = 'kova.web.hideBalance.v1'
const notesKey = (address: string) => `kova.web.notes.v1.${address.toLowerCase()}`
/** A Tempo Account's people, kept on this browser: it has no Ren passkey to seal a vault with. */
const peopleKey = (address: string) => `kova.web.people.v1.${address.toLowerCase()}`
const shopKey = (address: string) => `kova.web.shop.v1.${address.toLowerCase()}`

const read = <T,>(key: string): T | null => {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Private mode or full storage: this browser just won't remember.
  }
}

export const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`
export const isUnnamed = (name: string) => name.startsWith('0x')
const ZERO = '0x0000000000000000000000000000000000000000'

interface WalletValue {
  network: NetworkId
  /** The shop this browser is signed in to, with today's takings: the shop is a part of the wallet. */
  shop: ShopToday | null
  /** The shop this wallet opened or signed in to here before, when it isn't signed in right now. */
  knownShop: string | null
  rememberShop: (name: string) => void
  status: 'loading' | 'none' | 'ready'
  profile: Profile | null
  balance: bigint | null
  /** The last balance read failed: Tempo didn't answer (the balance shows what it last was, if any). */
  balanceUnread: boolean
  activity: Entry[]
  /** Whether this wallet's history has been read once: until then, no activity isn't "nothing yet". */
  activityLoaded: boolean
  /** The last history read failed (Ren keeps trying): shown, rather than loading for ever. */
  activityUnread: boolean
  contacts: Contact[]
  rates: Rates
  liveRates: LiveRates | null
  hideBalance: boolean
  setHideBalance: (hide: boolean) => void
  /** A new passkey and wallet, as "Create my wallet" in the app. */
  create: (name: string, currency: DisplayCurrency) => Promise<void>
  /** The wallet an existing passkey holds: the app's, or one made here before. */
  open: () => Promise<{ named: boolean }>
  /** Sign in with Tempo: the person's Tempo Account is the wallet (lib/wallet/tempo-id.ts). */
  openWithTempo: () => Promise<{ named: boolean }>
  send: (to: Contact, amount: bigint, note?: string) => Promise<Moved>
  /** Whether a private note to them can be read by them (they've published a note key). */
  noteReaches: (address: string) => Promise<boolean>
  /** Opens private notes after a reload: the note key lives in memory, so it takes the passkey. */
  readNotes: () => Promise<void>
  payCheckout: (charge: ChargeToPay) => Promise<Moved>
  /** Dollars to Ren itself with a Ren memo: a cash-out to a bank (components/wallet/naira.tsx). */
  sendToRen: (input: {
    to: Address
    amount: bigint
    memo: Hex
    name: string
    detail: string
  }) => Promise<Moved>
  addTestDollars: () => Promise<bigint>
  /** Signs a message with this wallet, such as Kova's shop sign-in (EIP-4361). Moves no money. */
  signMessage: (message: string) => Promise<`0x${string}`>
  /** Locks the wallet now: the next payment asks for the passkey. */
  lock: () => void
  setName: (name: string) => void
  setCurrency: (currency: DisplayCurrency) => void
  /** Your picture: a code from @kova/monad's avatar.ts, or undefined for your Gummy. */
  setPicture: (code: string | undefined) => void
  renameContact: (address: string, name: string) => void
  signOut: () => void
  refresh: () => Promise<void>
  /** Other dollars this wallet holds on Tempo, which Ren turns into its own (components/wallet/other-dollars.tsx). */
  otherDollars: OtherHolding[]
  /** Turns other dollars into Ren's in one transaction this wallet signs; Ren pays the fee. */
  turnIntoDollars: (swaps: SwapIn[]) => Promise<Moved>
  /** Your private balance on the site's Tempo Zone, when it has one (components/wallet/private.tsx). */
  privacy: PrivateValue
  /** Everything that can spend this wallet's dollars short of the wallet itself (components/wallet/keys.tsx). */
  keys: KeysValue
  /** Who controls this wallet (Tempo T14): its key alone, or its signers with a backup. */
  account: WalletAccountView | null
  /** Reads `account` from Tempo again; null when Tempo didn't answer or the wallet signs in with Tempo. */
  refreshAccount: () => Promise<WalletAccountView | null>
  /** Adds a backup passkey: the wallet upgrades in place on Tempo, same address and balance. */
  addBackup: (
    label: string,
    onStep?: (step: 'passkey' | 'tempo' | 'saving') => void,
  ) => Promise<void>
  /** Recovering: picks a backup passkey and finds the wallet it recovers. */
  findBackup: () => Promise<Recovery>
  /** Recovering: a new passkey here, then the backup puts its key in place of the lost ones. */
  recover: (
    recovery: Recovery,
    name: string,
    currency: DisplayCurrency,
    onStep?: (step: 'passkey' | 'tempo' | 'saving') => void,
  ) => Promise<void>
  /**
   * This device's key for approving `amount` (the session, or the passkey): what approves a
   * payment from a shared wallet (Tempo T14), where each person signs with their own key.
   */
  deviceKey: (amount: bigint) => Promise<LocalAccount>
}

/**
 * A new passkey and the wallet it holds, remembered on this browser with its session open. Used
 * by "Create my wallet", and by a guest keeping their dollars after paying with email or Google
 * (components/keep-in-kova.tsx), where no WalletProvider is mounted: /wallet picks it up after.
 */
export async function makeWallet(name: string, currency: DisplayCurrency) {
  const clean = name.trim()
  const made = await createKovaPasskey(clean).catch((error) => {
    throw new Error(passkeyProblem(error))
  })
  const { session, account } = await openSigningSession(made.prfOutput)
  startSession(session, account)
  const profile: Profile = {
    address: account.address,
    name: clean,
    currency,
    passkey: made.credential,
    createdAt: Date.now(),
  }
  write(PROFILE, profile)
  return { profile, account, vaultSecret: made.vaultSecret }
}

/** The wallet's first backup and its note key, for a wallet made outside the WalletProvider. */
export function settleNewWallet(
  profile: Profile,
  account: LocalAccount,
  vaultSecret: Uint8Array | null,
) {
  if (!vaultSecret) return
  void sealAndUpload(vaultSecret, {
    v: 1,
    name: profile.name,
    currency: profile.currency,
    contacts: [],
  }).catch(() => {})
  if (!onTempo) void publishNoteKey(account, vaultSecret).catch(() => {})
}

const WalletContext = createContext<WalletValue | null>(null)

export function useWallet(): WalletValue {
  const value = useContext(WalletContext)
  if (!value) throw new Error('useWallet needs a WalletProvider')
  return value
}

export function WalletProvider({
  network,
  shop,
  initialRates,
  zone = null,
  children,
}: {
  network: NetworkId
  shop: ShopToday | null
  initialRates: LiveRates | null
  /** The private zone this site offers, if any (lib/zone-site.ts). */
  zone?: ZoneConfig | null
  children: React.ReactNode
}) {
  const [status, setStatus] = useState<WalletValue['status']>('loading')
  const [profile, setProfile] = useState<Profile | null>(null)
  const [balance, setBalance] = useState<bigint | null>(null)
  const [otherDollars, setOtherDollars] = useState<OtherHolding[]>([])
  const [transfers, setTransfers] = useState<IndexedTransfer[]>([])
  const [activityLoaded, setActivityLoaded] = useState(false)
  const [activityUnread, setActivityUnread] = useState(false)
  const [balanceUnread, setBalanceUnread] = useState(false)
  const [notes, setNotes] = useState<Record<string, Note>>({})
  const [saved, setSaved] = useState<Contact[]>([])
  const [hideBalance, setHide] = useState(false)
  const [liveRates, setLiveRates] = useState<LiveRates | null>(initialRates)
  const [knownShop, setKnownShop] = useState<string | null>(null)
  const cursor = useRef('0')
  const vaultSecret = useRef<Uint8Array | null>(null)
  const vaultDirty = useRef(false)
  const [noteSecret, setNoteSecret] = useState<Uint8Array | null>(null)
  const [account, setAccount] = useState<WalletAccountView | null>(null)
  const accountRef = useRef<WalletAccountView | null>(null)
  const accountReadAt = useRef(0)
  accountRef.current = account ?? accountRef.current

  /** The passkey handed over the vault secret: keep it (in memory), open notes, publish the note key. */
  const takeVault = useCallback((secret: Uint8Array, account: LocalAccount) => {
    vaultSecret.current = secret
    setNoteSecret(noteKeys(secret).secretKey)
    // Private notes are sealed on Monad only, so only there do others need this wallet's note key.
    if (!onTempo) void publishNoteKey(account, secret).catch(() => {})
  }, [])

  // Who you are on this browser, if you've opened your wallet here before.
  useEffect(() => {
    const stored = read<Profile>(PROFILE)
    if (stored && isAddress(stored.address) && isDisplayCurrency(stored.currency)) {
      setProfile(stored)
      setNotes(read<Record<string, Note>>(notesKey(stored.address)) ?? {})
      if (stored.via === 'tempo') setSaved(read<Contact[]>(peopleKey(stored.address)) ?? [])
      setKnownShop(read<string>(shopKey(stored.address)))
      setStatus('ready')
    } else setStatus('none')
    setHide(read<boolean>(HIDE) ?? false)
  }, [])

  const rates = useMemo(() => ratesFrom(liveRates), [liveRates])

  // Rates change every fifteen minutes at most.
  useEffect(() => {
    const load = () =>
      fetch('/api/rates', { cache: 'no-store' })
        .then((r) => (r.ok ? (r.json() as Promise<LiveRates>) : null))
        .then((r) => r && setLiveRates(r))
        .catch(() => {})
    const timer = setInterval(load, 15 * 60_000)
    return () => clearInterval(timer)
  }, [])

  const refreshBalance = useCallback(async () => {
    if (!profile) return
    const [next, others] = await Promise.all([
      balanceOf(network, profile.address).catch(() => null),
      onTempo && profile.via !== 'tempo'
        ? otherDollarBalances(network, profile.address).catch(() => null)
        : null,
    ])
    if (next !== null) setBalance(next)
    setBalanceUnread(next === null)
    if (others !== null) setOtherDollars(others)
  }, [network, profile])

  /** New history since the last look, a page at a time until it's caught up. */
  const refreshActivity = useCallback(async () => {
    if (!profile) return
    for (let page = 0; page < 20; page++) {
      const batch = await transfersAfter(profile.address, cursor.current).catch(() => null)
      setActivityUnread(!batch)
      if (!batch) return
      if (batch.data.length) {
        setTransfers((current) => {
          const seen = new Set(current.map((t) => t.id))
          return [...current, ...batch.data.filter((t) => !seen.has(t.id))]
        })
      }
      cursor.current = batch.indexed_through
      if (!batch.has_more) {
        setActivityLoaded(true)
        return
      }
    }
  }, [profile])

  const refresh = useCallback(async () => {
    await Promise.all([refreshBalance(), refreshActivity()])
  }, [refreshBalance, refreshActivity])

  // A fresh history for each wallet, then live: the balance every few seconds, arrivals as they land.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a different wallet starts history over; renaming yourself doesn't
  useEffect(() => {
    if (!profile) return
    cursor.current = '0'
    setTransfers([])
    setActivityLoaded(false)
    setActivityUnread(false)
    setBalance(null)
    setBalanceUnread(false)
    void refresh()
    const tick = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    const timer = setInterval(tick, 5_000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [profile?.address])

  // Who controls the wallet, as Ren read it from Tempo: needed before approving anything once it
  // has a backup, since Tempo checks every approval against the configuration.
  const refreshAccount = useCallback(async () => {
    if (!profile || !onTempo || profile.via === 'tempo') return null
    const next = await getWalletAccount(profile.address).catch(() => null)
    if (next) {
      accountRef.current = next
      accountReadAt.current = Date.now()
      setAccount(next)
    }
    return next
  }, [profile])
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a different wallet reloads it
  useEffect(() => {
    setAccount(null)
    void refreshAccount()
  }, [profile?.address])

  const keepProfile = useCallback((next: Profile) => {
    setProfile(next)
    write(PROFILE, next)
  }, [])

  /** Seals who you are and your people, when the passkey has handed over the vault key. */
  const backUp = useCallback((next: VaultContents) => {
    const secret = vaultSecret.current
    if (!secret) {
      vaultDirty.current = true
      return
    }
    vaultDirty.current = false
    void sealAndUpload(secret, next).catch(() => {
      vaultDirty.current = true
    })
  }, [])

  const vaultContents = useCallback(
    (p: Profile, people: Contact[]): VaultContents => ({
      v: 1,
      name: p.name,
      currency: p.currency,
      ...(p.pic ? { pic: p.pic } : {}),
      contacts: people.map((c) => ({
        address: c.address,
        name: c.name,
        ...(c.currency ? { currency: c.currency } : {}),
        ...(c.pic ? { pic: c.pic } : {}),
      })),
    }),
    [],
  )

  const create = useCallback(
    async (name: string, currency: DisplayCurrency) => {
      const { profile: next, account, vaultSecret: secret } = await makeWallet(name, currency)
      if (secret) takeVault(secret, account)
      keepProfile(next)
      setSaved([])
      setNotes({})
      setStatus('ready')
      backUp(vaultContents(next, []))
    },
    [backUp, keepProfile, takeVault, vaultContents],
  )

  const open = useCallback(async () => {
    const asserted = await openKovaPasskey().catch((error) => {
      throw new Error(passkeyProblem(error))
    })
    // A backup passkey is for recovering a lost phone, not for opening: it would derive an empty
    // wallet of its own.
    if (onTempo && (await recoveryFor(asserted.credential.credentialId).catch(() => null)))
      throw new Error(
        'That’s your backup passkey, for when you lose your phone. Choose your Ren passkey, or Recover with a backup.',
      )
    const { session, account } = await openSigningSession(asserted.prfOutput)
    // A recovered wallet keeps its address; this key is one of its signers now.
    const wallets = onTempo ? await walletsOfKey(account.address).catch(() => []) : []
    const wallet = wallets.find((w) => w.kind === 'personal')?.address ?? account.address
    startSession(session, account)
    vaultSecret.current = asserted.vaultSecret
    if (asserted.vaultSecret) takeVault(asserted.vaultSecret, account)
    // Who you are comes back from the vault this passkey sealed, in the app or here.
    const backup = asserted.vaultSecret
      ? await openVault(asserted.vaultSecret).catch(() => null)
      : null
    const people = (backup?.contacts ?? [])
      .filter((c) => isAddress(c.address))
      .map((c) => ({
        ...c,
        currency: isDisplayCurrency(c.currency) ? c.currency : undefined,
        pic: cleanPictureCode(c.pic),
      }))
    const pic = cleanPictureCode(backup?.pic)
    const next: Profile = {
      address: wallet,
      ...(wallet !== account.address ? { signer: account.address } : {}),
      name: backup?.name ?? '',
      currency: isDisplayCurrency(backup?.currency) ? backup.currency : guessCurrency(),
      ...(pic ? { pic } : {}),
      passkey: asserted.credential,
      createdAt: Date.now(),
    }
    keepProfile(next)
    setSaved(people)
    setNotes(read<Record<string, Note>>(notesKey(wallet)) ?? {})
    setKnownShop(read<string>(shopKey(wallet)))
    setStatus('ready')
    return { named: Boolean(next.name) }
  }, [keepProfile, takeVault])

  const openWithTempo = useCallback(async () => {
    const { address, email } = await signInWithTempo(network)
    const known = read<Profile>(PROFILE)
    const same = known?.via === 'tempo' && known.address.toLowerCase() === address.toLowerCase()
    const next: Profile = {
      address,
      via: 'tempo',
      email,
      name: same ? known.name : '',
      currency: same && isDisplayCurrency(known.currency) ? known.currency : guessCurrency(),
      createdAt: same ? known.createdAt : Date.now(),
    }
    keepProfile(next)
    setSaved(read<Contact[]>(peopleKey(address)) ?? [])
    setNotes(read<Record<string, Note>>(notesKey(address)) ?? {})
    setKnownShop(null)
    setStatus('ready')
    return { named: Boolean(next.name) }
  }, [keepProfile, network])

  /**
   * The account to approve `amount` with: the open session if it covers it, else the passkey
   * again. The passkey must open this same wallet; another passkey would be another wallet.
   */
  const unlockKey = useCallback(
    async (amount: bigint): Promise<LocalAccount> => {
      if (!profile) throw new Error('Open your wallet first.')
      if (profile.via === 'tempo') throw new Error(PASSKEY_ONLY)
      const open = sessionAccount(amount)
      if (open) return open
      const asserted = await openKovaPasskey(profile.passkey).catch((error) => {
        throw new Error(passkeyProblem(error))
      })
      const { session, account } = await openSigningSession(asserted.prfOutput)
      if (account.address !== (profile.signer ?? profile.address)) {
        session.end()
        throw new Error(
          'That passkey opens a different Ren wallet. Choose the one for this wallet.',
        )
      }
      startSession(session, account)
      if (asserted.vaultSecret) {
        takeVault(asserted.vaultSecret, account)
        if (vaultDirty.current) backUp(vaultContents(profile, saved))
      }
      return account
    },
    [backUp, profile, saved, takeVault, vaultContents],
  )

  /**
   * The account that approves `amount`: the wallet's key, or once the wallet has a backup (Tempo
   * T14), the wallet as a configurable account with this key attached, rebuilt from the
   * configuration Ren read from Tempo. Ren's own messages are still signed by the key (unlockKey).
   */
  const unlock = useCallback(
    async (amount: bigint): Promise<LocalAccount> => {
      if (!profile) throw new Error('Open your wallet first.')
      const key = await unlockKey(amount)
      // Read who controls the wallet again before approving, unless it was read moments ago: a
      // recovery on another device changes it, and Tempo checks the configuration exactly.
      const fresh = Date.now() - accountReadAt.current < 30_000
      const view =
        fresh && accountRef.current?.address === profile.address
          ? accountRef.current
          : ((await refreshAccount()) ?? accountRef.current)
      if (
        view?.config &&
        !view.signers.some((s) => s.address.toLowerCase() === key.address.toLowerCase())
      )
        throw new Error(
          'This device was taken off this wallet when it was recovered with its backup.',
        )
      return approverFor(view, profile.address, [key]) ?? key
    },
    [profile, refreshAccount, unlockKey],
  )

  const privacy = usePrivate({
    zone,
    network,
    address: profile?.address ?? null,
    balance,
    unlock,
    onMoved: () => void refresh(),
  })

  const keys = useKeys({ network, address: profile?.address ?? null, unlock, unlockKey })

  /** A Tempo Account pays: within Ren's access key at once, otherwise in Tempo's window. */
  const payFromTempo = useCallback(
    async (input: { to: Address; amount: bigint; memo?: Hex; note?: string }): Promise<Moved> => {
      if (!profile) throw new Error('Open your wallet first.')
      // payWithTempo refuses, before paying, a Tempo sign-in that isn't this wallet's account.
      const { hash, ms } = await payWithTempo(network, { ...input, from: profile.address })
      return { hash, ms, explorer: `${getNetwork(network).explorerUrl}/tx/${hash}` }
    },
    [network, profile],
  )

  const addBackup = useCallback(
    async (label: string, onStep?: (step: 'passkey' | 'tempo' | 'saving') => void) => {
      if (!profile) throw new Error('Open your wallet first.')
      if (profile.signer || accountRef.current?.config)
        throw new Error('This wallet already has a backup.')
      const key = await unlockKey(0n)
      const next = await addBackupOnChain({
        network,
        wallet: profile.address,
        key,
        name: profile.name,
        label,
        ...(onStep ? { onStep } : {}),
      })
      setAccount(next)
    },
    [network, profile, unlockKey],
  )

  const findBackup = useCallback(() => findRecovery(), [])

  const recover = useCallback(
    async (
      recovery: Recovery,
      name: string,
      currency: DisplayCurrency,
      onStep?: (step: 'passkey' | 'tempo' | 'saving') => void,
    ) => {
      onStep?.('passkey')
      // This device's own Ren passkey: its key becomes the wallet's new signer.
      const made = await makeWallet(name, currency)
      try {
        onStep?.('tempo')
        const next = await recoverWith({ network, recovery, newKey: made.account.address })
        const recovered: Profile = {
          ...made.profile,
          address: recovery.account.address,
          signer: made.account.address,
        }
        onStep?.('saving')
        keepProfile(recovered)
        setAccount(next)
        if (made.vaultSecret) takeVault(made.vaultSecret, made.account)
        setSaved([])
        setNotes({})
        setStatus('ready')
        backUp(vaultContents(recovered, []))
      } catch (error) {
        // The new passkey stays, unused: nothing on Tempo changed, and this browser keeps no wallet.
        endSession()
        try {
          localStorage.removeItem(PROFILE)
        } catch {}
        throw error
      }
    },
    [backUp, keepProfile, network, takeVault, vaultContents],
  )

  const noteReaches = useCallback(
    async (address: string) => (await fetchNoteKey(getAddress(address))) !== null,
    [],
  )

  const readNotes = useCallback(async () => {
    if (!profile) throw new Error('Open your wallet first.')
    if (profile.via === 'tempo') throw new Error(PASSKEY_ONLY)
    const asserted = await openKovaPasskey(profile.passkey).catch((error) => {
      throw new Error(passkeyProblem(error))
    })
    const { session, account } = await openSigningSession(asserted.prfOutput)
    if (account.address !== profile.address) {
      session.end()
      throw new Error('That passkey opens a different Ren wallet. Choose the one for this wallet.')
    }
    startSession(session, account)
    if (!asserted.vaultSecret)
      throw new Error('This passkey can’t open private notes in this browser.')
    takeVault(asserted.vaultSecret, account)
  }, [profile, takeVault])

  const remember = useCallback(
    (hash: string, note: Note) => {
      if (!profile) return
      setNotes((current) => {
        const next = { ...current, [hash.toLowerCase()]: note }
        write(notesKey(profile.address), next)
        return next
      })
    },
    [profile],
  )

  const rememberContact = useCallback(
    (person: Contact) => {
      if (!profile) return
      setSaved((current) => {
        const rest = current.filter((c) => c.address.toLowerCase() !== person.address.toLowerCase())
        const known = current.find((c) => c.address.toLowerCase() === person.address.toLowerCase())
        const pic = person.pic ?? known?.pic
        const next = [
          {
            ...known,
            ...person,
            name: isUnnamed(person.name) && known ? known.name : person.name,
            ...(pic ? { pic } : {}),
          },
          ...rest,
        ].slice(0, 50)
        if (profile.via === 'tempo') write(peopleKey(profile.address), next)
        else backUp(vaultContents(profile, next))
        return next
      })
    },
    [backUp, profile, vaultContents],
  )

  const send = useCallback(
    async (to: Contact, amount: bigint, note?: string) => {
      if (!profile) throw new Error('Open your wallet first.')
      const text = note?.trim()
      // Sealed for them and for you; if they have no note key yet, for you alone. A note seals to
      // a Monad transfer authorization, so on Tempo it stays a plain note on this device.
      const sealable = text && !onTempo ? text : undefined
      if (profile.via === 'tempo') {
        const moved = await payFromTempo({
          to: getAddress(to.address),
          amount,
          note: text || `To ${to.name}`,
        })
        remember(moved.hash, {
          name: to.name,
          detail: text || 'Sent',
          ms: moved.ms,
          kind: 'sent',
          to: to.address,
          amount: amount.toString(),
          at: Date.now(),
          explorer: moved.explorer,
        })
        if (!isUnnamed(to.name)) rememberContact(to)
        void refresh()
        return moved
      }
      const [account, theirs] = await Promise.all([
        unlock(amount),
        sealable ? fetchNoteKey(getAddress(to.address)) : null,
      ])
      const secret = vaultSecret.current
      const sealing =
        sealable && secret
          ? { text: sealable, mine: noteKeys(secret).publicKey, theirs }
          : undefined
      const moved = await sendMoney(network, account, getAddress(to.address), amount, sealing)
      spend(amount)
      remember(moved.hash, {
        ...(sealing ? { private: sealing.theirs ? ('both' as const) : ('you' as const) } : {}),
        name: to.name,
        detail: text || 'Sent',
        ms: moved.ms,
        kind: 'sent',
        to: to.address,
        amount: amount.toString(),
        at: Date.now(),
        explorer: moved.explorer,
      })
      if (!isUnnamed(to.name)) rememberContact(to)
      void refresh()
      return moved
    },
    [network, payFromTempo, profile, refresh, remember, rememberContact, unlock],
  )

  const sendToRen = useCallback(
    async (input: { to: Address; amount: bigint; memo: Hex; name: string; detail: string }) => {
      if (!profile) throw new Error('Open your wallet first.')
      let moved: Moved
      if (profile.via === 'tempo')
        moved = await payFromTempo({
          to: input.to,
          amount: input.amount,
          memo: input.memo,
          note: input.detail,
        })
      else {
        const account = await unlock(input.amount)
        const started = performance.now()
        const { receipt } = await relayedClient(network, account).token.transferSync({
          token: getToken(network).address,
          to: input.to,
          amount: input.amount,
          memo: input.memo,
          feePayer: true,
        })
        if (receipt.status !== 'success')
          throw new Error('Tempo didn’t take it. Nothing left your wallet.')
        moved = {
          hash: receipt.transactionHash,
          ms: Math.round(performance.now() - started),
          explorer: `${getNetwork(network).explorerUrl}/tx/${receipt.transactionHash}`,
        }
      }
      spend(input.amount)
      remember(moved.hash, {
        name: input.name,
        detail: input.detail,
        ms: moved.ms,
        kind: 'sent',
        to: input.to,
        amount: input.amount.toString(),
        at: Date.now(),
        explorer: moved.explorer,
      })
      void refresh()
      return moved
    },
    [network, payFromTempo, profile, refresh, remember, unlock],
  )

  const turnIntoDollars = useCallback(
    async (swaps: SwapIn[]) => {
      if (!profile) throw new Error('Open your wallet first.')
      // Nothing leaves the wallet: its other dollars become its own, so this asks for no limit.
      const account = await unlock(0n)
      const moved = await turnIntoDollarsOnChain(network, account, swaps)
      const quoted = swaps.reduce((sum, s) => sum + s.quoted, 0n)
      remember(moved.hash, {
        name: 'Your other dollars',
        detail: `Turned into ${getToken(network).symbol}`,
        ms: moved.ms,
        kind: 'added',
        to: profile.address,
        amount: quoted.toString(),
        at: Date.now(),
        explorer: moved.explorer,
      })
      setOtherDollars((held) =>
        held.filter((h) => !swaps.some((s) => s.token === h.dollar.address)),
      )
      void refresh()
      return moved
    },
    [network, profile, refresh, remember, unlock],
  )

  const payCheckout = useCallback(
    async (charge: ChargeToPay) => {
      if (!profile) throw new Error('Open your wallet first.')
      const amount = BigInt(charge.amount_base)
      const moved =
        profile.via === 'tempo'
          ? await payFromTempo({
              to: getAddress(charge.pay_to),
              amount,
              memo: charge.memo as Hex,
              note: charge.order?.stall?.name ?? charge.merchant_name,
            })
          : await payCharge(network, await unlock(amount), charge)
      spend(amount)
      remember(moved.hash, {
        name: charge.order?.stall?.name ?? charge.merchant_name,
        detail: charge.reference ?? 'Scan to pay',
        ms: moved.ms,
        kind: 'paid',
        to: charge.pay_to,
        amount: charge.amount_base,
        at: Date.now(),
        explorer: moved.explorer,
      })
      void refresh()
      return moved
    },
    [network, payFromTempo, profile, refresh, remember, unlock],
  )

  const addTestDollars = useCallback(async () => {
    if (!profile) throw new Error('Open your wallet first.')
    const next = await fetchTestDollars(network, profile.address)
    setBalance(next)
    void refreshActivity()
    return next
  }, [network, profile, refreshActivity])

  const signMessage = useCallback(
    async (message: string) => (await unlockKey(0n)).signMessage({ message }),
    [unlockKey],
  )

  const lock = useCallback(() => endSession(), [])

  const setName = useCallback(
    (name: string) => {
      if (!profile) return
      const next = { ...profile, name: name.trim() }
      keepProfile(next)
      backUp(vaultContents(next, saved))
    },
    [backUp, keepProfile, profile, saved, vaultContents],
  )

  const setCurrency = useCallback(
    (currency: DisplayCurrency) => {
      if (!profile) return
      const next = { ...profile, currency }
      keepProfile(next)
      backUp(vaultContents(next, saved))
    },
    [backUp, keepProfile, profile, saved, vaultContents],
  )

  const setPicture = useCallback(
    (code: string | undefined) => {
      if (!profile) return
      const { pic: _old, ...rest } = profile
      const pic = cleanPictureCode(code)
      const next: Profile = pic ? { ...rest, pic } : rest
      keepProfile(next)
      backUp(vaultContents(next, saved))
    },
    [backUp, keepProfile, profile, saved, vaultContents],
  )

  const renameContact = useCallback(
    (address: string, name: string) => rememberContact({ address, name: name.trim() }),
    [rememberContact],
  )

  const signOut = useCallback(() => {
    if (profile?.via === 'tempo') void signOutOfTempo(network)
    endSession()
    if (zone && profile) void lockZone(zone, profile.address)
    vaultSecret.current = null
    try {
      localStorage.removeItem(PROFILE)
    } catch {}
    setProfile(null)
    setBalance(null)
    setTransfers([])
    setSaved([])
    setNotes({})
    setStatus('none')
  }, [network, profile, zone])

  const rememberShop = useCallback(
    (name: string) => {
      if (!profile) return
      setKnownShop(name)
      write(shopKey(profile.address), name)
    },
    [profile],
  )

  const setHideBalance = useCallback((hide: boolean) => {
    setHide(hide)
    write(HIDE, hide)
  }, [])

  // The chain says what moved; this browser and your vault say who and what for.
  const nameFor = useCallback(
    (address: string) => {
      const known = saved.find((c) => c.address.toLowerCase() === address.toLowerCase())
      return known?.name && !isUnnamed(known.name) ? known.name : null
    },
    [saved],
  )

  // Notes opened once per transfer, not on every render.
  const opened = useRef(new Map<string, string | null>())
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new key means notes that failed may open now
  useEffect(() => {
    opened.current = new Map()
  }, [noteSecret])
  const openFor = useCallback(
    (t: IndexedTransfer): string | null => {
      if (!t.note || !noteSecret) return null
      const hit = opened.current.get(t.tx_hash)
      if (hit !== undefined) return hit
      let text: string | null = null
      try {
        text = openNote(
          t.note.sealed,
          {
            from: getAddress(t.from),
            to: getAddress(t.to),
            value: BigInt(t.amount_base),
            nonce: t.note.auth_nonce,
          },
          noteSecret,
        )
      } catch {
        text = null
      }
      opened.current.set(t.tx_hash, text)
      return text
    },
    [noteSecret],
  )

  const activity = useMemo<Entry[]>(() => {
    if (!profile) return []
    const me = profile.address.toLowerCase()
    const entries: Entry[] = []
    const indexed = new Set<string>()
    const ours = getToken(network).address.toLowerCase()
    for (const t of transfers) {
      const out = t.from.toLowerCase() === me
      const incoming = t.to.toLowerCase() === me
      if (!out && !incoming) continue
      indexed.add(t.tx_hash.toLowerCase())
      // Activity is Ren's own dollar. Other dollars wait apart (other-dollars.tsx) until they're
      // turned into it, and that arrives here as one entry from Tempo's exchange.
      if (onTempo && t.token.toLowerCase() !== ours) continue
      // Dollars into or out of the private zone: Tempo shows the zone's portal, never who they were
      // for. This browser knows when it sent them to someone.
      if (isZonePortal(zone, out ? t.to : t.from)) {
        const mine = privacy.noteFor(t.tx_hash)
        const toThem = out && mine?.kind === 'sent'
        entries.push({
          id: t.id,
          kind: out ? 'sent' : 'received',
          amount: t.amount_base,
          name: toThem ? (mine.name ?? 'Someone') : 'Private balance',
          detail: toThem ? 'Sent privately' : out ? 'Moved in' : 'Moved out',
          ...(toThem ? { private: 'both' as const, address: mine.to } : { zone: true }),
          txHash: t.tx_hash,
          explorer: t.explorer_url,
          ...(mine ? { ms: mine.ms } : {}),
          at: mine?.at ?? Date.parse(t.created_at),
        })
        continue
      }
      const note = notes[t.tx_hash.toLowerCase()]
      const at = note?.at ?? Date.parse(t.created_at)
      const sealed = note ? null : openFor(t)
      const locked = !note && !!t.note && !noteSecret
      const secret: Partial<Entry> = note?.private
        ? { private: note.private }
        : sealed !== null
          ? { private: t.note?.sealed.to ? 'both' : 'you' }
          : locked
            ? { locked: true }
            : {}
      if (out) {
        const paid = t.kind === 'payment'
        entries.push({
          id: t.id,
          kind: paid ? 'paid' : 'sent',
          amount: t.amount_base,
          name: note?.name ?? t.shop?.name ?? nameFor(t.to) ?? short(t.to),
          detail:
            note?.detail ??
            sealed ??
            (locked ? 'Private note' : (t.shop?.reference ?? (paid ? 'Scan to pay' : 'Sent'))),
          ...secret,
          address: t.to,
          txHash: t.tx_hash,
          explorer: t.explorer_url,
          ...(note ? { ms: note.ms } : {}),
          at,
        })
      } else if (onTempo && t.from.toLowerCase() === STABLECOIN_DEX.toLowerCase()) {
        // Other dollars this wallet turned into Ren's: they arrive from Tempo's exchange, a transfer
        // for each dollar swapped, and one transaction reads as one entry.
        const same = entries.find((e) => e.txHash === t.tx_hash && e.address === t.from)
        if (same) {
          same.amount = (BigInt(same.amount) + BigInt(t.amount_base)).toString()
          continue
        }
        entries.push({
          id: t.id,
          kind: 'added',
          amount: t.amount_base,
          name: 'Your other dollars',
          detail: note?.detail ?? `Turned into ${getToken(network).symbol}`,
          address: t.from,
          txHash: t.tx_hash,
          explorer: t.explorer_url,
          ...(note ? { ms: note.ms } : {}),
          at,
        })
      } else {
        entries.push({
          id: t.id,
          kind: t.faucet ? 'added' : 'received',
          amount: t.amount_base,
          name: t.faucet
            ? 'Test dollars'
            : t.kind === 'refund'
              ? 'Refund'
              : (nameFor(t.from) ?? short(t.from)),
          detail:
            sealed ??
            (locked
              ? 'Private note'
              : t.faucet
                ? 'Ren test dollars'
                : t.kind === 'refund'
                  ? 'Money back'
                  : 'Arrived'),
          ...(sealed !== null ? { private: 'both' as const } : locked ? { locked: true } : {}),
          address: t.from,
          txHash: t.tx_hash,
          explorer: t.explorer_url,
          at,
        })
      }
    }
    // A payment made a moment ago shows before Ren's index catches up with it.
    for (const [hash, note] of Object.entries(notes)) {
      if (indexed.has(hash)) continue
      entries.push({
        id: `${hash}:pending`,
        kind: note.kind,
        amount: note.amount,
        name: note.name,
        detail: note.detail,
        address: note.to,
        txHash: hash,
        explorer: note.explorer,
        ms: note.ms,
        at: note.at,
        ...(note.private ? { private: note.private } : {}),
      })
    }
    // So does a move into the zone, or a private send.
    for (const n of privacy.notes) {
      if (n.kind === 'out' || indexed.has(n.hash.toLowerCase()) || Date.now() - n.at > 600_000)
        continue
      const toThem = n.kind === 'sent'
      entries.push({
        id: `${n.hash}:pending`,
        kind: 'sent',
        amount: n.amount,
        name: toThem ? (n.name ?? 'Someone') : 'Private balance',
        detail: toThem ? 'Sent privately' : 'Moved in',
        ...(toThem ? { private: 'both' as const, address: n.to } : { zone: true }),
        txHash: n.hash,
        ms: n.ms,
        at: n.at,
      })
    }
    return entries.sort((a, b) => b.at - a.at)
  }, [nameFor, network, noteSecret, notes, openFor, privacy, profile, transfers, zone])

  /** Everyone you've paid or been paid by, plus the people you've named, most recent first. */
  const contacts = useMemo<Contact[]>(() => {
    const people = new Map<string, Contact>()
    for (const entry of activity) {
      if (
        (entry.kind !== 'sent' && entry.kind !== 'received') ||
        !entry.address ||
        entry.address.toLowerCase() === ZERO
      )
        continue
      const key = entry.address.toLowerCase()
      if (!people.has(key))
        people.set(key, {
          address: getAddress(entry.address),
          name: nameFor(entry.address) ?? short(entry.address),
        })
    }
    for (const c of saved) {
      const key = c.address.toLowerCase()
      people.set(key, { ...people.get(key), ...c, address: getAddress(c.address) })
    }
    return [...people.values()]
  }, [activity, nameFor, saved])

  const value = useMemo<WalletValue>(
    () => ({
      network,
      shop,
      knownShop,
      rememberShop,
      status,
      profile,
      balance,
      balanceUnread,
      activity,
      activityLoaded,
      activityUnread,
      contacts,
      rates,
      liveRates,
      hideBalance,
      setHideBalance,
      create,
      open,
      openWithTempo,
      send,
      noteReaches,
      readNotes,
      payCheckout,
      sendToRen,
      addTestDollars,
      signMessage,
      lock,
      setName,
      setCurrency,
      setPicture,
      renameContact,
      signOut,
      refresh,
      otherDollars,
      turnIntoDollars,
      privacy,
      keys,
      account,
      refreshAccount,
      addBackup,
      findBackup,
      recover,
      deviceKey: unlockKey,
    }),
    [
      account,
      refreshAccount,
      addBackup,
      findBackup,
      recover,
      unlockKey,
      otherDollars,
      turnIntoDollars,
      privacy,
      keys,
      network,
      shop,
      knownShop,
      rememberShop,
      status,
      profile,
      balance,
      balanceUnread,
      activity,
      activityLoaded,
      activityUnread,
      contacts,
      rates,
      liveRates,
      hideBalance,
      setHideBalance,
      create,
      open,
      openWithTempo,
      send,
      noteReaches,
      readNotes,
      payCheckout,
      sendToRen,
      addTestDollars,
      signMessage,
      lock,
      setName,
      setCurrency,
      setPicture,
      renameContact,
      signOut,
      refresh,
    ],
  )

  /** The pictures people chose, by address: yours, and the ones your contacts' links carried. */
  const pictures = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of saved) if (c.pic) map.set(c.address.toLowerCase(), c.pic)
    if (profile?.pic) map.set(profile.address.toLowerCase(), profile.pic)
    return map
  }, [profile?.address, profile?.pic, saved])

  return (
    <WalletContext.Provider value={value}>
      <PicturesContext.Provider value={pictures}>{children}</PicturesContext.Provider>
    </WalletContext.Provider>
  )
}
