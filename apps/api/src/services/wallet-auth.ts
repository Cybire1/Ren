import { createHmac, randomBytes } from 'node:crypto'
import { walletSignInMessage } from '@kova/tempo'
import type { Context } from 'hono'
import {
  type Address,
  getAddress,
  type Hex,
  isAddress,
  isAddressEqual,
  recoverMessageAddress,
} from 'viem'
import { network } from '../chain.js'
import { KovaError } from '../errors.js'
import { claimOnce } from '../kv.js'
import { keysSubkey, sameSecret } from '../secrets.js'
import { walletSigned } from './signers.js'

/**
 * A wallet signing in to Ren's API for a while, so its owner's screens (keys, approvals,
 * allowances) can read and change what's theirs without a signature for every look.
 *
 * The wallet signs one message (walletSignInMessage) naming itself, the purpose and the time; Ren
 * answers with a token bound to that wallet and this network, good for twelve hours. There is no
 * account behind it: the token is the wallet's word, checked by its HMAC, and nothing is stored.
 * Moving money still takes the wallet's own signature on the transaction.
 *
 * The same sign-in also gives a view token: it only reads (who can spend and what each key paid),
 * for thirty days, so a phone or browser can keep it and show those without asking for Face ID
 * again. Anything that changes a key still takes the twelve-hour token.
 */

const TOKEN_TTL_MS = 12 * 60 * 60_000
const VIEW_TTL_MS = 30 * 24 * 60 * 60_000
/** A sign-in message is used at once; an older one is refused. */
const MESSAGE_MAX_AGE_MS = 5 * 60_000

/** `rw` signs a wallet in; `rv` only lets it read. The view's MAC names itself, so one is never the other. */
function mac(address: Address, expires: number, kind: 'rw' | 'rv' = 'rw'): string {
  const scope = kind === 'rv' ? 'view:' : ''
  return createHmac('sha256', keysSubkey('wallet-token'))
    .update(`${scope}${address.toLowerCase()}:${network.chainId}:${expires}`)
    .digest('base64url')
}

export async function signInWallet(input: {
  address: Address
  message: string
  signature: Hex
}): Promise<{ token: string; expiresAt: Date; view: { token: string; expiresAt: Date } }> {
  const issued = /^Issued: (.+)$/m.exec(input.message)?.[1]
  const nonce = /^Nonce: ([0-9a-f]{16,64})$/m.exec(input.message)?.[1]
  if (!issued || !nonce) throw new KovaError('invalid_request', 'That sign-in message isn’t Ren’s.')
  const expected = walletSignInMessage({
    address: getAddress(input.address),
    issuedAt: issued,
    nonce,
  })
  if (input.message !== expected)
    throw new KovaError('invalid_request', 'That sign-in message isn’t Ren’s.')
  const age = Date.now() - Date.parse(issued)
  if (!(age > -60_000 && age < MESSAGE_MAX_AGE_MS))
    throw new KovaError('invalid_request', 'That sign-in ran out. Try again.')

  if (!(await walletSigned(getAddress(input.address), input.message, input.signature)))
    throw new KovaError('forbidden', 'Only the wallet itself can sign in to its keys.')
  // One signed message signs in once, on any instance, for as long as it could be used at all.
  const now = Date.now()
  if (!(await claimOnce(`wallet-sign-in:${nonce}`, now + MESSAGE_MAX_AGE_MS * 2)))
    throw new KovaError('conflict', 'That sign-in was already used.')

  const expires = now + TOKEN_TTL_MS
  const viewExpires = now + VIEW_TTL_MS
  const address = getAddress(input.address)
  return {
    token: `rw.${address}.${expires}.${mac(address, expires)}`,
    expiresAt: new Date(expires),
    view: {
      token: `rv.${address}.${viewExpires}.${mac(address, viewExpires, 'rv')}`,
      expiresAt: new Date(viewExpires),
    },
  }
}

/**
 * The wallet a request's token signs in, which must be `address` when the route names one. A route
 * that only reads what's the wallet's own may pass `'read'`, and then a view token opens it too.
 */
export function requireWallet(
  c: Context,
  address?: string,
  access: 'write' | 'read' = 'write',
): Address {
  const header = c.req.header('authorization') ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  const [kind, wallet, expiresText, given] = token.split('.')
  const known = kind === 'rw' || (kind === 'rv' && access === 'read')
  if (!known || !wallet || !expiresText || !given || !isAddress(wallet))
    throw new KovaError('unauthorized', 'Sign in to your keys first.')
  const expires = Number(expiresText)
  if (!Number.isSafeInteger(expires) || expires < Date.now())
    throw new KovaError('unauthorized', 'Your sign-in ran out. Sign in again.')
  if (!sameSecret(given, mac(getAddress(wallet), expires, kind)))
    throw new KovaError('unauthorized', 'Sign in to your keys first.')
  if (address !== undefined && (!isAddress(address) || !isAddressEqual(wallet, address)))
    throw new KovaError('forbidden', 'That’s another wallet’s.')
  return getAddress(wallet)
}

export const newNonce = () => randomBytes(16).toString('hex')
