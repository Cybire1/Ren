import { createPasskeyWithPrfOutput, getPasskeyPrfOutput, isMeraError } from '@category-labs/mera'
import { cleanPictureCode } from '@kova/monad'
import { STABLECOIN_DEX, type SwapIn } from '@kova/tempo'
import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { base64urlnopad } from '@scure/base'
import * as SecureStore from 'expo-secure-store'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { AppState } from 'react-native'
import {
  type Address,
  getAddress,
  type Hex,
  hexToBytes,
  isAddress,
  isAddressEqual,
  type LocalAccount,
  type TypedDataDefinition,
} from 'viem'
import { PicturesContext } from '@/ui/pictures'
import {
  approverFor,
  getWalletAccount,
  isBackupPasskey,
  type WalletAccountView,
  walletsOfKey,
} from './account'
import { type Checkout, demoSignIn } from './api'
import { fundFromFaucet, getBalance, incomingSince, payCharge, sendMoney } from './chain'
import {
  type OtherHolding,
  otherDollarBalances,
  turnIntoDollars as turnIntoDollarsOnChain,
  walletClient,
} from './chain-tempo'
import { chainKey, notesTravel, onTempo, passkeyDomain, settlementToken, zone } from './config'
import { openSigningSession } from './keys'
import { type Keys, useKeys } from './keys-state'
import { type DisplayCurrency, formatUsd } from './money'
import { ensureNoteKey, myNoteKeys, readNote, theirNoteKey } from './notes'
import { kovaWebAuthnClient, takeVaultOutput } from './passkey'
import { type Privacy, usePrivacy } from './private'
import { endSession, sessionAccount, spend, startSession } from './session'
import { load, remove, save } from './storage'
import { forgetVaultSecret, keepVaultSecret, openVault, saveVault } from './vault'

/**
 * The wallet is a passkey. Creating it takes one Face ID: the passkey, which iCloud Keychain
 * keeps and carries to your next phone, gives Kova a 32-byte secret, and the account is derived
 * from it (Mera's derivation, keys.ts), the same address on Tempo and on Monad. No seed phrase,
 * and nothing for Kova's servers to hold.
 *
 * On this phone the secret waits in the Keychain behind Face ID. Approving a payment opens a
 * short signing session (see session.ts), so a few small payments in a row need one Face ID.
 * On a new phone, the same passkey brings the same wallet back.
 */

const PRF = chainKey('prf.v1')
/** Development only: a wallet made without the passkey sheet keeps its key here, so it still signs after a reload. */
const DEV_PRF = 'kova.dev.prf'
/** The App Review demo account's secret, which stands where a passkey's PRF output would. */
const DEMO_PRF = 'kova.demo.prf.v1'
const PROFILE = 'kova.profile.v1'
// History, balance and the block cursor belong to one chain, so each chain's build keeps its own.
const ACTIVITY = chainKey('activity.v1')
const CONTACTS = 'kova.contacts.v1'
const CURSOR = chainKey('cursor.v1')
const BALANCE = chainKey('balance.v1')

/** How test dollars read in Activity and on receipts. */
export const TEST_DOLLARS_DETAIL = 'Ren test dollars'

export interface Profile {
  name: string
  address: Address
  /**
   * The key this phone's passkey derives, when it isn't the wallet's own address: a wallet
   * recovered with a backup (Tempo T14) keeps its address, and its new key signs for it.
   */
  signer?: Address
  currency: DisplayCurrency
  /** Your picture's code (@kova/monad avatar.ts): initials or an emoji. None means your Gummy. */
  pic?: string
  /** Whether the key needs biometrics to read. False only on a dev simulator without Face ID. */
  protected: boolean
  /** When the wallet was created on this phone (ms). Older wallets predate this field. */
  createdAt?: number
  /** The passkey this wallet comes from, so Kova asks for that one and no other. */
  passkey?: { credentialId: string; transports?: readonly string[] }
  /** The App Review demo account: opened with a username and password (testnet, and Ren's mainnet). */
  demo?: boolean
}

export type EntryKind = 'paid' | 'sent' | 'received' | 'added'

export interface Entry {
  id: string
  kind: EntryKind
  /** Base units, as a string for storage. */
  amount: string
  name: string
  detail: string
  address?: Address
  txHash?: string
  ms?: number
  at: number
  /** `detail` is a private note: readable by both of you, or (when they had no note key) by you alone. */
  private?: 'both' | 'you'
  /** Dollars between your balance and your private balance (a Tempo Zone), not to a person. */
  zone?: boolean
}

export interface Contact {
  address: Address
  name: string
  currency?: DisplayCurrency
  /** The picture their link carried, if they chose one. */
  pic?: string
}

