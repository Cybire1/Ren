'use client'

import {
  approvalMessage,
  getNetwork,
  getToken,
  type KeyTerms,
  keyLimits,
  keyScopes,
  type NetworkId,
  walletSignInMessage,
} from '@kova/tempo'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type Address, getAddress, type Hex, http, type LocalAccount } from 'viem'
import { Actions, createClient } from 'viem/tempo'
import { relayedClient } from '@/lib/wallet/chain-tempo'
import { heldKey, heldKeys, keepKey, makeKey, spendingAccount } from '@/lib/wallet/device-keys'
import { onSessionChange, sessionAccount } from '@/lib/wallet/session'

/**
 * Keys (the API's services/keys.ts), for the wallet: everything that can spend its dollars short of
 * the wallet itself, the payments its agents are waiting on, and the allowances others gave it.
 *
 * The wallet signs in to its keys once (a signed message, no money moves) and keeps the token for
 * the tab. Putting a key on-chain, freezing it and removing it are transactions the wallet's own
 * key signs, through Ren's relay, so they cost nothing; the API only records and checks them.
 *
 * Seeing them takes no passkey: the sign-in also gives a view token that only reads, kept in this
 * browser for thirty days and renewed whenever the passkey opens the wallet for anything else.
 * A browser with no view token still shows them, from Ren's public read: only what Tempo shows
 * (limits, what's left, frozen or not, what each paid), with the names this browser saw before.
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
  public_key: Hex | null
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

export interface KeysValue {
  /**
   * loading: reading the list (no passkey). signed-out: it couldn't be read, so a button offers
   * the passkey. signing-in: the passkey is asking.
   */
  status: 'loading' | 'signed-out' | 'signing-in' | 'ready' | 'unavailable'
  /**
   * False while the list is the public one (this browser has no view token yet): names are the ones
   * this browser saw before, or what kind each key is, until the passkey next opens the wallet.
   */
  named: boolean
  given: KeyView[]
  received: KeyView[]
  approvals: KeyPaymentView[]
  connect: { api_url: string; mcp_url: string } | null
  signIn: () => Promise<void>
  /**
   * Signs in on its own, once per wallet: screens call it on open. After a cancelled or failed
   * try it does nothing, so the passkey never asks again by itself; the screen offers a button.
   */
  signInOnce: () => Promise<void>
  refresh: () => Promise<void>
  /** Makes an agent's key, puts it on-chain with the passkey, and switches it on: the token is shown once. */
  createAgent: (input: AgentInput) => Promise<{ key: KeyView; token: string; ms: number }>
  createAllowance: (input: AllowanceInput) => Promise<{ key: KeyView; link: string }>
  /** The person accepted: put their key on-chain and switch the allowance on. */
  switchOn: (key: KeyView) => Promise<KeyView>
  freeze: (key: KeyView) => Promise<void>
  unfreeze: (key: KeyView) => Promise<void>
  /** Changes what the key may spend each period (dollars, as typed). */
  setLimit: (key: KeyView, limit: string) => Promise<void>
  remove: (key: KeyView) => Promise<void>
  newToken: (key: KeyView) => Promise<string>
  payments: (key: KeyView) => Promise<KeyPaymentView[]>
  answer: (payment: KeyPaymentView, decision: 'approve' | 'decline') => Promise<KeyPaymentView>
  /** This wallet's signed-in token for Ren's API (keys, the card, cash-outs, shared wallets),
   * signing in with the passkey if it must. */
  token: () => Promise<string>
  /** The token when this tab is already signed in, else null: never asks for the passkey, so a
   * screen that opens by itself (Home) can show what's private only once the wallet signed in. */
  tokenIfOpen: () => string | null
  /** Puts a key Ren made on Tempo with its terms, signed by the passkey; Ren pays the fee. */
  authorizeOnChain: (authorization: Authorization) => Promise<Hex>
  /** Revokes a key on Tempo for good, signed by the passkey; Ren pays the fee. */
  revokeOnChain: (keyId: Address) => Promise<Hex>
  /** Accept an allowance from its link: this browser makes the key, and the giver switches it on. */
  claim: (code: string, name: string | undefined) => Promise<KeyView>
  /** Allowances given to this wallet that this browser holds the key for, as the chain sees them now. */
  held: HeldAllowance[]
  /** Pays from an allowance: the giver's dollars, signed for by this browser's key. */
  spend: (
    allowance: HeldAllowance,
    to: Address,
    amount: bigint,
    memo?: Hex,
  ) => Promise<{ hash: Hex; ms: number }>
}

