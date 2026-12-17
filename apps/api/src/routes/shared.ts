import { MONEY_SIGNATURE_MAX_AGE, moneyActionMessage } from '@kova/tempo'
import { Hono } from 'hono'
import { type Address, getAddress, type Hex, isAddress, isHex } from 'viem'
import { z } from 'zod'
import { KovaError } from '../errors.js'
import { clientIp, limit } from '../limits.js'
import {
  answerInvite,
  answerProposal,
  claimInvite,
  confirmShared,
  createShared,
  dropSeat,
  invitePreview,
  linksFor,
  MAX_SHARED_MEMBERS,
  proposalSent,
  propose,
  reopenSeat,
  sharedDetail,
  sharedFor,
} from '../services/shared.js'
import { walletSigner } from '../services/signers.js'
import { requireWallet } from '../services/wallet-auth.js'

/**
 * Shared wallets (services/shared.ts, Tempo T14).
 *
 *   GET  /wallets/:address/shared                              the ones it's in, and its invites
 *   POST /wallets/:address/shared                              make one (signed)
 *   POST /wallets/:address/shared/:id/join | /decline          answer an invite (signed)
 *   POST /wallets/:address/shared/:id/links                    the maker's unsent links (signed)
 *   POST /wallets/:address/shared/:id/confirm                  the maker makes it (signed)
 *   POST /wallets/:address/shared/:id/seats/:seat/reopen | /drop  a new link, or one seat fewer (signed)
 *   GET  /shared-invites/:code                                 what a link offers
 *   POST /wallets/:address/shared-invites/:code/claim          take its seat (signed)
 *   GET  /wallets/:address/shared/:account                     one, with its payments
 *   POST /wallets/:address/shared/:account/proposals           propose a payment, approved (signed)
 *   POST /wallets/:address/proposals/:id/approve | /decline    answer one (signed)
 *   POST /proposals/:id/sent                                   { tx_hash }: it went (read on Tempo)
 *
 * "Signed" is the member's key over `moneyActionMessage`, and the key that signed is the one they
 * approve with: it must speak for their wallet (services/signers.ts).
 */

function walletOf(c: { req: { param: (name: string) => string } }, name = 'address'): Address {
  const value = c.req.param(name)
  if (!isAddress(value)) throw new KovaError('invalid_request', 'That isn’t a wallet address.')
  return getAddress(value)
}

const signed = { signed_at: z.number().int(), signature: z.string().regex(/^0x[0-9a-fA-F]{130}$/) }
const hex = z.string().refine((v) => isHex(v), 'Expected hex')

async function bodyOf<T extends z.ZodTypeAny>(
  c: { req: { json: () => Promise<unknown> } },
  shape: T,
): Promise<z.infer<T>> {
  const parsed = shape.safeParse(await c.req.json().catch(() => ({})))
  if (!parsed.success)
    throw new KovaError('invalid_request', 'Invalid request body', { issues: parsed.error.issues })
  return parsed.data
}

/** The member's key that signed this action, checked fresh and as one that speaks for them. */
async function signerFor(
  wallet: Address,
  action: string,
  body: { signed_at: number; signature: string },
  detail: string,
): Promise<Address> {
  if (Math.abs(Date.now() / 1000 - body.signed_at) > MONEY_SIGNATURE_MAX_AGE)
    throw new KovaError('invalid_request', 'That was signed too long ago. Try again.')
  const signer = await walletSigner(
    wallet,
    moneyActionMessage(wallet, action, body.signed_at, detail),
    body.signature as Hex,
  )
  if (!signer) throw new KovaError('forbidden', 'Only this wallet can do that.')
  return signer
}

const createBody = z.object({
  name: z.string().min(1).max(40),
  your_name: z.string().max(40).default(''),
  threshold: z.number().int().min(1).max(MAX_SHARED_MEMBERS),
  members: z
    .array(z.object({ wallet: z.string().refine((v) => isAddress(v)), name: z.string().max(40) }))
    .max(MAX_SHARED_MEMBERS - 1),
  links: z
    .array(z.object({ name: z.string().min(1).max(40) }))
    .max(MAX_SHARED_MEMBERS - 1)
    .default([]),
  ...signed,
})
const makerBody = z.object(signed)
const answerBody = z.object({ name: z.string().max(40).optional(), ...signed })
const proposeBody = z.object({
  request: z.record(z.string(), z.unknown()),
  approval: hex,
  note: z.string().max(80).optional(),
  ...signed,
})
const approveBody = z.object({ approval: hex.optional(), ...signed })
const sentBody = z.object({
  tx_hash: z.string().refine((v) => isHex(v) && v.length === 66, 'Expected a transaction hash'),
})

