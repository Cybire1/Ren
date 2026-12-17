import { getNetwork, getToken, type NetworkId } from '@kova/tempo'
import { type Address, formatUnits, type Hex } from 'viem'

/**
 * Sign in with Tempo: Tempo's own accounts (Tempo ID, the Accounts SDK). Someone with a Tempo
 * Account, opened with their email and a code or a passkey, uses it with Ren:
 *
 * - On a pay page, they pay a Ren shop from it in Tempo's window (components/wallet-pay.tsx).
 * - In the Ren wallet, they add money to their Ren wallet from it (components/wallet/add.tsx).
 * - Or their Tempo Account is their Ren wallet (components/wallet/welcome.tsx): Tempo holds its
 *   keys, and Ren holds only an access key that Tempo limits to $50 a day of Ren's dollar. Within
 *   it, Ren sends without a window, through Ren's relay, so Ren pays the fee; above it, Tempo's
 *   window asks the owner.
 *
 * The SDK loads only when someone chooses Tempo. In a browser, the page's origin is Ren's client
 * ID, so nothing is registered with Tempo. A test build (NEXT_PUBLIC_TEMPO_ID_TEST=1) signs in with
 * the SDK's stand-in, a local Tempo Account, so the flows run end to end without Tempo ID.
 */

/** What Ren's access key may spend from a Tempo Account each day, in base units ($50). */
export const TEMPO_DAILY_LIMIT = 50_000_000n

const testBuild = process.env.NEXT_PUBLIC_TEMPO_ID_TEST === '1'

type Instance = Awaited<ReturnType<typeof make>>
const instances = new Map<string, Promise<Instance>>()

/**
 * `wallet`: the Tempo Account is this Ren wallet, so a sign-in grants Ren's access key (its daily
 * limit) and is kept. Otherwise a Ren wallet is only paid from it once: no access key, and the
 * sign-in lives in the page's memory, so nothing on the Tempo Account outlasts the payment.
 */
async function make(network: NetworkId, wallet: boolean) {
  const [{ Accounts, Store }, plugins, test] = await Promise.all([
    import('accounts'),
    import('accounts/plugins'),
    testBuild ? import('accounts/test') : null,
  ])
  const token = getToken(network).address
  return Accounts.create({
    chain: getNetwork(network).chainId,
    ...(wallet
      ? {
          accessKey: {
            expiry: '30d',
            limits: [{ limit: TEMPO_DAILY_LIMIT, period: '1d', token }],
          },
        }
      : { accessKey: false as const, store: Store.memory() }),
    plugins: [
      // Transactions go through Ren's relay: Ren pays the fee.
      plugins.viem({ relay: '/api/relay', ...(test ? { retry: false } : {}) }),
      ...(test ? [test.dialog()] : []),
    ],
  })
}

/** The Accounts SDK for this network, made once per page: as the wallet, or to pay once. */
export function tempoId(network: NetworkId, wallet = true): Promise<Instance> {
  const key = `${network}:${wallet ? 'wallet' : 'once'}`
  let made = instances.get(key)
  if (!made) {
    made = make(network, wallet)
    made.catch(() => instances.delete(key))
    instances.set(key, made)
  }
  return made
}

export interface TempoSignIn {
  address: Address
  email: string
}

/** The Tempo Account of a session: its access key's account, else the one Tempo ID read. */
function accountOf(session: {
  accessKey?: { account?: string } | undefined
  account?: { address?: string } | undefined
  address?: string | undefined
}): Address | null {
  const address = session.accessKey?.account ?? session.account?.address ?? session.address
  return address ? (address as Address) : null
}

/** Opens Tempo's sign-in window (email and a code, or a passkey). Call it from a tap. */
export async function signInWithTempo(network: NetworkId): Promise<TempoSignIn> {
  const accounts = await tempoId(network)
  const session = await accounts.dialog.signIn()
  const address = accountOf(session)
  if (!address) throw new Error('Tempo didn’t share an account. Nothing changed.')
  return { address, email: session.user?.email ?? '' }
}

/** The Tempo Account this browser is signed in with, if any, without a window. */
export async function tempoSession(network: NetworkId): Promise<TempoSignIn | null> {
  const accounts = await tempoId(network)
  const session = await accounts.session.get().catch(() => undefined)
  const address = session ? accountOf(session) : null
  return session && address ? { address, email: session.user?.email ?? '' } : null
}

export interface TempoPayment {
  to: Address
  amount: bigint
  /** Ren's memo: a charge's, or a cash-out's. */
  memo?: Hex
  /** What it's for, shown in Tempo's window when it opens. */
  note?: string
  /** Pay from this account, when the payer is signed in to Ren with it. */
  from?: Address
}

/**
 * Pays from a Tempo Account. Within Ren's access key it sends at once; otherwise Tempo's window
 * opens, signs in if needed, and the owner approves. Resolves with the transaction's hash.
 */
export async function payWithTempo(
  network: NetworkId,
  payment: TempoPayment,
): Promise<{ hash: Hex; from: Address; ms: number }> {
  // Paying as the wallet uses its kept sign-in and Ren's access key; paying a Ren wallet once
  // grants nothing that lasts.
  const accounts = await tempoId(network, Boolean(payment.from))
  if (payment.from) {
    // The sign-in must be this wallet's own account. Naming the account to the SDK would skip
    // loading the saved sign-in, and with it Ren's access key, so it's checked here instead. With
    // no sign-in saved, Tempo's window signs in first, so another account is refused before
    // anything is paid rather than after.
    const current = (await tempoSession(network)) ?? (await signInWithTempo(network))
    if (current.address.toLowerCase() !== payment.from.toLowerCase())
      throw new Error('You’re signed in to Tempo with another account. Sign in again under You.')
  }
  const started = performance.now()
  const { transaction, address } = await accounts.pay({
    amount: formatUnits(payment.amount, getToken(network).decimals),
    to: payment.to,
    token: getToken(network).address,
    ...(payment.memo ? { memo: payment.memo } : {}),
    ...(payment.note ? { note: payment.note.slice(0, 140) } : {}),
  })
  // The SDK pays from its signed-in account; were that ever another one, say so rather than
  // let Ren show the payment as this wallet's.
  if (payment.from && address.toLowerCase() !== payment.from.toLowerCase())
    throw new Error(
      `Tempo paid from another account (${address.slice(0, 6)}…${address.slice(-4)}), not this wallet.`,
    )
  return { hash: transaction, from: address, ms: Math.round(performance.now() - started) }
}

/** Signs this browser out of Tempo for Ren. Tempo's own sign-in stays. */
export async function signOutOfTempo(network: NetworkId) {
  const accounts = await tempoId(network)
  await accounts.signOut().catch(() => {})
}

/** A refusal or a closed window, in words. */
export function tempoProblem(error: unknown): string {
  const e = error as { name?: string; message?: string; code?: unknown; reason?: unknown }
  const text = `${e.name ?? ''} ${e.message ?? ''} ${String(e.reason ?? '')}`
  if (/closed|cancel|reject|denied|abort|user_rejected/i.test(text))
    return 'You closed Tempo’s window. Nothing changed.'
  if (/insufficient|balance/i.test(text)) return 'Your Tempo Account doesn’t have enough for this.'
  return e.message && e.message.length < 160 ? e.message : 'Tempo didn’t take it. Nothing was paid.'
}