/** A contact we only know by address: shown as "0x12ab…cdef" until you give them a name. */
export const isUnnamed = (name: string) => name.startsWith('0x')

export interface Arrival {
  amount: bigint
  name: string
  address: Address
  hash: string
  /** Their private note, opened on this phone. */
  note?: string
}

type Status = 'loading' | 'none' | 'ready'

interface Wallet {
  status: Status
  profile: Profile | null
  balance: bigint | null
  /** The last balance read failed: Tempo didn't answer (the balance shows what it last was, if any). */
  balanceUnread: boolean
  activity: Entry[]
  contacts: Contact[]
  arrival: Arrival | null
  clearArrival: () => void
  refresh: () => Promise<void>
  /** Makes a passkey, and the wallet with it. One Face ID. */
  create: (name: string, currency: DisplayCurrency) => Promise<void>
  /**
   * Development only: a wallet from a random secret, without the passkey sheet a simulator can't
   * be tapped through, so the dev link reaches every screen. It keeps no secret: its session is
   * all it has, and it ends with the app.
   */
  createForDev?: (name: string, currency: DisplayCurrency) => Promise<void>
  /**
   * Opens the App Review demo account (testnet): Kova checks the username and password and gives
   * back the wallet's secret, which this phone keeps instead of a passkey's.
   */
  signInDemo: (username: string, password: string) => Promise<void>
  /** Brings a wallet back from its passkey, on this phone or a new one. The name may be empty. */
  restore: () => Promise<Profile>
  setName: (name: string) => Promise<void>
  setCurrency: (currency: DisplayCurrency) => Promise<void>
  /** Your picture: a code from @kova/monad's avatar.ts, or undefined for your Gummy. */
  setPicture: (code: string | undefined) => Promise<void>
  addMoney: () => Promise<void>
  payCheckout: (checkout: Checkout) => Promise<Entry>
  send: (to: Contact, amount: bigint, note?: string) => Promise<Entry>
  /** Whether a private note to them can be read by them (they've published a note key). */
  noteReaches: (address: Address) => Promise<boolean>
  rememberContact: (contact: Contact) => Promise<void>
  /** Your own name for someone. It replaces their address everywhere, past payments included. */
  renameContact: (address: Address, name: string) => Promise<void>
  /**
   * Signs a message as this wallet (the open session, or Face ID): Kova's shop sign-in and shop
   * ownership, which the web checks the same way. It moves no money.
   */
  signMessage: (message: string) => Promise<`0x${string}`>
  /**
   * Signs EIP-712 typed data as this wallet (the open session, or Face ID): the Kova Card's link,
   * limit, freeze and unlink approvals, and the permit that lets a linked card spend. Each says
   * exactly what it allows; none moves money by itself.
   */
  signTypedData: (typedData: TypedDataDefinition) => Promise<`0x${string}`>
  signOut: () => Promise<void>
  /** Your private balance on a Tempo Zone, when this build has one (private.ts). */
  privacy: Privacy
  /**
   * Dollars to Ren itself with a Ren memo: a cash-out to a bank (app/cash-out.tsx,
   * app/cash-out-world.tsx) or a dollar-card top-up. `token` is the one the API asked for: anything
   * but Ren's dollars is refused before a signature.
   */
  sendToRen: (input: {
    token?: Address
    to: Address
    amount: bigint
    memo: Hex
    name: string
    detail: string
  }) => Promise<Entry>
  /** Everything that can spend this wallet's dollars short of the wallet itself (app/keys). */
  keys: Keys
  /** Who controls this wallet (Tempo T14): its key alone, or its signers with a backup. */
  account: WalletAccountView | null
  /** Reads who controls the wallet again, after a backup was added in the browser. */
  refreshAccount: () => Promise<unknown>
  /** Other dollars this wallet holds on Tempo, which Ren turns into its own (app/other-dollars.tsx). */
  otherDollars: OtherHolding[]
  /** Turns other dollars into Ren's in one transaction this phone signs; Ren pays the fee. */
  turnIntoDollars: (swaps: SwapIn[]) => Promise<Entry>
}

const WalletContext = createContext<Wallet | null>(null)

export function useWallet(): Wallet {
  const wallet = useContext(WalletContext)
  if (!wallet) throw new Error('useWallet must be used inside <WalletProvider>')
  return wallet
}

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

/** Keeps the passkey's secret on this phone, readable only after Face ID. */
async function keep(prf: Uint8Array) {
  await SecureStore.setItemAsync(PRF, base64urlnopad.encode(prf), {
    requireAuthentication: true,
    keychainAccessible: SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
  })
}

