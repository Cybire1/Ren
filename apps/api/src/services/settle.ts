import { schema, uuidv7 } from '@kova/db'
import { decodeMemo } from '@kova/tempo'
import { and, eq, isNull } from 'drizzle-orm'
import type { Address, Hash, Hex, TransactionReceipt } from 'viem'
import { kit, publicClient } from '../chain.js'
import { db, isUniqueViolation } from '../db.js'
import { KovaError } from '../errors.js'
import { encodeId } from '../ids.js'
import { findIntentByMemo, type PaymentIntent } from './intents.js'
import { takeStock } from './orders.js'
import { onIntentPaid } from './travel.js'

export interface SettleResult {
  status: 'paid' | 'held' | 'failed' | 'ignored'
  paymentId?: string
  reason?: string
}

/**
 * Records an on-chain transfer against its payment intent.
 *
 * This is the single place a payment becomes real, and it is deliberately idempotent: the
 * same transaction can arrive from the relay (which submitted it), from the chain watcher
 * (which sees every transfer), and from a client calling /confirm, in any order.
 */
export async function settleFromReceipt(
  receipt: TransactionReceipt,
  options: { credentialId?: string | undefined } = {},
): Promise<SettleResult> {
  const existing = await db.query.payments.findFirst({
    where: eq(schema.payments.txHash, receipt.transactionHash),
  })
  if (existing) return resultOf(existing)

  // Find the intent this transaction claims to pay, from the Kova memo it carries.
  const intent = await findIntentForReceipt(receipt)
  if (!intent) return { status: 'ignored', reason: 'no matching payment intent' }

  const verdict = kit.verifyPayment(receipt, {
    token: intent.tokenAddress as Address,
    payTo: intent.payTo as Address,
    amount: intent.amount,
    memo: intent.memo as `0x${string}`,
  })

  if (verdict.status === 'pending') return { status: 'ignored', reason: 'pending' }
  if (verdict.status === 'unmatched' || verdict.status === 'memo_mismatch')
    return { status: 'ignored', reason: verdict.status }

  // Held: it succeeded on-chain but the shop's own receive policy parked the money (Tempo).
  const status: 'paid' | 'held' | 'failed' =
    verdict.status === 'paid' ? 'paid' : verdict.status === 'held' ? 'held' : 'failed'
  const paymentId = uuidv7()
  const now = new Date()

  let booked: boolean
  try {
    booked = await recordPayment(intent, receipt, {
      paymentId,
      status,
      payer: verdict.payer ?? '0x',
      credentialId: options.credentialId ?? null,
      now,
    })
  } catch (error) {
    // The relay, the chain watcher and /confirm can all record the same transfer at the same
    // moment, and on Tempo's half-second blocks they often do. The unique index on tx_hash
    // lets exactly one of them win; the others roll back whole and report what it wrote.
    if (!isUniqueViolation(error)) throw error
    const winner = await db.query.payments.findFirst({
      where: eq(schema.payments.txHash, receipt.transactionHash),
    })
    if (!winner) throw error
    return resultOf(winner)
  }

  if (!booked) return { status: 'ignored', paymentId, reason: 'charge already paid' }
  afterPaid(intent.id, status)
  return { status, paymentId }
}

/** What follows a paid charge, outside its transaction: a trip booked, stock counted down. */
function afterPaid(intentId: string, status: string) {
  // The last share of a Kova Travel trip books it. Outside the transaction: booking calls Duffel.
  if (status === 'paid')
    void onIntentPaid(intentId).catch((error) => console.error('[travel] after payment', error))
  // Counting down a shop's stock for what it sold. Outside the transaction: a sale never waits on it.
  if (status === 'paid')
    void takeStock(intentId).catch((error) => console.error('[stock] after payment', error))
}

/**
 * A charge paid in a way its memo can't show (privately, into the shop's private balance on a
 * zone): Ren verified the payment itself, so it records it as any other, once per transaction.
 */
export async function settleVerified(
  intent: PaymentIntent,
  receipt: TransactionReceipt,
  payer: Address,
): Promise<SettleResult> {
  const existing = await db.query.payments.findFirst({
    where: eq(schema.payments.txHash, receipt.transactionHash),
  })
  if (existing) return resultOf(existing)
  const paymentId = uuidv7()
  let booked: boolean
  try {
    booked = await recordPayment(intent, receipt, {
      paymentId,
      status: 'paid',
      payer,
      credentialId: null,
      now: new Date(),
    })
  } catch (error) {
    if (!isUniqueViolation(error)) throw error
    const winner = await db.query.payments.findFirst({
      where: eq(schema.payments.txHash, receipt.transactionHash),
    })
    if (!winner) throw error
    return resultOf(winner)
  }
  if (!booked) return { status: 'ignored', paymentId, reason: 'charge already paid' }
  afterPaid(intent.id, 'paid')
  return { status: 'paid', paymentId }
}

/** What an already-recorded transfer settled as. A duplicate settled nothing. */
function resultOf(payment: { id: string; status: string }): SettleResult {
  if (payment.status === 'duplicate')
    return { status: 'ignored', paymentId: payment.id, reason: 'charge already paid' }
  return { status: payment.status as SettleResult['status'], paymentId: payment.id }
}

