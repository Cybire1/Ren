import {
  approvalMessage,
  type KeyTerms,
  keyLimits,
  keyScopes,
  walletSignInMessage,
} from '@kova/tempo'
import * as SecureStore from 'expo-secure-store'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { type Address, getAddress, type Hex, type LocalAccount } from 'viem'
import { Actions } from 'viem/tempo'
import { publicClient, walletClient } from './chain-tempo'
import { apiUrl, onTempo, webUrl } from './config'
import { heldKeys, keepKey, makeKey, spendingAccount } from './held-keys'
import { UNREACHABLE } from './problem'
import { onSessionChange, sessionAccount } from './session'

/**
 * Keys (the API's services/keys.ts), for the wallet: everything that can spend its dollars short of
 * the wallet itself, the payments its agents are waiting on, and the allowances others gave it. The
 * app's twin of apps/web components/wallet/keys-state.ts.
 *
 * The wallet signs in to its keys once (a signed message, no money moves) and keeps the token in
 * memory. Putting a key on-chain, freezing it and removing it are transactions the wallet's own key
 * signs, through Ren's relay, so they cost nothing; the API only records and checks them.
 *
 * Seeing them takes no Face ID: the sign-in also gives a view token that only reads, kept in the
 * Keychain for thirty days and renewed whenever Face ID opens the wallet for anything else.
 * A phone with no view token still shows them, from Ren's public read: only what Tempo shows
 * (limits, what's left, frozen or not, what each paid), with the names this phone saw before.
 */

export type KeyKind = 'agent' | 'allowance' | 'card'
export type KeyStatus = 'pending' | 'active' | 'frozen' | 'revoked' | 'expired'

export interface KeyView {
  id: string
  kind: KeyKind
  label: string
  status: KeyStatus
  owner: Address
  key_id: Address | null
  key_type: string
  holder: Address | null
  holder_name: string | null
  token: Address
  limit: string
  period: 'day' | 'week'
  remaining: string | null
  period_ends_at: string | null
  expires_at: string
  rules: { per_payment: string; approve_above: string; payees: 'anyone' | Address[] } | null
  last_used_at: string | null
  created_at: string
}

export interface KeyPaymentView {
  id: string
  key: { id: string; label?: string; kind?: KeyKind }
  kind: 'pay' | 'mpp' | 'charge'
  to: Address
  amount: string
  origin: string | null
  url: string | null
  description: string | null
  status:
    | 'paid'
    | 'denied'
    | 'pending_approval'
    | 'approved'
    | 'declined'
    | 'failed'
    | 'expired'
    | 'paying'
  reason: string | null
  tx_hash: string | null
  created_at: string
  decided_at: string | null
}

export interface Authorization {
  key_id: Address
  key_type: 'secp256k1' | 'p256'
  token: Address
  limit_units: string
  period: number
  expiry: number
  payees: 'anyone' | Address[]
}

export interface AgentInput {
  label: string
  limit: string
  period: 'day' | 'week'
  days: number
  perPayment: string
  approveAbove: string
  payees: 'anyone' | Address[]
}

export interface AllowanceInput {
  label: string
  limit: string
  period: 'day' | 'week'
  days: number
}