/** What went wrong with a passkey, in words someone can act on. */
function passkeyProblem(error: unknown): string {
  if (isMeraError(error) && error.code === 'PRF_UNAVAILABLE')
    return 'This phone’s passkeys can’t hold a wallet yet. Ren needs iOS 18 or later, with iCloud Keychain on.'
  const message = error instanceof Error ? error.message : ''
  if (/cancel/i.test(message)) return 'Cancelled. Nothing was changed.'
  return 'The passkey didn’t open. Try again.'
}

/** Opens a signing session from the passkey's secret, and checks it is this wallet's. */
async function begin(prf: Uint8Array, expected?: Address): Promise<LocalAccount> {
  const { session, account } = await openSigningSession(prf)
  prf.fill(0)
  if (expected && !isAddressEqual(account.address, expected)) {
    session.end()
    throw new Error('That passkey belongs to a different Ren wallet.')
  }
  startSession(session, account)
  // So people can send this wallet private notes. Quiet: a note key is a nicety, not a payment.
  if (notesTravel)
    void ensureNoteKey(account).catch((error) => {
      if (__DEV__)
        console.log('[notes] key not published', error instanceof Error ? error.message : error)
    })
  return account
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading')
  const [profile, setProfile] = useState<Profile | null>(null)
  const [balance, setBalance] = useState<bigint | null>(null)
  const [balanceUnread, setBalanceUnread] = useState(false)
  const [otherDollars, setOtherDollars] = useState<OtherHolding[]>([])
  const [activity, setActivity] = useState<Entry[]>([])
  const [savedContacts, setSavedContacts] = useState<Contact[]>([])
  const [arrival, setArrival] = useState<Arrival | null>(null)

  useEffect(() => {
    void (async () => {
      const [p, a, c, b] = await Promise.all([
        load<Profile | null>(PROFILE, null),
        load<Entry[]>(ACTIVITY, []),
        load<Contact[]>(CONTACTS, []),
        load<string | null>(BALANCE, null),
      ])
      // Show the last known balance at once; the chain confirms it moments later.
      if (b !== null) setBalance(BigInt(b))
      setActivity(a)
      setSavedContacts(c.filter((x) => isAddress(x.address)))
      setProfile(p)
      setStatus(p ? 'ready' : 'none')
    })()
  }, [])

  const record = useCallback(async (entry: Entry) => {
    setActivity((prev) => {
      if (entry.txHash && prev.some((e) => e.txHash === entry.txHash && e.kind === entry.kind))
        return prev
      const next = [entry, ...prev].slice(0, 200)
      void save(ACTIVITY, next)
      return next
    })
  }, [])

  const refresh = useCallback(async () => {
    if (!profile) return
    try {
      if (onTempo)
        void otherDollarBalances(profile.address)
          .then(setOtherDollars)
          .catch(() => {})
      const latest = await getBalance(profile.address)
      setBalance(latest)
      setBalanceUnread(false)
      void save(BALANCE, latest.toString())
    } catch (error) {
      // Offline: keep showing the last known balance.
      setBalanceUnread(true)
      if (__DEV__) {
        const e = error as {
          shortMessage?: string
          details?: string
          cause?: { message?: string; details?: string }
        }
        console.log(
          '[wallet] balance refresh failed',
          e.shortMessage,
          '|',
          e.details,
          '|',
          e.cause?.message,
          '|',
          e.cause?.details,
        )
      }
    }
  }, [profile])

  const contacts = useMemo(() => {
    const seen = new Map<string, Contact>()
    // Tokens are minted from the zero address (the testnet faucet): that is not a person.
    const zero = '0x0000000000000000000000000000000000000000'
    for (const e of activity) {
      if (e.address?.toLowerCase() === zero) continue
      if (
        (e.kind === 'sent' || e.kind === 'received') &&
        e.address &&
        !seen.has(e.address.toLowerCase())
      )
        seen.set(e.address.toLowerCase(), { address: e.address, name: e.name })
    }
    for (const c of savedContacts) {
      const key = c.address.toLowerCase()
      seen.set(key, { ...seen.get(key), ...c })
    }
    return [...seen.values()]
  }, [activity, savedContacts])

  // Back up the vault a moment after the owner changes their name, currency or a contact: the
  // changes that set `edited`, not the ones that come from loading or restoring.
  const edited = useRef(false)
  useEffect(() => {
    if (!edited.current || !profile?.name) return
    const timer = setTimeout(() => {
      edited.current = false
      void saveVault({
        v: 1,
        name: profile.name,
        currency: profile.currency,
        ...(profile.pic ? { pic: profile.pic } : {}),
        contacts: savedContacts,
      }).catch(() => {})
    }, 1500)
    return () => clearTimeout(timer)
  }, [profile?.name, profile?.currency, profile?.pic, savedContacts])

  // The names you gave people, applied to every payment with them, past ones included.
  const named = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of savedContacts) if (!isUnnamed(c.name)) map.set(c.address.toLowerCase(), c.name)
    return map
  }, [savedContacts])
  const shownActivity = useMemo(
    () =>
      activity.map((e) => {
        const name =
          (e.kind === 'sent' || e.kind === 'received') && e.address
            ? named.get(e.address.toLowerCase())
            : undefined
        return name && name !== e.name ? { ...e, name } : e
      }),
    [activity, named],
  )

  const nameFor = useCallback(
    (address: Address) => contacts.find((c) => isAddressEqual(c.address, address))?.name,
    [contacts],
  )

  // Watch for money arriving while the app is open. Kova's index of the chain answers; a wallet
  // with no cursor yet (new, or restored on a fresh phone) gets everything it ever received.
  useEffect(() => {
    if (!profile) return
    let stopped = false
    let busy = false
    const tick = async () => {
      if (busy || AppState.currentState !== 'active') return
      busy = true
      try {
        const saved = await load<string | null>(CURSOR, null)
        const cursor = saved && /^\d+$/.test(saved) ? BigInt(saved) : 0n
        const { transfers, head } = await incomingSince(profile.address, cursor)
        if (stopped) return
        await save(CURSOR, head.toString())
        // Other dollars turned into Ren's arrive from Tempo's exchange, a transfer for each dollar
        // swapped: one transaction is one entry, so they're added up first.
        const swapped = new Map<string, bigint>()
        for (const t of transfers)
          if (onTempo && isAddressEqual(t.from, STABLECOIN_DEX))
            swapped.set(t.hash, (swapped.get(t.hash) ?? 0n) + t.amount)
        for (const [hash, amount] of swapped)
          await record({
            id: newId(),
            kind: 'added',
            amount: amount.toString(),
            name: 'Your other dollars',
            detail: `Turned into ${settlementToken.symbol}`,
            address: STABLECOIN_DEX,
            txHash: hash as Hex,
            at: Date.now(),
          })
        for (const t of transfers) {
          if (swapped.has(t.hash)) continue
          // Dollars moved out of your private balance arrive from the zone's portal: yours already.
          if (zone && isAddressEqual(t.from, zone.portal)) {
            await record({
              id: newId(),
              kind: 'received',
              amount: t.amount.toString(),
              name: 'Private balance',
              detail: 'Moved out',
              txHash: t.hash,
              at: Date.now(),
              zone: true,
            })
            continue
          }
          const note = t.note
            ? await readNote(t.note, { from: t.from, to: profile.address, value: t.amount })
            : null
          const refund = t.kind === 'refund'
          const name = t.faucet
            ? 'Test dollars'
            : refund
              ? 'Refund'
              : (nameFor(t.from) ?? `${t.from.slice(0, 6)}…${t.from.slice(-4)}`)
          await record({
            id: newId(),
            kind: t.faucet ? 'added' : 'received',
            amount: t.amount.toString(),
            name,
            detail:
              note ??
              (t.faucet ? TEST_DOLLARS_DETAIL : refund ? 'Money back from a booking' : 'Arrived'),
            address: t.from,
            txHash: t.hash,
            at: Date.now(),
            ...(note ? { private: 'both' as const } : {}),
          })
          if (!t.faucet)
            setArrival({
              amount: t.amount,
              name,
              address: t.from,
              hash: t.hash,
              ...(note ? { note } : {}),
            })
        }
        if (transfers.length) void refresh()
      } catch (error) {
        // Try again on the next tick.
        if (__DEV__)
          console.log(
            '[wallet] incoming scan failed',
            error instanceof Error ? error.message.split('\n')[0] : error,
          )
      } finally {
        busy = false
      }
    }
    void tick()
    const id = setInterval(tick, 4000)
    return () => {
      stopped = true
      clearInterval(id)
    }
  }, [profile, nameFor, record, refresh])

  // The balance refreshes on its own clock, so a failed request (common on the first call after
  // launch) is retried in seconds rather than waiting on anything else.
  useEffect(() => {
    if (!profile) return
    void refresh()
    const id = setInterval(() => {
      if (AppState.currentState === 'active') void refresh()
    }, 6000)
    return () => clearInterval(id)
  }, [profile, refresh])

  /**
   * This phone's key for a payment of `amount`. Inside a live session it answers at once;
   * otherwise Face ID opens the Keychain, and a new session starts. Ren's own messages are signed
   * with it; payments go through `unlock`, which approves as the wallet.
   */
  const unlockKey = useCallback(
    async (amount: bigint) => {
      if (!profile) throw new Error('No wallet on this phone')
      const open = sessionAccount(amount)
      if (open) return open
      if (profile.demo) {
        // A shared test wallet: its secret came from a password, so a passkey would add nothing.
        const demo = await SecureStore.getItemAsync(DEMO_PRF).catch(() => null)
        if (!demo) throw new Error('Sign in to the demo account again.')
        return begin(base64urlnopad.decode(demo), profile.signer ?? profile.address)
      }
      if (__DEV__ && !profile.protected) {
        const dev = await SecureStore.getItemAsync(DEV_PRF).catch(() => null)
        if (dev) return begin(base64urlnopad.decode(dev), profile.signer ?? profile.address)
      }
      const stored = await SecureStore.getItemAsync(PRF, {
        requireAuthentication: true,
        authenticationPrompt: amount > 0n ? `Approve ${formatUsd(amount)}` : 'Open your wallet',
      }).catch(() => {
        throw new Error('Face ID was cancelled. Nothing was paid.')
      })
      if (stored) return begin(base64urlnopad.decode(stored), profile.signer ?? profile.address)
      // The Keychain copy is gone (a new passcode, a restored phone): ask the passkey itself.
      const asserted = await getPasskeyPrfOutput({
        rpId: passkeyDomain,
        ...(profile.passkey ? { credential: profile.passkey } : {}),
        webAuthnClient: kovaWebAuthnClient,
      }).catch((error) => {
        throw new Error(passkeyProblem(error))
      })
      const vault = takeVaultOutput()
      if (vault) await keepVaultSecret(vault)
      await keep(asserted.prfOutput)
      return begin(asserted.prfOutput, profile.signer ?? profile.address)
    },
    [profile],
  )

  // Who controls the wallet, as Ren read it from Tempo (Tempo T14): with a backup, every approval
  // has to carry the configuration, so the phone reads it before approving anything.
  const [account, setAccount] = useState<WalletAccountView | null>(null)
  const accountRef = useRef<WalletAccountView | null>(null)
  const accountReadAt = useRef(0)
  const refreshAccount = useCallback(async () => {
    if (!profile || !onTempo) return null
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
    accountRef.current = null
    setAccount(null)
    void refreshAccount()
  }, [profile?.address])

  /**
   * The account that approves a payment of `amount`: this phone's key, or once the wallet has a
   * backup (Tempo T14), the wallet as a configurable account with this phone's key attached. Every
   * payment goes through here.
   */
  const unlock = useCallback(
    async (amount: bigint): Promise<LocalAccount> => {
      if (!profile) throw new Error('No wallet on this phone')
      const key = await unlockKey(amount)
      if (!onTempo) return key
      // Read again unless just read: a recovery on another device changes it, and Tempo checks the
      // configuration exactly.
      const fresh = Date.now() - accountReadAt.current < 30_000
      const view =
        fresh && accountRef.current?.address === profile.address
          ? accountRef.current
          : ((await refreshAccount()) ?? accountRef.current)
      if (view?.config && !view.signers.some((s) => isAddressEqual(s.address, key.address)))
        throw new Error(
          'This phone was taken off this wallet when it was recovered with its backup.',
        )
      return approverFor(view, profile.address, [key]) ?? key
    },
    [profile, refreshAccount, unlockKey],
  )

  const create = useCallback(async (name: string, currency: DisplayCurrency) => {
    const clean = name.trim()
    const created = await createPasskeyWithPrfOutput({
      rp: { id: passkeyDomain, name: 'Ren' },
      user: { name: clean, displayName: clean },
      webAuthnClient: kovaWebAuthnClient,
    }).catch((error) => {
      throw new Error(passkeyProblem(error))
    })
    const vault = takeVaultOutput()
    if (vault) await keepVaultSecret(vault)
    await keep(created.prfOutput)
    const account = await begin(created.prfOutput)
    const next: Profile = {
      name: clean,
      address: account.address,
      currency,
      protected: true,
      createdAt: Date.now(),
      passkey: {
        credentialId: created.credentialId,
        ...(created.transports ? { transports: created.transports } : {}),
      },
    }
    await save(PROFILE, next)
    setProfile(next)
    setBalance(0n)
    setStatus('ready')
    void saveVault({ v: 1, name: next.name, currency: next.currency, contacts: [] }).catch(() => {})
  }, [])

  const restore = useCallback(async () => {
    const asserted = await getPasskeyPrfOutput({
      rpId: passkeyDomain,
      webAuthnClient: kovaWebAuthnClient,
    }).catch((error) => {
      throw new Error(passkeyProblem(error))
    })
    // A backup passkey is for recovering a lost phone, never for opening: it would derive an empty
    // wallet of its own.
    if (await isBackupPasskey(asserted.credentialId).catch(() => false)) {
      asserted.prfOutput.fill(0)
      throw new Error(
        'That’s your backup passkey, for when you lose your phone. Choose your Ren passkey.',
      )
    }
    const vault = takeVaultOutput()
    if (vault) await keepVaultSecret(vault)
    await keep(asserted.prfOutput)
    const account = await begin(asserted.prfOutput)
    // A recovered wallet keeps its address; this passkey's key is one of its signers now.
    const wallets = await walletsOfKey(account.address).catch(() => [])
    const wallet = wallets.find((w) => w.kind === 'personal')?.address ?? account.address
    // Who you are comes back from the vault this passkey sealed, if it sealed one.
    const backup = vault ? await openVault(vault).catch(() => null) : null
    const restoredContacts = (backup?.contacts ?? [])
      .filter((c) => isAddress(c.address))
      .map((c) => {
        const pic = cleanPictureCode(c.pic)
        return { ...c, pic } as Contact
      })
    if (restoredContacts.length) {
      setSavedContacts(restoredContacts)
      await save(CONTACTS, restoredContacts)
    }
    // A fresh history for this wallet: Kova's index of the chain brings back what arrived.
    await remove(ACTIVITY, CURSOR, BALANCE)
    const next: Profile = {
      name: backup?.name ?? '',
      address: wallet,
      ...(isAddressEqual(wallet, account.address) ? {} : { signer: account.address }),
      currency: (backup?.currency as DisplayCurrency | undefined) ?? 'USD',
      ...(cleanPictureCode(backup?.pic) ? { pic: cleanPictureCode(backup?.pic) } : {}),
      protected: true,
      createdAt: Date.now(),
      passkey: { credentialId: asserted.credentialId },
    }
    await save(PROFILE, next)
    setActivity([])
    setProfile(next)
    setBalance(null)
    setBalanceUnread(false)
    setStatus('ready')
    return next
  }, [])

  const setName = useCallback(
    async (name: string) => {
      if (!profile || name.trim().length < 2) return
      const next = { ...profile, name: name.trim() }
      await save(PROFILE, next)
      edited.current = true
      setProfile(next)
    },
    [profile],
  )

  const setCurrency = useCallback(
    async (currency: DisplayCurrency) => {
      if (!profile) return
      const next = { ...profile, currency }
      await save(PROFILE, next)
      edited.current = true
      setProfile(next)
    },
    [profile],
  )

  const setPicture = useCallback(
    async (code: string | undefined) => {
      if (!profile) return
      const { pic: _old, ...rest } = profile
      const pic = cleanPictureCode(code)
      const next: Profile = pic ? { ...rest, pic } : rest
      await save(PROFILE, next)
      edited.current = true
      setProfile(next)
    },
    [profile],
  )

  const addMoney = useCallback(async () => {
    if (!profile) return
    await fundFromFaucet(profile.address)
    await refresh()
  }, [profile, refresh])

  const payCheckout = useCallback(
    async (checkout: Checkout) => {
      const amount = BigInt(checkout.amount_base)
      const account = await unlock(amount)
      // Kova submits the signed payment and settles it before answering, so paid means paid.
      const { hash, ms } = await payCharge(account, checkout)
      spend(amount)
      const entry: Entry = {
        id: newId(),
        kind: 'paid',
        amount: checkout.amount_base,
        name: checkout.order?.stall?.name ?? checkout.merchant_name,
        detail: checkout.reference ?? 'Scan to pay',
        address: getAddress(checkout.pay_to),
        txHash: hash,
        ms,
        at: Date.now(),
      }
      await record(entry)
      void refresh()
      return entry
    },
    [unlock, record, refresh],
  )

  const rememberContact = useCallback(async (contact: Contact) => {
    setSavedContacts((prev) => {
      const before = prev.find((c) => isAddressEqual(c.address, contact.address))
      // Paying someone by address must not wipe the name you gave them.
      const name =
        isUnnamed(contact.name) && before && !isUnnamed(before.name) ? before.name : contact.name
      const pic = contact.pic ?? before?.pic
      const merged = {
        ...before,
        ...contact,
        name,
        currency: contact.currency ?? before?.currency,
        ...(pic ? { pic } : {}),
      }
      const next = [
        merged,
        ...prev.filter((c) => !isAddressEqual(c.address, contact.address)),
      ].slice(0, 50)
      void save(CONTACTS, next)
      edited.current = true
      return next
    })
  }, [])

  const renameContact = useCallback(async (address: Address, name: string) => {
    const clean = name.trim()
    if (!clean || !isAddress(address)) return
    setSavedContacts((prev) => {
      const before = prev.find((c) => isAddressEqual(c.address, address))
      const next = before
        ? prev.map((c) => (c === before ? { ...c, name: clean } : c))
        : [{ address, name: clean }, ...prev].slice(0, 50)
      void save(CONTACTS, next)
      edited.current = true
      return next
    })
  }, [])

  const send = useCallback(
    async (to: Contact, amount: bigint, note?: string) => {
      const text = note?.trim()
      // Sealed for them and for you; if they have no note key yet, for you alone. Notes travel with
      // a Monad send, sealed against its authorization; on Tempo a note stays on this phone.
      const sealable = Boolean(text) && notesTravel
      const [account, mine, theirs] = await Promise.all([
        unlock(amount),
        sealable ? myNoteKeys() : null,
        sealable ? theirNoteKey(to.address) : null,
      ])
      const sealing = sealable && text && mine ? { text, mine: mine.publicKey, theirs } : undefined
      const { hash, ms } = await sendMoney(account, to.address, amount, sealing)
      spend(amount)
      const entry: Entry = {
        id: newId(),
        kind: 'sent',
        amount: amount.toString(),
        name: to.name,
        detail: text || 'Sent',
        address: to.address,
        txHash: hash,
        ms,
        at: Date.now(),
        ...(sealing ? { private: sealing.theirs ? ('both' as const) : ('you' as const) } : {}),
      }
      await record(entry)
      await rememberContact(to)
      void refresh()
      return entry
    },
    [unlock, record, rememberContact, refresh],
  )

  const sendToRen = useCallback(
    async (input: {
      token?: Address
      to: Address
      amount: bigint
      memo: Hex
      name: string
      detail: string
    }) => {
      if (input.token && !isAddressEqual(input.token, settlementToken.address))
        throw new Error('This asks for a token Ren doesn’t use. Nothing moved.')
      const account = await unlock(input.amount)
      const started = Date.now()
      const { receipt } = await walletClient(account).token.transferSync({
        token: settlementToken.address,
        to: input.to,
        amount: input.amount,
        memo: input.memo,
        feePayer: true,
      } as never)
      if (receipt.status !== 'success')
        throw new Error('Tempo didn’t take it. Nothing left your wallet.')
      spend(input.amount)
      const entry: Entry = {
        id: newId(),
        kind: 'sent',
        amount: input.amount.toString(),
        name: input.name,
        detail: input.detail,
        address: input.to,
        txHash: receipt.transactionHash,
        ms: Date.now() - started,
        at: Date.now(),
      }
      await record(entry)
      void refresh()
      return entry
    },
    [unlock, record, refresh],
  )

  const signOut = useCallback(async () => {
    // The passkey itself stays in iCloud Keychain: it can bring this wallet back at any time.
    endSession()
    await SecureStore.deleteItemAsync(PRF)
    await SecureStore.deleteItemAsync(DEV_PRF).catch(() => {})
    await SecureStore.deleteItemAsync(DEMO_PRF).catch(() => {})
    await forgetVaultSecret()
    await remove(PROFILE, ACTIVITY, CONTACTS, CURSOR, BALANCE)
    setProfile(null)
    setBalance(null)
    setBalanceUnread(false)
    setActivity([])
    setSavedContacts([])
    setStatus('none')
  }, [])

  // Ren's own messages are signed with this phone's key; Ren checks it's one of the wallet's signers.
  const signMessage = useCallback(
    async (message: string) => (await unlockKey(0n)).signMessage({ message }),
    [unlockKey],
  )
  const signTypedData = useCallback(
    async (typedData: TypedDataDefinition) => (await unlockKey(0n)).signTypedData(typedData),
    [unlockKey],
  )

  const createForDev = useCallback(async (name: string, currency: DisplayCurrency) => {
    if (!__DEV__) throw new Error('Development only')
    const entropy = crypto.getRandomValues(new Uint8Array(32))
    await SecureStore.setItemAsync(DEV_PRF, base64urlnopad.encode(entropy))
    // A stand-in for the passkey's second secret, so private notes work on a simulator too.
    await keepVaultSecret(crypto.getRandomValues(new Uint8Array(32)))
    const account = await begin(entropy)
    const next: Profile = {
      name: name.trim(),
      address: account.address,
      currency,
      protected: false,
      createdAt: Date.now(),
    }
    await save(PROFILE, next)
    setProfile(next)
    setBalance(0n)
    setStatus('ready')
  }, [])

  const signInDemo = useCallback(async (username: string, password: string) => {
    const account = await demoSignIn(username, password)
    const entropy = hexToBytes(account.secret)
    await SecureStore.setItemAsync(DEMO_PRF, base64urlnopad.encode(entropy), {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    })
    // The vault and note keys come from the secret too, so every phone signed in sees the same ones.
    await keepVaultSecret(hkdf(sha256, entropy, undefined, 'kova.demo.vault.v1', 32))
    const opened = await begin(entropy, undefined)
    const contacts = account.contacts.filter((c) => isAddress(c.address)) as Contact[]
    setSavedContacts(contacts)
    await save(CONTACTS, contacts)
    await remove(ACTIVITY, CURSOR, BALANCE)
    setActivity([])
    const next: Profile = {
      name: account.name,
      address: opened.address,
      currency: (account.currency as DisplayCurrency) || 'USD',
      protected: false,
      demo: true,
      createdAt: Date.now(),
    }
    await save(PROFILE, next)
    setProfile(next)
    setBalance(null)
    setBalanceUnread(false)
    setStatus('ready')
  }, [])

  const base = usePrivacy({
    zone,
    address: profile?.address ?? null,
    unlock,
    onMoved: () => void refresh(),
  })
  // Private moves show in the wallet's own history too: what Tempo saw, named for what it was.
  const privacy = useMemo<Privacy>(
    () => ({
      ...base,
      moveIn: async (amount) => {
        const done = await base.moveIn(amount)
        await record({
          id: newId(),
          kind: 'sent',
          amount: amount.toString(),
          name: 'Private balance',
          detail: 'Moved in',
          txHash: done.hash,
          ms: done.ms,
          at: Date.now(),
          zone: true,
        })
        return done
      },
      sendPrivately: async (to, amount) => {
        const done = await base.sendPrivately(to, amount)
        await record({
          id: newId(),
          kind: 'sent',
          amount: amount.toString(),
          name: to.name,
          detail: 'Sent privately',
          address: to.address,
          txHash: done.hash,
          ms: done.ms,
          at: Date.now(),
          private: 'both',
        })
        await rememberContact({ address: to.address, name: to.name })
        return done
      },
    }),
    [base, record, rememberContact],
  )

  const keys = useKeys({ address: profile?.address ?? null, unlock, unlockKey })

  const turnIntoDollars = useCallback(
    async (swaps: SwapIn[]) => {
      // Nothing leaves the wallet: its other dollars become its own, so this asks for no limit.
      const account = await unlock(0n)
      const { hash, ms } = await turnIntoDollarsOnChain(account, swaps)
      const entry: Entry = {
        id: newId(),
        kind: 'added',
        amount: swaps.reduce((sum, s) => sum + s.quoted, 0n).toString(),
        name: 'Your other dollars',
        detail: `Turned into ${settlementToken.symbol}`,
        address: STABLECOIN_DEX,
        txHash: hash,
        ms,
        at: Date.now(),
      }
      await record(entry)
      setOtherDollars((held) =>
        held.filter((h) => !swaps.some((s) => s.token === h.dollar.address)),
      )
      void refresh()
      return entry
    },
    [unlock, record, refresh],
  )

  const value: Wallet = {
    status,
    profile,
    balance,
    balanceUnread,
    activity: shownActivity,
    contacts,
    arrival,
    clearArrival: () => setArrival(null),
    refresh,
    create,
    ...(__DEV__ ? { createForDev } : {}),
    signInDemo,
    restore,
    setName,
    setCurrency,
    setPicture,
    addMoney,
    payCheckout,
    send,
    noteReaches: async (address: Address) => notesTravel && (await theirNoteKey(address)) !== null,
    rememberContact,
    renameContact,
    signMessage,
    signTypedData,
    signOut,
    privacy,
    sendToRen,
    keys,
    account,
    refreshAccount,
    otherDollars,
    turnIntoDollars,
  }
  /** The pictures people chose, by address: yours, and the ones your contacts' links carried. */
  const pictures = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of savedContacts) if (c.pic) map.set(c.address.toLowerCase(), c.pic)
    if (profile?.pic) map.set(profile.address.toLowerCase(), profile.pic)
    return map
  }, [profile?.address, profile?.pic, savedContacts])

  return (
    <WalletContext.Provider value={value}>
      <PicturesContext.Provider value={pictures}>{children}</PicturesContext.Provider>
    </WalletContext.Provider>
  )
}
