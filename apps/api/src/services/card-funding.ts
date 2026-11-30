import { schema, uuidv7 } from '@kova/db'
import { DAY, formatAmount, keyTermsProblem } from '@kova/tempo'
import { and, desc, eq, inArray } from 'drizzle-orm'
import { P256 as OxP256, PublicKey } from 'ox'
import { type Address, getAddress, type Hex } from 'viem'
import { Account, Actions, createClient, http, P256 } from 'viem/tempo'
import { feePayerAccount, network, rpcUrl, settlementToken } from '../chain.js'
import { config } from '../config.js'
import { db } from '../db.js'
import { KovaError } from '../errors.js'
import { openAgentKey, sealAgentKey } from '../secrets.js'
import { type KeyRow, keysReady, onChainKey, revokeKey } from './keys.js'

/**
 * The dollar card's funding key: Tempo's pattern for a card program, as Tempo's own guide lays it
 * out ("Pay From a User's Embedded Wallet").
 *
 * Ren's card backend makes its own P-256 key and keeps it sealed; only the key's address leaves
 * it. The holder's passkey authorizes that key on their Tempo account once, with three bounds Tempo
 * itself enforces on every payment the key signs:
 *
 *   - a **daily limit** (the card's day of top-ups plus Ren's fee on them), renewing each day;
 *   - a **call scope**: `transfer` and `transferWithMemo` on Ren's dollar, to **one recipient**,
 *     the card's funding address (Ren's treasury, which moves each top-up onto the card);
 *   - an **expiry**, 30 days on.
 *
 * After that, a top-up is Ren pulling from the wallet with this key: no transaction from the
 * wallet, no passkey, and a top-up can happen on its own when the card runs low. A breach of Ren
 * can't pay anyone else or take more than the day's limit, and the holder can revoke the key on
 * Tempo at any time, without Ren.
 */

const net = config.KOVA_NETWORK
const lower = (address: string) => address.toLowerCase()

/** How long a funding key lasts before the holder approves a new one. */
export const FUNDING_DAYS = 30

const LIVE = ['pending', 'active', 'frozen']

/** The wallet's current funding key, if any: waiting to go on-chain, on, or frozen. */
export async function fundingKeyOf(owner: Address): Promise<KeyRow | undefined> {
  return db.query.walletKeys.findFirst({
    where: and(
      eq(schema.walletKeys.ownerAddress, lower(owner)),
      eq(schema.walletKeys.network, net),
      eq(schema.walletKeys.kind, 'card_funding'),
      inArray(schema.walletKeys.status, LIVE),
    ),
    orderBy: desc(schema.walletKeys.createdAt),
  })
}

/**
 * A new funding key for `owner`'s card, for the owner's device to put on-chain (authorizationFor in
 * keys.ts gives the terms it signs). `limit` is the most it may send a day, `to` the card's funding
 * address. A key that never reached the chain is replaced; a working one has to be removed first.
 */
export async function createFundingKey(
  owner: Address,
  input: { limit: bigint; to: Address },
): Promise<KeyRow> {
  if (!keysReady()) throw new KovaError('conflict', 'Keys aren’t switched on for this server yet.')
  const existing = await fundingKeyOf(owner)
  if (existing?.status === 'pending')
    await db.delete(schema.walletKeys).where(eq(schema.walletKeys.id, existing.id))
  else if (existing?.keyId) {
    // A link that ended on Tempo (revoked there, or past its expiry) makes way for a new one.
    const chain = await onChainKey(owner, getAddress(existing.keyId), getAddress(existing.token))
    if (chain.live && existing.expiresAt.getTime() > Date.now())
      throw new KovaError('conflict', 'Your card is already linked to your wallet.')
    await revokeKey(existing, undefined)
  }

  const expiresAt = new Date(Date.now() + FUNDING_DAYS * DAY * 1000)
  const problem = keyTermsProblem({
    token: settlementToken.address,
    limit: input.limit,
    period: DAY,
    expiry: Math.floor(expiresAt.getTime() / 1000),
    payees: [input.to],
  })
  if (problem) throw new KovaError('invalid_request', problem)

  // The key is born here and only its address and public key leave: Tempo's guide, step one.
  const privateKey = P256.randomPrivateKey()
  const key = Account.fromP256(privateKey, { access: owner })
  const id = uuidv7()
  const [row] = await db
    .insert(schema.walletKeys)
    .values({
      id,
      network: net,
      ownerAddress: lower(owner),
      kind: 'card_funding',
      label: 'Dollar card',
      keyId: lower(key.accessKeyAddress),
      keyType: 'p256',
      publicKey: PublicKey.toHex(OxP256.getPublicKey({ privateKey })),
      token: lower(settlementToken.address),
      spendLimit: input.limit,
      period: DAY,
      expiresAt,
      rules: {
        perPayment: input.limit.toString(),
        approveAbove: input.limit.toString(),
        payees: [getAddress(input.to)],
      },
      sealedKey: sealAgentKey(privateKey, id),
      status: 'pending',
    })
    .returning()
  if (!row) throw new KovaError('internal', 'The card’s key wasn’t saved.')
  return row
}