export interface Keys {
  /** Only Tempo builds have keys: a Monad build's limits live in its card contract. */
  available: boolean
  /**
   * loading: reading the list (no Face ID). signed-out: it couldn't be read, so a button offers
   * Face ID. signing-in: Face ID is asking.
   */
  status: 'loading' | 'signed-out' | 'signing-in' | 'ready' | 'unavailable'
  /**
   * False while the list is the public one (this phone has no view token yet): names are the ones
   * this phone saw before, or what kind each key is, until Face ID next opens the wallet.
   */
  named: boolean
  given: KeyView[]
  received: KeyView[]
  approvals: KeyPaymentView[]
  mcpUrl: string
  signIn: () => Promise<void>
  /**
   * Signs in on its own, once per wallet: screens call it on open. After a cancelled or failed
   * try it does nothing, so Face ID never asks again by itself; the screen offers a button.
   */
  signInOnce: () => Promise<void>
  refresh: () => Promise<void>
  createAgent: (input: AgentInput) => Promise<{ key: KeyView; token: string; ms: number }>
  createAllowance: (input: AllowanceInput) => Promise<{ key: KeyView; link: string }>
  /** Links a Ren Card: its chip's key goes on-chain with a daily limit (lib/card-tempo.ts). */
  createCard: (input: {
    label: string
    keyId: Address
    limit: string
    days: number
  }) => Promise<KeyView>
  switchOn: (key: KeyView) => Promise<KeyView>
  freeze: (key: KeyView) => Promise<void>
  unfreeze: (key: KeyView) => Promise<void>
  /** Changes what the key may spend each period (dollars, as typed). */
  setLimit: (key: KeyView, limit: string) => Promise<void>
  remove: (key: KeyView) => Promise<void>
  newToken: (key: KeyView) => Promise<string>
  payments: (key: KeyView) => Promise<KeyPaymentView[]>
  answer: (payment: KeyPaymentView, decision: 'approve' | 'decline') => Promise<KeyPaymentView>
  /** This wallet's signed-in token for Ren's API (keys, cash-outs, the card), signing in if it must. */
  token: () => Promise<string>
  /** The token when the wallet is already signed in, else null: never asks for Face ID, so Home and
   * a screen's own refreshes show what's private only once the wallet signed in. */
  tokenIfOpen: () => string | null
  /** Puts a key Ren made on Tempo with its terms, signed by this wallet; Ren pays the fee. */
  authorizeOnChain: (authorization: Authorization) => Promise<Hex>
  /** Revokes a key on Tempo for good, signed by this wallet; Ren pays the fee. */
  revokeOnChain: (keyId: Address) => Promise<Hex>
  /** Accept an allowance from its link: this phone makes the key, and the giver switches it on. */
  claim: (code: string, name: string | undefined) => Promise<KeyView>
  /** Allowances given to this wallet that this phone holds the key for, as the chain sees them now. */
  held: HeldAllowance[]
  /** Pays from an allowance: the giver's dollars, signed for by this phone's key. */
  spend: (
    allowance: HeldAllowance,
    to: Address,
    amount: bigint,
    memo?: Hex,
  ) => Promise<{ hash: Hex; ms: number }>
}

/** An allowance this phone can spend: read from the chain, so it needs no sign-in to show. */
export interface HeldAllowance {
  id: string
  owner: Address
  keyId: Address
  token: Address
  limit: bigint
  period: 'day' | 'week'
  expiresAt: string
  remaining: bigint
  renewsAt: number | null
  live: boolean
}

class KeysError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

