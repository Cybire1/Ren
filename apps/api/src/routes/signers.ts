import { Hono } from 'hono'
import { type Address, getAddress, type Hex, isAddress, isHex } from 'viem'
import { z } from 'zod'
import { KovaError } from '../errors.js'
import { clientIp, limit } from '../limits.js'
import {
  accountsOfSigner,
  keepPasskey,
  passkeyAddress,
  recoveryFor,
  serializeAccount,
  syncAccount,
} from '../services/signers.js'

/**
 * Wallets with more than one key (services/signers.ts, Tempo T14).
 *
 *   GET  /wallets/:address/account            single-key, or its configuration and signers
 *   POST /wallets/:address/account/passkeys   keep a backup passkey's public key, before the upgrade
 *   POST /wallets/:address/account/sync       { tx_hash }: save what that transaction made of it
 *   GET  /signers/:address/accounts           the wallets a key signs for
 *   GET  /recovery/:credentialId              the wallet a backup passkey can recover
 *
 * Nothing here needs a signature: the configuration is public on Tempo anyway (every approval
 * carries it), and Ren saves one only as read from the chain and matching the hash Tempo holds.
 */

function walletAddress(c: { req: { param: (name: string) => string } }): Address {
  const address = c.req.param('address')
  if (!isAddress(address)) throw new KovaError('invalid_request', 'That isn’t a wallet address.')
  return getAddress(address)
}

const passkeyBody = z.object({
  credential_id: z.string().min(16).max(512),
  public_key: z.string().refine((v) => isHex(v) && (v.length === 130 || v.length === 132)),
  address: z.string().refine((v) => isAddress(v)),
  label: z.string().max(40).default('Backup passkey'),
})
const syncBody = z.object({
  tx_hash: z.string().refine((v) => isHex(v) && v.length === 66, 'Expected a transaction hash'),
  labels: z.record(z.string(), z.string().max(40)).optional(),
})

export const signerRoutes = new Hono()
  .get('/wallets/:address/account', async (c) =>
    c.json(await serializeAccount(walletAddress(c)), 200, { 'cache-control': 'no-store' }),
  )
  .post('/wallets/:address/account/passkeys', async (c) => {
    const account = walletAddress(c)
    limit(`passkeys:${clientIp(c)}`, 30, 3_600_000, 'That’s a lot of passkeys. Try again later.')
    const parsed = passkeyBody.safeParse(await c.req.json().catch(() => ({})))
    if (!parsed.success)
      throw new KovaError('invalid_request', 'Expected { credential_id, public_key, address }.')
    const b = parsed.data
    if (passkeyAddress(b.public_key as Hex).toLowerCase() !== b.address.toLowerCase())
      throw new KovaError('invalid_request', 'That public key isn’t this passkey’s.')
    return c.json(
      await keepPasskey(account, {
        credentialId: b.credential_id,
        publicKey: b.public_key as Hex,
        label: b.label,
      }),
    )
  })
  .post('/wallets/:address/account/sync', async (c) => {
    const account = walletAddress(c)
    limit(`account-sync:${clientIp(c)}`, 60, 3_600_000, 'That’s a lot of changes. Try again later.')
    const parsed = syncBody.safeParse(await c.req.json().catch(() => ({})))
    if (!parsed.success) throw new KovaError('invalid_request', 'Expected { tx_hash }.')
    const labels = Object.fromEntries(
      Object.entries(parsed.data.labels ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
    )
    return c.json(await syncAccount(account, { txHash: parsed.data.tx_hash as Hex, labels }))
  })
  .get('/signers/:address/accounts', async (c) => {
    const signer = walletAddress(c)
    return c.json({ object: 'list', data: await accountsOfSigner(signer) })
  })
  .get('/recovery/:credentialId', async (c) => {
    limit(`recovery:${clientIp(c)}`, 30, 3_600_000, 'That’s a lot of tries. Try again later.')
    return c.json(await recoveryFor(c.req.param('credentialId')))
  })
