import { randomBytes } from 'node:crypto'
import { runMigrations, schema, uuidv7 } from '@kova/db'
import { eq, inArray } from 'drizzle-orm'
import type { Hex, TransactionReceipt } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { beforeAll, describe, expect, it } from 'vitest'
import { settlementCurrency } from '../src/chain.js'
import { config } from '../src/config.js'
import { db } from '../src/db.js'
import { encodeId } from '../src/ids.js'
import { checkoutRoutes } from '../src/routes/checkout.js'
import { createIntent } from '../src/services/intents.js'
import { settleVerified } from '../src/services/settle.js'

/**
 * A charge settles once (services/settle.ts). A second transfer for a charge that is already paid
 * is kept as a duplicate, for the shop to refund, and books no second sale, ledger entry or
 * webhook. A real database (DATABASE_URL); the receipts are made up, nothing touches Tempo.
 */
beforeAll(async () => {
  await runMigrations(config.DATABASE_URL)
})

const payer = privateKeyToAccount(generatePrivateKey()).address
const receipt = (status: 'success' | 'reverted' = 'success') =>
  ({
    transactionHash: `0x${randomBytes(32).toString('hex')}` as Hex,
    blockNumber: 1n,
    gasUsed: 21_000n,
    from: payer,
    status,
    logs: [],
  }) as unknown as TransactionReceipt

async function charge() {
  const id = uuidv7()
  await db.insert(schema.merchants).values({
    id,
    name: 'Settle Once',
    slug: `settle-once-${id}`,
    settlementAddress: privateKeyToAccount(generatePrivateKey()).address,
    network: 'testnet',
    isTest: true,
  })
  const merchant = await db.query.merchants.findFirst({ where: eq(schema.merchants.id, id) })
  if (!merchant) throw new Error('no merchant')
  return createIntent({ merchant, amount: '4.50', currency: settlementCurrency })
}

async function booked(intentId: string) {
  const payments = await db.query.payments.findMany({
    where: eq(schema.payments.intentId, intentId),
  })
  const ids = payments.map((p) => p.id)
  const ledger = ids.length
    ? await db.select().from(schema.ledgerEntries).where(inArray(schema.ledgerEntries.refId, ids))
    : []
  const intent = await db.query.paymentIntents.findFirst({
    where: eq(schema.paymentIntents.id, intentId),
  })
  return { statuses: payments.map((p) => p.status).sort(), ledger: ledger.length, intent }
}

describe('a charge paid twice', () => {
  it('books the first transfer and keeps the second as a duplicate', async () => {
    const intent = await charge()
    const first = await settleVerified(intent, receipt(), payer)
    const second = await settleVerified(intent, receipt(), payer)
    expect(first.status).toBe('paid')
    expect(second).toMatchObject({ status: 'ignored', reason: 'charge already paid' })
    const after = await booked(intent.id)
    expect(after.statuses).toEqual(['duplicate', 'paid'])
    expect(after.ledger).toBe(2) // one debit and one credit, for the first transfer only
    expect(after.intent?.status).toBe('paid')
    const paidEvents = await db
      .select()
      .from(schema.events)
      .where(eq(schema.events.merchantId, intent.merchantId))
    expect(paidEvents.filter((e) => e.type === 'payment_intent.paid')).toHaveLength(1)
  })

  it('books one of two transfers that settle at the same moment', async () => {
    const intent = await charge()
    const results = await Promise.all([
      settleVerified(intent, receipt(), payer),
      settleVerified(intent, receipt(), payer),
    ])
    expect(results.map((r) => r.status).sort()).toEqual(['ignored', 'paid'])
    const after = await booked(intent.id)
    expect(after.statuses).toEqual(['duplicate', 'paid'])
    expect(after.ledger).toBe(2)
  })

  it('shows the payer the transfer that settled it, never the one that paid again', async () => {
    const intent = await charge()
    const first = receipt()
    await settleVerified(intent, first, payer)
    await settleVerified(intent, receipt(), payer)
    const res = await checkoutRoutes.request(`/${encodeId('paymentIntent', intent.id)}`)
    expect(res.status).toBe(200)
    const body = (await res.json()) as { payment: { tx_hash: string } | null }
    expect(body.payment?.tx_hash).toBe(first.transactionHash)
  })

  it('reports a duplicate seen again as settling nothing', async () => {
    const intent = await charge()
    await settleVerified(intent, receipt(), payer)
    const again = receipt()
    await settleVerified(intent, again, payer)
    const replay = await settleVerified(intent, again, payer)
    expect(replay).toMatchObject({ status: 'ignored', reason: 'charge already paid' })
  })
})