/** An allowance this browser can spend: read from the chain, so it needs no sign-in to show. */
export interface HeldAllowance {
  id: string
  owner: Address
  keyId: Address
  token: Address
  limit: bigint
  period: 'day' | 'week'
  expiresAt: string
  /** What it can spend now; 0 once frozen, used up for the period, ended or removed. */
  remaining: bigint
  renewsAt: number | null
  /** The giver switched it on, and hasn't removed it. */
  live: boolean
}

const STORE = (address: string) => `ren.keys.session.${address.toLowerCase()}`
/** The view token (it only reads this wallet's keys), kept across visits. */
const VIEW = (address: string) => `ren.keys.view.${address.toLowerCase()}`
/** The names this browser has seen for the wallet's keys, for the public list, which has none. */
const NAMES = (address: string) => `ren.keys.names.${address.toLowerCase()}`
const DAY_MS = 86_400_000

type Names = Record<string, { label: string; holder_name: string | null }>
/** What a key is called on a browser that never saw its name. */
const UNNAMED: Record<KeyKind, string> = {
  agent: 'AI agent',
  allowance: 'Family',
  card: 'Ren Card',
}
type PublicKey = Omit<KeyView, 'label'> & { label: string | null }

function keptNames(address: string): Names {
  try {
    return (JSON.parse(localStorage.getItem(NAMES(address)) ?? '{}') as Names | null) ?? {}
  } catch {
    return {}
  }
}

function keepNames(address: string, keys: KeyView[]) {
  const names: Names = {}
  for (const key of keys) names[key.id] = { label: key.label, holder_name: key.holder_name }
  try {
    localStorage.setItem(NAMES(address), JSON.stringify(names))
  } catch {
    // Fine: the public list then says what kind each key is.
  }
}

const withName =
  (names: Names) =>
  (key: PublicKey): KeyView => ({
    ...key,
    label: key.label ?? names[key.id]?.label ?? UNNAMED[key.kind],
    holder_name: key.holder_name ?? names[key.id]?.holder_name ?? null,
  })

interface SignedIn {
  token: string
  expires_at: string
  /** Older servers don't send one: the list then shows only while signed in. */
  view_token?: string
  view_expires_at?: string
}