/** The funding key as the card screen shows it: whether it's on, and what Tempo lets it send. */
export async function fundingState(owner: Address) {
  const row = await fundingKeyOf(owner)
  if (!row || row.status === 'pending' || !row.keyId)
    return { linked: false as const, pending_id: row?.id ?? null }
  const chain = await onChainKey(owner, getAddress(row.keyId), getAddress(row.token)).catch(
    () => null,
  )
  const expired = row.expiresAt.getTime() <= Date.now()
  return {
    linked: true as const,
    id: row.id,
    key_id: getAddress(row.keyId),
    /** Off on Tempo: revoked or expired there, so the holder has to link again. */
    working: Boolean(chain?.live) && !expired && row.status === 'active',
    limit: row.spendLimit.toString(),
    /** What Tempo still lets the key send today, and when that renews. */
    remaining: chain ? chain.remaining.toString() : null,
    renews_at: chain?.periodEnd ? new Date(chain.periodEnd * 1000).toISOString() : null,
    expires_at: row.expiresAt.toISOString(),
    pays_only: row.rules?.payees === 'anyone' ? null : (row.rules?.payees?.[0] ?? null),
    authorized_tx: row.authorizedTxHash,
  }
}

function fundingAccount(row: KeyRow) {
  if (!row.sealedKey) throw new KovaError('forbidden', 'This card was unlinked.')
  return Account.fromP256(openAgentKey(row.sealedKey, row.id), {
    access: getAddress(row.ownerAddress),
  })
}

/** Tempo's refusal, in words for the holder. */
export function refusalWords(error: unknown): string {
  const e = error as { shortMessage?: string; message?: string; details?: string }
  const text = `${e.shortMessage ?? ''} ${e.details ?? ''} ${e.message ?? ''}`.toLowerCase()
  if (/spending ?limit|limit exceeded|exceeds.*limit/.test(text))
    return 'Tempo refused it: that’s past what your card can draw from your wallet today.'
  if (/callnotallowed|scope|not allowed|unauthorized call|recipient/.test(text))
    return 'Tempo refused it: your card’s key can only pay your card.'
  if (/expired|expiry/.test(text))
    return 'Your card’s link to your wallet has ended. Link it again.'
  if (/revoked|not authorized|unknown key|key not found/.test(text))
    return 'Your card isn’t linked to your wallet on Tempo any more. Link it again.'
  if (/insufficient|balance/.test(text)) return 'There isn’t enough in your wallet for that.'
  return 'Tempo didn’t take that top-up. Nothing moved.'
}

/**
 * Sends `amount` of the owner's dollars to `to` with the funding key, Ren paying the network fee
 * (so the key spends exactly the amount), and returns the hash once Tempo has it. Tempo checks the
 * key's limit, scope and expiry; anything outside them is refused before a cent moves. The caller
 * keeps the hash before waiting on the receipt, so a top-up whose answer is slow is never lost.
 */
export async function sendWithFundingKey(
  row: KeyRow,
  input: { to: Address; amount: bigint; memo: Hex },
): Promise<Hex> {
  if (row.kind !== 'card_funding') throw new KovaError('invalid_request', 'Not a card’s key.')
  if (row.status !== 'active') throw new KovaError('conflict', 'Your card isn’t linked right now.')
  if (!feePayerAccount) throw new KovaError('conflict', 'Ren can’t pay network fees right now.')
  const client = createClient({
    account: fundingAccount(row),
    testnet: network.id === 'testnet',
    feeToken: getAddress(row.token),
    transport: http(rpcUrl, { timeout: 15_000 }),
  })
  const hash = await Actions.token.transfer(
    client as never,
    {
      token: getAddress(row.token),
      to: input.to,
      amount: input.amount,
      memo: input.memo,
      feePayer: feePayerAccount,
    } as never,
  )
  await db
    .update(schema.walletKeys)
    .set({ lastUsedAt: new Date() })
    .where(eq(schema.walletKeys.id, row.id))
  return hash as Hex
}

/**
 * Unlinks the card: Ren forgets the key at once, so it can't draw again whatever the chain says.
 * The holder's device revokes it on Tempo too (`txHash`), which is what makes it final there.
 */
export async function unlinkFunding(owner: Address, txHash: Hex | undefined) {
  const row = await fundingKeyOf(owner)
  if (!row) return null
  return revokeKey(row, txHash)
}

/** What the holder approves, in one line, for the card screen and the logs. */
export const fundingTermsLine = (row: KeyRow) =>
  `Up to $${formatAmount(row.spendLimit)} a day, only to your card, until ${row.expiresAt.toISOString().slice(0, 10)}`