async function call<T>(
  path: string,
  init: { method?: 'GET' | 'POST'; body?: unknown; token?: string } = {},
): Promise<T> {
  const response = await fetch(`${apiUrl}/v1/${path}`, {
    method: init.method ?? 'GET',
    headers: {
      'content-type': 'application/json',
      ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  })
  const body = (await response.json().catch(() => ({}))) as { error?: { message?: string } }
  if (!response.ok) throw new KeysError(body.error?.message ?? UNREACHABLE, response.status)
  return body as T
}

interface SignedIn {
  token: string
  expires_at: string
  /** Older servers don't send one: the list then shows only while signed in. */
  view_token?: string
  view_expires_at?: string
}

/** The view token (it only reads the wallet's keys), kept in the Keychain without Face ID. */
type Pass = { token: string; expires: number }
const VIEW = 'ren.keys.view'
/** The names this phone has seen for the wallet's keys, for the public list, which has none. */
const NAMES = 'ren.keys.names'
const DAY_MS = 86_400_000

type Names = Record<string, { label: string; holder_name: string | null }>
/** What a key is called on a phone that never saw its name. */
const UNNAMED: Record<KeyKind, string> = {
  agent: 'AI agent',
  allowance: 'Family',
  card: 'Ren Card',
}
type PublicKey = Omit<KeyView, 'label'> & { label: string | null }

async function keptNames(address: Address): Promise<Names> {
  try {
    const kept = JSON.parse((await SecureStore.getItemAsync(NAMES)) ?? 'null') as {
      address: string
      names: Names
    } | null
    return kept && kept.address.toLowerCase() === address.toLowerCase() ? kept.names : {}
  } catch {
    return {}
  }
}

function keepNames(address: Address, keys: KeyView[]) {
  const names: Names = {}
  for (const key of keys) names[key.id] = { label: key.label, holder_name: key.holder_name }
  void SecureStore.setItemAsync(NAMES, JSON.stringify({ address, names })).catch(() => {})
}

const withName =
  (names: Names) =>
  (key: PublicKey): KeyView => ({
    ...key,
    label: key.label ?? names[key.id]?.label ?? UNNAMED[key.kind],
    holder_name: key.holder_name ?? names[key.id]?.holder_name ?? null,
  })

async function keptView(address: Address): Promise<Pass | null> {
  const raw = await SecureStore.getItemAsync(VIEW).catch(() => null)
  const [owner, token, expires] = raw?.split(' ') ?? []
  if (!token || owner?.toLowerCase() !== address.toLowerCase()) return null
  const pass = { token, expires: Number(expires) }
  return pass.expires > Date.now() + 60_000 ? pass : null
}

const randomHex = (bytes: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')

const daysFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString()
const units = (dollars: string) => BigInt(Math.round(Number(dollars) * 1e6))

export function useKeys({
  address,
  unlock,
  unlockKey = unlock,
}: {
  address: Address | null
  /** The wallet as it approves transactions (a configurable account once it has a backup). */
  unlock: (amount: bigint) => Promise<LocalAccount>
  /** This phone's key itself, for Ren's own messages (sign-in, approvals), checked by signer. */
  unlockKey?: (amount: bigint) => Promise<LocalAccount>
}): Keys {
  const [status, setStatus] = useState<Keys['status']>('loading')
  const [named, setNamed] = useState(false)
  /** The Keychain answered for this wallet: with no view token, the public list loads. */
  const [checked, setChecked] = useState(false)
  /** The public list is up: Face ID can ask without hiding it. */
  const shown = useRef(false)
  const current = useRef(address)
  current.current = address
  const [given, setGiven] = useState<KeyView[]>([])
  const [received, setReceived] = useState<KeyView[]>([])
  const [approvals, setApprovals] = useState<KeyPaymentView[]>([])
  const session = useRef<{ token: string; expires: number } | null>(null)
  const view = useRef<Pass | null>(null)
  const [held, setHeld] = useState<HeldAllowance[]>([])

  // The allowances this phone holds the key for, and what the chain says each can spend now.
  const readHeld = useCallback(async () => {
    if (!address) return setHeld([])
    const mine = (await heldKeys()).filter((k) => k.holder.toLowerCase() === address.toLowerCase())
    if (mine.length === 0) return setHeld([])
    const read = await Promise.all(
      mine.map(async (k): Promise<HeldAllowance> => {
        const [meta, limit] = await Promise.all([
          Actions.accessKey
            .getMetadata(publicClient as never, { account: k.owner, accessKey: k.keyId })
            .catch(() => null),
          Actions.accessKey
            .getRemainingLimit(publicClient as never, {
              account: k.owner,
              accessKey: k.keyId,
              token: k.token,
            })
            .catch(() => null),
        ])
        const live = Boolean(meta && Number(meta.expiry) > Date.now() / 1000 && !meta.isRevoked)
        return {
          id: k.id,
          owner: k.owner,
          keyId: k.keyId,
          token: k.token,
          limit: BigInt(k.limit),
          period: k.period,
          expiresAt: k.expiresAt,
          remaining: live ? (limit?.remaining ?? 0n) : 0n,
          renewsAt: limit?.periodEnd ? Number(limit.periodEnd) * 1000 : null,
          live,
        }
      }),
    )
    setHeld(read)
  }, [address])

  useEffect(() => {
    void readHeld()
    const id = setInterval(() => {
      if (AppState.currentState === 'active') void readHeld()
    }, 15_000)
    return () => clearInterval(id)
  }, [readHeld])

  const autoTried = useRef(false)
  useEffect(() => {
    autoTried.current = false
    shown.current = false
    setGiven([])
    setReceived([])
    setApprovals([])
    setNamed(false)
    setChecked(false)
    session.current = null
    view.current = null
    // Loading until the Keychain answers, so nothing asks for Face ID in the meantime.
    setStatus(address ? 'loading' : 'signed-out')
    if (!address) return
    let live = true
    // A kept view token shows who can spend straight away, with no Face ID; else the public list.
    void keptView(address).then((pass) => {
      if (!live) return
      if (pass) view.current = pass
      if (view.current || session.current) setStatus((now) => (now === 'loading' ? 'ready' : now))
      setChecked(true)
    })
    return () => {
      live = false
    }
  }, [address])

  const forgetView = useCallback(() => {
    view.current = null
    void SecureStore.deleteItemAsync(VIEW).catch(() => {})
  }, [])

  /** Signs in with `account` (no prompt of its own), keeping the view token that comes with it. */
  const signInWith = useCallback(
    async (account: LocalAccount): Promise<string> => {
      if (!address) throw new Error('Open your wallet first.')
      const message = walletSignInMessage({
        address,
        issuedAt: new Date().toISOString(),
        nonce: randomHex(16),
      })
      const signed = await call<SignedIn>(`wallets/${address}/keys/sign-in`, {
        method: 'POST',
        body: { message, signature: await account.signMessage({ message }) },
      })
      session.current = { token: signed.token, expires: Date.parse(signed.expires_at) }
      if (signed.view_token && signed.view_expires_at) {
        const pass = { token: signed.view_token, expires: Date.parse(signed.view_expires_at) }
        view.current = pass
        await SecureStore.setItemAsync(VIEW, `${address} ${pass.token} ${pass.expires}`).catch(
          () => {},
        )
      }
      setStatus('ready')
      return signed.token
    },
    [address],
  )

  const token = useCallback(async (): Promise<string> => {
    if (!address) throw new Error('Open your wallet first.')
    if (session.current && session.current.expires > Date.now() + 60_000)
      return session.current.token
    // With the list already showing, it stays up while Face ID asks.
    const showing = Boolean(view.current) || shown.current
    if (!showing) setStatus('signing-in')
    try {
      return await signInWith(await unlockKey(0n))
    } catch (error) {
      setStatus(
        error instanceof KeysError && error.status === 409
          ? 'unavailable'
          : showing
            ? 'ready'
            : 'signed-out',
      )
      throw error
    }
  }, [address, signInWith, unlockKey])

  // Whenever Face ID opens the wallet for anything (a payment, a send), sign in to the keys too,
  // with the same open session and no second prompt, so the view token stays fresh.
  const renewing = useRef(false)
  useEffect(() => {
    if (!address) return
    return onSessionChange(() => {
      const account = sessionAccount(0n)
      if (!account || renewing.current) return
      const signedIn = session.current && session.current.expires > Date.now() + 60_000
      const fresh = view.current && view.current.expires > Date.now() + 7 * DAY_MS
      if (signedIn && fresh) return
      renewing.current = true
      void signInWith(account)
        .catch(() => {})
        .finally(() => {
          renewing.current = false
        })
    })
  }, [address, signInWith])

  const tokenIfOpen = useCallback(
    (): string | null =>
      session.current && session.current.expires > Date.now() + 60_000
        ? session.current.token
        : null,
    [],
  )

  const authed = useCallback(
    async <T>(path: string, init: { method?: 'GET' | 'POST'; body?: unknown } = {}): Promise<T> => {
      try {
        return await call<T>(path, { ...init, token: await token() })
      } catch (error) {
        if (error instanceof KeysError && error.status === 401) {
          session.current = null
          return call<T>(path, { ...init, token: await token() })
        }
        throw error
      }
    },
    [token],
  )

  /** What Tempo shows about the wallet's keys, with no token at all, named from this phone. */
  const readPublic = useCallback(async () => {
    if (!address) return
    let list: { given: PublicKey[] }
    try {
      list = await call<{ given: PublicKey[] }>(`wallets/${address}/keys/public`)
    } catch (error) {
      if (error instanceof KeysError && error.status === 409) setStatus('unavailable')
      throw error
    }
    const names = await keptNames(address)
    // Another wallet opened meanwhile, or a sign-in landed: its list has the names.
    if (current.current !== address || tokenIfOpen() || view.current) return
    shown.current = true
    setGiven(list.given.map(withName(names)))
    setReceived([])
    setApprovals([])
    setNamed(false)
    setStatus((now) => (now === 'unavailable' ? now : 'ready'))
  }, [address, tokenIfOpen])

  // The list reads with the sign-in while it's open, else with the view token, else publicly:
  // never with Face ID.
  const refresh = useCallback(async () => {
    if (!address) return
    const reader = tokenIfOpen() ?? view.current?.token
    if (!reader) return readPublic()
    type List = { given: KeyView[]; received: KeyView[]; approvals: KeyPaymentView[] }
    let list: List
    try {
      list = await call<List>(`wallets/${address}/keys`, { token: reader })
    } catch (error) {
      if (error instanceof KeysError && error.status === 401) {
        if (reader === view.current?.token) forgetView()
        else session.current = null
        if (!session.current && !view.current) return readPublic()
      }
      throw error
    }
    keepNames(address, list.given)
    setGiven(list.given)
    setReceived(list.received)
    setApprovals(list.approvals)
    setNamed(true)
  }, [address, forgetView, readPublic, tokenIfOpen])

  // No view token on this phone: who can spend still shows, from the public read.
  useEffect(() => {
    if (!address || !checked || view.current || session.current) return
    readPublic().catch(() => setStatus((now) => (now === 'loading' ? 'signed-out' : now)))
  }, [address, checked, readPublic])

  // While signed in, keep the list fresh, so an agent's question shows up within seconds.
  useEffect(() => {
    if (status !== 'ready') return
    void refresh().catch(() => {})
    const id = setInterval(() => {
      if (AppState.currentState === 'active') void refresh().catch(() => {})
    }, 6000)
    return () => clearInterval(id)
  }, [refresh, status])

  const signIn = useCallback(async () => {
    await token()
    await refresh()
  }, [refresh, token])

  const signInOnce = useCallback(async () => {
    if (autoTried.current) return
    autoTried.current = true
    await signIn()
  }, [signIn])

  const authorizeOnChain = useCallback(
    async (authorization: Authorization) => {
      const account = await unlock(0n)
      const terms: KeyTerms = {
        token: authorization.token,
        limit: BigInt(authorization.limit_units),
        period: authorization.period,
        expiry: authorization.expiry,
        payees: authorization.payees,
      }
      const { receipt } = await Actions.accessKey.authorizeSync(
        walletClient(account) as never,
        {
          accessKey: { address: authorization.key_id, type: authorization.key_type },
          expiry: terms.expiry,
          limits: keyLimits(terms),
          scopes: keyScopes(terms),
          feePayer: true,
        } as never,
      )
      if (receipt.status !== 'success')
        throw new Error('Tempo didn’t take the key. Nothing changed.')
      return receipt.transactionHash as Hex
    },
    [unlock],
  )

  const revokeOnChain = useCallback(
    async (keyId: Address) => {
      const account = await unlock(0n)
      const { receipt } = await Actions.accessKey.revokeSync(
        walletClient(account) as never,
        { accessKey: keyId, feePayer: true } as never,
      )
      if (receipt.status !== 'success') throw new Error('Tempo didn’t revoke the key. Try again.')
      return receipt.transactionHash as Hex
    },
    [unlock],
  )

  const createAgent = useCallback(
    async (input: AgentInput) => {
      if (!address) throw new Error('Open your wallet first.')
      const started = Date.now()
      const made = await authed<{ key: KeyView; authorize: Authorization }>(
        `wallets/${address}/keys/agents`,
        {
          method: 'POST',
          body: {
            label: input.label,
            limit: input.limit,
            period: input.period,
            expires_at: daysFromNow(input.days),
            per_payment: input.perPayment,
            approve_above: input.approveAbove,
            payees: input.payees,
          },
        },
      )
      const txHash = await authorizeOnChain(made.authorize)
      const confirmed = await authed<{ key: KeyView; agent_token?: string }>(
        `wallets/${address}/keys/${made.key.id}/confirm`,
        {
          method: 'POST',
          body: { tx_hash: txHash },
        },
      )
      if (!confirmed.agent_token)
        throw new Error('The key is on Tempo, but Ren didn’t switch it on. Try again.')
      await refresh()
      return { key: confirmed.key, token: confirmed.agent_token, ms: Date.now() - started }
    },
    [address, authed, authorizeOnChain, refresh],
  )

  const createAllowance = useCallback(
    async (input: AllowanceInput) => {
      if (!address) throw new Error('Open your wallet first.')
      const made = await authed<{ key: KeyView; code: string }>(
        `wallets/${address}/keys/allowances`,
        {
          method: 'POST',
          body: {
            label: input.label,
            limit: input.limit,
            period: input.period,
            expires_at: daysFromNow(input.days),
          },
        },
      )
      await refresh()
      return { key: made.key, link: `${webUrl}/a/${made.code}` }
    },
    [address, authed, refresh],
  )

  const createCard = useCallback(
    async (input: { label: string; keyId: Address; limit: string; days: number }) => {
      if (!address) throw new Error('Open your wallet first.')
      const made = await authed<{ key: KeyView; authorize: Authorization }>(
        `wallets/${address}/keys/cards`,
        {
          method: 'POST',
          body: {
            label: input.label,
            key_id: input.keyId,
            limit: input.limit,
            expires_at: daysFromNow(input.days),
          },
        },
      )
      const txHash = await authorizeOnChain(made.authorize)
      const confirmed = await authed<{ key: KeyView }>(
        `wallets/${address}/keys/${made.key.id}/confirm`,
        {
          method: 'POST',
          body: { tx_hash: txHash },
        },
      )
      await refresh()
      return confirmed.key
    },
    [address, authed, authorizeOnChain, refresh],
  )

  const switchOn = useCallback(
    async (key: KeyView) => {
      if (!address) throw new Error('Open your wallet first.')
      const authorization = await authed<Authorization>(
        `wallets/${address}/keys/${key.id}/authorize`,
      )
      const txHash = await authorizeOnChain(authorization)
      const confirmed = await authed<{ key: KeyView }>(
        `wallets/${address}/keys/${key.id}/confirm`,
        {
          method: 'POST',
          body: { tx_hash: txHash },
        },
      )
      await refresh()
      return confirmed.key
    },
    [address, authed, authorizeOnChain, refresh],
  )

  /** Freezing tells Ren first (it stops at once), then sets the key's limit to zero on Tempo. */
  const freeze = useCallback(
    async (key: KeyView) => {
      if (!address || !key.key_id) return
      await authed(`wallets/${address}/keys/${key.id}/freeze`, { method: 'POST', body: {} })
      const account = await unlock(0n)
      await Actions.accessKey.updateLimitSync(
        walletClient(account) as never,
        {
          accessKey: key.key_id,
          token: key.token,
          limit: 0n,
          feePayer: true,
        } as never,
      )
      await refresh()
    },
    [address, authed, refresh, unlock],
  )

  const unfreeze = useCallback(
    async (key: KeyView) => {
      if (!address || !key.key_id) return
      const account = await unlock(0n)
      await Actions.accessKey.updateLimitSync(
        walletClient(account) as never,
        {
          accessKey: key.key_id,
          token: key.token,
          limit: units(key.limit),
          feePayer: true,
        } as never,
      )
      await authed(`wallets/${address}/keys/${key.id}/unfreeze`, { method: 'POST', body: {} })
      await refresh()
    },
    [address, authed, refresh, unlock],
  )

  /** A new limit goes on Tempo first (Face ID), then Ren records it once the chain shows it. */
  const setLimit = useCallback(
    async (key: KeyView, limit: string) => {
      if (!address || !key.key_id) return
      const account = await unlock(0n)
      await Actions.accessKey.updateLimitSync(
        walletClient(account) as never,
        {
          accessKey: key.key_id,
          token: key.token,
          limit: units(limit),
          feePayer: true,
        } as never,
      )
      await authed(`wallets/${address}/keys/${key.id}/limit`, { method: 'POST', body: { limit } })
      await refresh()
    },
    [address, authed, refresh, unlock],
  )

  const remove = useCallback(
    async (key: KeyView) => {
      if (!address) return
      await authed(`wallets/${address}/keys/${key.id}/revoke`, { method: 'POST', body: {} })
      if (key.key_id && key.status !== 'pending') {
        const account = await unlock(0n)
        const { receipt } = await Actions.accessKey.revokeSync(
          walletClient(account) as never,
          {
            accessKey: key.key_id,
            feePayer: true,
          } as never,
        )
        await authed(`wallets/${address}/keys/${key.id}/revoke`, {
          method: 'POST',
          body: { tx_hash: receipt.transactionHash },
        }).catch(() => {})
      }
      await refresh()
    },
    [address, authed, refresh, unlock],
  )

  const newToken = useCallback(
    async (key: KeyView) => {
      if (!address) throw new Error('Open your wallet first.')
      return (
        await authed<{ agent_token: string }>(`wallets/${address}/keys/${key.id}/token`, {
          method: 'POST',
          body: {},
        })
      ).agent_token
    },
    [address, authed],
  )

  // What a key paid is a read too: with a token it says what each was for; without one, the
  // public read shows the payments Tempo shows. Never Face ID.
  const payments = useCallback(
    async (key: KeyView) => {
      if (!address) return []
      const path = `wallets/${address}/keys/${key.id}/payments`
      const reader = tokenIfOpen() ?? view.current?.token
      if (!reader) return (await call<{ data: KeyPaymentView[] }>(`${path}/public`)).data
      return (await call<{ data: KeyPaymentView[] }>(path, { token: reader })).data
    },
    [address, tokenIfOpen],
  )

  const answer = useCallback(
    async (payment: KeyPaymentView, decision: 'approve' | 'decline') => {
      if (!address) throw new Error('Open your wallet first.')
      const account = await unlockKey(0n)
      const message = approvalMessage({
        address,
        paymentId: payment.id,
        decision,
        amount: payment.amount,
        to: payment.origin ?? getAddress(payment.to),
      })
      const answered = await authed<{ payment: KeyPaymentView }>(
        `wallets/${address}/approvals/${payment.id}`,
        {
          method: 'POST',
          body: { decision, signature: await account.signMessage({ message }) },
        },
      )
      await refresh()
      return answered.payment
    },
    [address, authed, refresh, unlock, unlockKey],
  )

  const claim = useCallback(
    async (code: string, name: string | undefined) => {
      if (!address) throw new Error('Open your wallet first.')
      const key = makeKey()
      const claimed = await call<{ key: KeyView }>(`allowances/${code}/claim`, {
        method: 'POST',
        token: await token(),
        body: { holder: address, holder_name: name, key_id: key.keyId, key_type: 'secp256k1' },
      })
      await keepKey(
        {
          id: claimed.key.id,
          owner: claimed.key.owner,
          holder: address,
          keyId: key.keyId,
          token: claimed.key.token,
          limit: units(claimed.key.limit).toString(),
          period: claimed.key.period,
          expiresAt: claimed.key.expires_at,
        },
        key.privateKey,
      )
      await readHeld()
      return claimed.key
    },
    [address, readHeld, token],
  )

  const spend = useCallback(
    async (allowance: HeldAllowance, to: Address, amount: bigint, memo?: Hex) => {
      const local = (await heldKeys()).find((k) => k.id === allowance.id)
      if (!local) throw new Error('This phone doesn’t hold the key for that allowance.')
      if (amount > allowance.remaining) throw new Error('That’s more than the allowance has left.')
      const started = Date.now()
      const { receipt } = await Actions.token.transferSync(
        walletClient((await spendingAccount(local)) as never) as never,
        {
          token: allowance.token,
          to,
          amount,
          ...(memo ? { memo } : {}),
          feePayer: true,
        } as never,
      )
      if (receipt.status !== 'success') throw new Error('Tempo didn’t take it. Nothing moved.')
      void readHeld()
      return { hash: receipt.transactionHash as Hex, ms: Date.now() - started }
    },
    [readHeld],
  )

  return useMemo(
    () => ({
      claim,
      held,
      spend,
      token,
      tokenIfOpen,
      available: onTempo,
      status,
      named,
      given,
      received,
      approvals,
      mcpUrl: `${apiUrl}/mcp`,
      signIn,
      signInOnce,
      refresh,
      createAgent,
      createAllowance,
      createCard,
      switchOn,
      freeze,
      unfreeze,
      setLimit,
      remove,
      newToken,
      payments,
      answer,
      authorizeOnChain,
      revokeOnChain,
    }),
    [
      answer,
      authorizeOnChain,
      revokeOnChain,
      approvals,
      claim,
      createAgent,
      createAllowance,
      createCard,
      freeze,
      given,
      held,
      newToken,
      payments,
      received,
      refresh,
      remove,
      setLimit,
      signIn,
      signInOnce,
      spend,
      status,
      named,
      switchOn,
      token,
      tokenIfOpen,
      unfreeze,
    ],
  )
}