function keptView(address: string): { token: string; expires: number } | null {
  try {
    const saved = JSON.parse(localStorage.getItem(VIEW(address)) ?? 'null') as {
      token: string
      expires: number
    } | null
    return saved && saved.expires > Date.now() + 60_000 ? saved : null
  } catch {
    return null
  }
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
  const response = await fetch(`/api/keys/${path}`, {
    method: init.method ?? 'GET',
    headers: {
      'content-type': 'application/json',
      ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  })
  const body = (await response.json().catch(() => ({}))) as { error?: { message?: string } }
  if (!response.ok)
    throw new KeysError(
      body.error?.message ?? `Ren is unreachable (${response.status})`,
      response.status,
    )
  return body as T
}

const randomHex = (bytes: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')

const daysFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString()

export function useKeys({
  network,
  address,
  unlock,
  unlockKey = unlock,
}: {
  network: NetworkId
  address: Address | null
  /** The wallet as it approves transactions (a configurable account once it has a backup). */
  unlock: (amount: bigint) => Promise<LocalAccount>
  /** The key itself, for Ren's own messages (sign-in, approvals), which Ren checks by signer. */
  unlockKey?: (amount: bigint) => Promise<LocalAccount>
}): KeysValue {
  const [status, setStatus] = useState<KeysValue['status']>('loading')
  const [named, setNamed] = useState(false)
  const [given, setGiven] = useState<KeyView[]>([])
  const [received, setReceived] = useState<KeyView[]>([])
  const [approvals, setApprovals] = useState<KeyPaymentView[]>([])
  const [connect, setConnect] = useState<KeysValue['connect']>(null)
  const session = useRef<{ token: string; expires: number } | null>(null)
  const view = useRef<{ token: string; expires: number } | null>(null)
  const [held, setHeld] = useState<HeldAllowance[]>([])
  const autoTried = useRef(false)
  /** The public list is up: the passkey can ask without hiding it. */
  const shown = useRef(false)
  const current = useRef(address)
  current.current = address

  // A new wallet in this tab reads its keys again: with a token this tab or browser kept, else the
  // public list. Neither asks for the passkey.
  useEffect(() => {
    autoTried.current = false
    shown.current = false
    setGiven([])
    setReceived([])
    setApprovals([])
    setNamed(false)
    session.current = null
    view.current = null
    setStatus(address ? 'loading' : 'signed-out')
    if (!address) return
    view.current = keptView(address)
    if (view.current) setStatus('ready')
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORE(address)) ?? 'null') as {
        token: string
        expires: number
      } | null
      if (saved && saved.expires > Date.now() + 60_000) {
        session.current = saved
        setStatus('ready')
      }
    } catch {
      // No storage: sign in again when needed.
    }
  }, [address])

  useEffect(() => {
    void call<{ api_url: string; mcp_url: string }>('connect')
      .then(setConnect)
      .catch(() => {})
  }, [])

  // The allowances this browser holds the key for, and what the chain says each can spend now.
  const readHeld = useCallback(async () => {
    if (!address) return setHeld([])
    const mine = (await heldKeys()).filter((k) => k.holder.toLowerCase() === address.toLowerCase())
    if (mine.length === 0) return setHeld([])
    const reader = createClient({
      testnet: network === 'testnet',
      transport: http(getNetwork(network).rpcUrl),
    })
    const read = await Promise.all(
      mine.map(async (k): Promise<HeldAllowance> => {
        const [meta, limit] = await Promise.all([
          Actions.accessKey
            .getMetadata(reader as never, { account: k.owner, accessKey: k.keyId })
            .catch(() => null),
          Actions.accessKey
            .getRemainingLimit(reader as never, {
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
  }, [address, network])

  useEffect(() => {
    void readHeld()
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void readHeld()
    }, 15_000)
    return () => clearInterval(id)
  }, [readHeld])

  const forgetView = useCallback(() => {
    if (!address) return
    view.current = null
    try {
      localStorage.removeItem(VIEW(address))
    } catch {
      // Nothing kept.
    }
  }, [address])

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
      if (signed.view_token && signed.view_expires_at)
        view.current = { token: signed.view_token, expires: Date.parse(signed.view_expires_at) }
      try {
        sessionStorage.setItem(STORE(address), JSON.stringify(session.current))
        if (view.current) localStorage.setItem(VIEW(address), JSON.stringify(view.current))
      } catch {
        // Fine: this tab just signs in again next time.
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
    // With the list already showing, it stays up while the passkey asks.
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

  // Whenever the passkey opens the wallet for anything (a payment, a send), sign in to the keys
  // too, with the same open session and no second prompt, so the view token stays fresh.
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
        // The sign-in ran out on the server's side: once more, with a fresh one.
        if (error instanceof KeysError && error.status === 401 && address) {
          session.current = null
          sessionStorage.removeItem(STORE(address))
          return call<T>(path, { ...init, token: await token() })
        }
        throw error
      }
    },
    [address, token],
  )

  /** What Tempo shows about the wallet's keys, with no token at all, named from this browser. */
  const readPublic = useCallback(async () => {
    if (!address) return
    let list: { given: PublicKey[] }
    try {
      list = await call<{ given: PublicKey[] }>(`wallets/${address}/keys/public`)
    } catch (error) {
      if (error instanceof KeysError && error.status === 409) setStatus('unavailable')
      throw error
    }
    // Another wallet opened meanwhile, or a sign-in landed: its list has the names.
    if (current.current !== address || tokenIfOpen() || view.current) return
    shown.current = true
    setGiven(list.given.map(withName(keptNames(address))))
    setReceived([])
    setApprovals([])
    setNamed(false)
    setStatus((now) => (now === 'unavailable' ? now : 'ready'))
  }, [address, tokenIfOpen])

  // The list reads with the sign-in while it's open, else with the view token, else publicly:
  // never with the passkey.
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
        else {
          session.current = null
          try {
            sessionStorage.removeItem(STORE(address))
          } catch {
            // Nothing kept.
          }
        }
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

  // No token in this browser: who can spend still shows, from the public read.
  useEffect(() => {
    if (!address || view.current || session.current) return
    readPublic().catch(() => setStatus((now) => (now === 'loading' ? 'signed-out' : now)))
  }, [address, readPublic])

  // While signed in: keep the list fresh, so an agent's question shows up within seconds.
  useEffect(() => {
    if (status !== 'ready') return
    void refresh().catch(() => {})
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh().catch(() => {})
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

  /** The wallet's own key puts a key on-chain with its terms, through Ren's relay. */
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
        relayedClient(network, account) as never,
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
    [network, unlock],
  )

  const revokeOnChain = useCallback(
    async (keyId: Address) => {
      const account = await unlock(0n)
      const { receipt } = await Actions.accessKey.revokeSync(
        relayedClient(network, account) as never,
        { accessKey: keyId, feePayer: true } as never,
      )
      if (receipt.status !== 'success') throw new Error('Tempo didn’t revoke the key. Try again.')
      return receipt.transactionHash as Hex
    },
    [network, unlock],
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
        { method: 'POST', body: { tx_hash: txHash } },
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
      return { key: made.key, link: `${window.location.origin}/a/${made.code}` }
    },
    [address, authed, refresh],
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
        relayedClient(network, account) as never,
        {
          accessKey: key.key_id,
          token: key.token,
          limit: 0n,
          feePayer: true,
        } as never,
      )
      await refresh()
    },
    [address, authed, network, refresh, unlock],
  )

  const unfreeze = useCallback(
    async (key: KeyView) => {
      if (!address || !key.key_id) return
      const account = await unlock(0n)
      const units = BigInt(Math.round(Number(key.limit) * 1e6))
      await Actions.accessKey.updateLimitSync(
        relayedClient(network, account) as never,
        {
          accessKey: key.key_id,
          token: key.token,
          limit: units,
          feePayer: true,
        } as never,
      )
      await authed(`wallets/${address}/keys/${key.id}/unfreeze`, { method: 'POST', body: {} })
      await refresh()
    },
    [address, authed, network, refresh, unlock],
  )

  /** A new limit goes on Tempo first (Face ID), then Ren records it once the chain shows it. */
  const setLimit = useCallback(
    async (key: KeyView, limit: string) => {
      if (!address || !key.key_id) return
      const account = await unlock(0n)
      await Actions.accessKey.updateLimitSync(
        relayedClient(network, account) as never,
        {
          accessKey: key.key_id,
          token: key.token,
          limit: BigInt(Math.round(Number(limit) * 1e6)),
          feePayer: true,
        } as never,
      )
      await authed(`wallets/${address}/keys/${key.id}/limit`, { method: 'POST', body: { limit } })
      await refresh()
    },
    [address, authed, network, refresh, unlock],
  )

  /** Removing is for good: Ren forgets it at once, then Tempo revokes it. */
  const remove = useCallback(
    async (key: KeyView) => {
      if (!address) return
      await authed(`wallets/${address}/keys/${key.id}/revoke`, { method: 'POST', body: {} })
      if (key.key_id && key.status !== 'pending') {
        const account = await unlock(0n)
        const { receipt } = await Actions.accessKey.revokeSync(
          relayedClient(network, account) as never,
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
    [address, authed, network, refresh, unlock],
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
  // public read shows the payments Tempo shows. Never the passkey.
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
      const key = await makeKey()
      const claimed = await call<{ key: KeyView }>(`allowances/${code}/claim`, {
        method: 'POST',
        token: await token(),
        body: {
          holder: address,
          holder_name: name,
          key_id: key.keyId,
          key_type: 'p256',
          public_key: key.publicKey,
        },
      })
      await keepKey({
        id: claimed.key.id,
        owner: claimed.key.owner,
        holder: address,
        ...key,
        token: claimed.key.token,
        limit: BigInt(Math.round(Number(claimed.key.limit) * 1e6)).toString(),
        period: claimed.key.period,
        expiresAt: claimed.key.expires_at,
      })
      await readHeld()
      return claimed.key
    },
    [address, readHeld, token],
  )

  const spend = useCallback(
    async (allowance: HeldAllowance, to: Address, amount: bigint, memo?: Hex) => {
      const local = await heldKey(allowance.id)
      if (!local) throw new Error('This browser doesn’t hold the key for that allowance.')
      if (amount > allowance.remaining) throw new Error('That’s more than the allowance has left.')
      const started = performance.now()
      const { receipt } = await relayedClient(
        network,
        spendingAccount(local) as never,
      ).token.transferSync({
        token: allowance.token,
        to,
        amount,
        ...(memo ? { memo } : {}),
        feePayer: true,
      } as never)
      if (receipt.status !== 'success') throw new Error('Tempo didn’t take it. Nothing moved.')
      void readHeld()
      return { hash: receipt.transactionHash as Hex, ms: Math.round(performance.now() - started) }
    },
    [network, readHeld],
  )

  return useMemo(
    () => ({
      claim,
      held,
      spend,
      status,
      named,
      given,
      received,
      approvals,
      connect,
      signIn,
      signInOnce,
      refresh,
      createAgent,
      createAllowance,
      switchOn,
      freeze,
      unfreeze,
      setLimit,
      remove,
      newToken,
      payments,
      answer,
      token,
      tokenIfOpen,
      authorizeOnChain,
      revokeOnChain,
    }),
    [
      authorizeOnChain,
      revokeOnChain,
      answer,
      approvals,
      claim,
      connect,
      createAgent,
      createAllowance,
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

/** The dollar a key spends, as the API names it. */
export const keysDollar = (network: NetworkId) => getToken(network).address