export const sharedRoutes = new Hono()
  // Who shares a wallet with whom, and what they pay, is theirs: reading it takes the member's sign-in.
  .get('/wallets/:address/shared', async (c) =>
    c.json(await sharedFor(requireWallet(c, walletOf(c)))),
  )
  .post('/wallets/:address/shared', async (c) => {
    const wallet = walletOf(c)
    limit(`shared-new:${wallet.toLowerCase()}`, 10, 3_600_000, 'That’s a lot of shared wallets.')
    const b = await bodyOf(c, createBody)
    const signer = await signerFor(wallet, 'shared-create', b, b.name.trim())
    return c.json(
      await createShared(wallet, signer, {
        name: b.name,
        creatorName: b.your_name,
        threshold: b.threshold,
        members: b.members.map((m) => ({ wallet: getAddress(m.wallet), name: m.name })),
        links: b.links,
      }),
    )
  })
  .post('/wallets/:address/shared/:id/:what{links|confirm}', async (c) => {
    const wallet = walletOf(c)
    const id = c.req.param('id')
    const what = c.req.param('what') as 'links' | 'confirm'
    const b = await bodyOf(c, makerBody)
    await signerFor(wallet, `shared-${what}`, b, id)
    return c.json(what === 'links' ? await linksFor(id, wallet) : await confirmShared(id, wallet))
  })
  .post('/wallets/:address/shared/:id/seats/:seat/:what{reopen|drop}', async (c) => {
    const wallet = walletOf(c)
    const id = c.req.param('id')
    const seat = c.req.param('seat')
    const what = c.req.param('what') as 'reopen' | 'drop'
    const b = await bodyOf(c, makerBody)
    await signerFor(wallet, `shared-seat-${what}`, b, seat)
    return c.json(
      what === 'reopen' ? await reopenSeat(id, seat, wallet) : await dropSeat(id, seat, wallet),
    )
  })
  .get('/shared-invites/:code', async (c) => {
    limit(`shared-invite:${clientIp(c)}`, 120, 3_600_000, 'That’s a lot of invites. Try later.')
    return c.json(await invitePreview(c.req.param('code')))
  })
  .post('/wallets/:address/shared-invites/:code/claim', async (c) => {
    const wallet = walletOf(c)
    const code = c.req.param('code')
    limit(`shared-claim:${clientIp(c)}`, 30, 3_600_000, 'That’s a lot of invites. Try later.')
    const b = await bodyOf(c, answerBody)
    const signer = await signerFor(wallet, 'shared-claim', b, code)
    return c.json(await claimInvite(code, wallet, signer, b.name))
  })
  .post('/wallets/:address/shared/:id/:decision{join|decline}', async (c) => {
    const wallet = walletOf(c)
    const id = c.req.param('id')
    const decision = c.req.param('decision') as 'join' | 'decline'
    const b = await bodyOf(c, answerBody)
    const signer = await signerFor(wallet, `shared-${decision}`, b, id)
    return c.json(await answerInvite(id, wallet, signer, decision, b.name))
  })
  .get('/wallets/:address/shared/:account', async (c) =>
    c.json(await sharedDetail(walletOf(c, 'account'), requireWallet(c, walletOf(c)))),
  )
  .post('/wallets/:address/shared/:account/proposals', async (c) => {
    const wallet = walletOf(c)
    const account = walletOf(c, 'account')
    limit(`shared-propose:${clientIp(c)}`, 60, 3_600_000, 'That’s a lot of payments. Try later.')
    const b = await bodyOf(c, proposeBody)
    const signer = await signerFor(wallet, 'shared-propose', b, account.toLowerCase())
    return c.json(
      await propose(account, wallet, signer, {
        request: b.request,
        approval: b.approval as Hex,
        note: b.note,
      }),
    )
  })
  .post('/wallets/:address/proposals/:id/:decision{approve|decline}', async (c) => {
    const wallet = walletOf(c)
    const id = c.req.param('id')
    const decision = c.req.param('decision') as 'approve' | 'decline'
    const b = await bodyOf(c, approveBody)
    const signer = await signerFor(wallet, `shared-${decision}`, b, id)
    return c.json(
      await answerProposal(id, wallet, signer, {
        decision,
        approval: b.approval as Hex | undefined,
      }),
    )
  })
  .post('/proposals/:id/sent', async (c) => {
    const b = await bodyOf(c, sentBody)
    return c.json(await proposalSent(c.req.param('id'), b.tx_hash as Hex))
  })