/** A charge in one of these states has been settled: a later transfer for it books nothing. */
const SETTLED = new Set(['paid', 'held'])

/**
 * Books a transfer against its charge, once per charge. Returns false when the charge was
 * already settled by another transfer: then this one is kept only as a `duplicate` payment
 * (money the shop received twice, to refund), with no second sale, ledger entry or webhook.
 */
async function recordPayment(
  intent: PaymentIntent,
  receipt: TransactionReceipt,
  {
    paymentId,
    status,
    payer,
    credentialId,
    now,
  }: {
    paymentId: string
    status: 'paid' | 'held' | 'failed'
    payer: string
    credentialId: string | null
    now: Date
  },
): Promise<boolean> {
  return db.transaction(async (tx) => {
    // Two different transfers for one charge (a payer who paid twice, or a reverted retry) are
    // told apart here. The lock makes concurrent settlements of the same charge take turns.
    const [current] = await tx
      .select({ status: schema.paymentIntents.status })
      .from(schema.paymentIntents)
      .where(eq(schema.paymentIntents.id, intent.id))
      .for('update')
    if (current && SETTLED.has(current.status)) {
      await tx.insert(schema.payments).values({
        id: paymentId,
        intentId: intent.id,
        txHash: receipt.transactionHash,
        blockNumber: receipt.blockNumber,
        payerAddress: payer,
        credentialId,
        amount: intent.amount,
        tokenAddress: intent.tokenAddress,
        status: status === 'paid' ? 'duplicate' : status,
        gasUsed: receipt.gasUsed,
        feePayerAddress: (receipt as { feePayer?: Address }).feePayer ?? receipt.from,
        confirmedAt: null,
      })
      if (status === 'paid')
        console.warn(`[settle] ${receipt.transactionHash} paid charge ${intent.id} a second time`)
      return false
    }

    await tx.insert(schema.payments).values({
      id: paymentId,
      intentId: intent.id,
      txHash: receipt.transactionHash,
      blockNumber: receipt.blockNumber,
      payerAddress: payer,
      credentialId,
      amount: intent.amount,
      tokenAddress: intent.tokenAddress,
      status,
      gasUsed: receipt.gasUsed,
      // Whoever paid the fee: Kova's fee payer (Tempo's sponsored transactions name it), Kova's
      // relayer (Monad), or the payer's own wallet.
      feePayerAddress: (receipt as { feePayer?: Address }).feePayer ?? receipt.from,
      confirmedAt: status === 'paid' ? now : null,
    })

    await tx
      .update(schema.paymentIntents)
      .set({
        status,
        paidAt: status === 'paid' ? now : null,
        updatedAt: now,
      })
      .where(eq(schema.paymentIntents.id, intent.id))

    if (status === 'paid') {
      // Double entry: the payer's funds left an account Kova does not control, and the
      // merchant's settlement address gained them.
      await tx.insert(schema.ledgerEntries).values([
        {
          id: uuidv7(),
          account: 'external',
          direction: 'debit',
          amount: intent.amount,
          currency: intent.currency,
          refType: 'payment',
          refId: paymentId,
        },
        {
          id: uuidv7(),
          account: `merchant:${intent.merchantId}`,
          direction: 'credit',
          amount: intent.amount,
          currency: intent.currency,
          refType: 'payment',
          refId: paymentId,
        },
      ])
      // A till sale changes hands across the counter as it is paid: it is never waiting to be collected.
      await tx
        .update(schema.orders)
        .set({ collectedAt: now })
        .where(
          and(
            eq(schema.orders.intentId, intent.id),
            eq(schema.orders.source, 'till'),
            isNull(schema.orders.collectedAt),
          ),
        )
    }

    await tx.insert(schema.events).values({
      id: uuidv7(),
      merchantId: intent.merchantId,
      type: status === 'paid' ? 'payment_intent.paid' : `payment_intent.${status}`,
      data: {
        payment_intent: encodeId('paymentIntent', intent.id),
        payment: encodeId('payment', paymentId),
        tx_hash: receipt.transactionHash,
        amount: intent.amount.toString(),
        currency: intent.currency,
      },
    })
    return true
  })
}

/**
 * The intent a receipt claims to pay: the Kova payment memo it carries (a `transferWithMemo` on
 * Tempo; an authorization's nonce or a Kova Card tap on Monad).
 */
async function findIntentForReceipt(
  receipt: TransactionReceipt,
): Promise<PaymentIntent | undefined> {
  for (const memo of kit.memos(receipt.logs)) {
    if (decodeMemo(memo as Hex)?.kind !== 'payment') continue
    const intent = await findIntentByMemo(memo)
    if (intent) return intent
  }
  return undefined
}

/** Confirms a transaction hash a client reports, verifying it independently on-chain. */
export async function confirmTransaction(
  txHash: Hash,
  options: { credentialId?: string | undefined } = {},
): Promise<SettleResult> {
  let receipt: TransactionReceipt
  try {
    receipt = await publicClient.getTransactionReceipt({ hash: txHash })
  } catch (error) {
    throw new KovaError('chain_error', `Could not read transaction ${txHash}`, {
      cause: String(error),
    })
  }
  return settleFromReceipt(receipt, options)
}
