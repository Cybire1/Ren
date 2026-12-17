/**
 * The dollar card's funding key, end to end on Tempo testnet (services/card-funding.ts): Tempo's
 * card-program pattern, with Ren's own code against a running Ren API (its faucet and relay) and
 * the same database.
 *
 *   1. Ren's card backend makes its own P-256 key; only the address leaves it.
 *   2. The wallet authorizes it once: a daily limit, a scope that pays only the card's funding
 *      address (Ren's treasury), and an expiry. Ren checks the chain and switches it on.
 *   3. Ren draws a top-up with the key: the wallet does nothing.
 *   4. Tempo refuses the key paying anyone else, going past the day's limit, and, once the wallet
 *      revokes it, paying at all.
 *
 *   pnpm --filter @kova/api card-funding:e2e        (API_URL, default http://localhost:4400)
 *
 * Against a mainnet API it moves a twentieth of each amount from Ren's test wallet and sweeps the
 * rest home (e2e-money.ts); the treasury it draws to is the API's own fee payer.
 */
import { randomUUID } from 'node:crypto'
import { encodeMemo, formatAmount, type KeyTerms, keyLimits, keyScopes } from '@kova/tempo'
import { type Address, getAddress, type Hex } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { Actions } from 'viem/tempo'
import { feePayerAddress, publicClient } from '../chain.js'
import {
  createFundingKey,
  fundingKeyOf,
  fundingState,
  sendWithFundingKey,
  unlinkFunding,
} from '../services/card-funding.js'
import { authorizationFor, confirmKey, type KeyRow } from '../services/keys.js'
import { paidTreasury } from '../services/treasury.js'
import { walletFor } from './customer-tempo.js'
import { e2eMoney } from './e2e-money.js'

const api = process.env.API_URL ?? 'http://localhost:4400'
const step = (text: string) => console.log(`\n▸ ${text}`)
const ok = (text: string) => console.log(`  ✓ ${text}`)
function expect(condition: unknown, message: string): asserts condition {
  if (!condition) {
    console.error(`  ✗ ${message}`)
    process.exit(1)
  }
}
const dollars = (units: bigint) => `$${formatAmount(units)}`

const health = (await (await fetch(`${api}/health`)).json()) as {
  chain_id: number
  settlement_token: { address: Address }
}
const token = getAddress(health.settlement_token.address)
const money = await e2eMoney(api, 'card-funding')
expect(feePayerAddress, 'this API has no treasury (KOVA_FEE_PAYER_PRIVATE_KEY)')
const treasury = getAddress(feePayerAddress)

/** Sends with the key and says how Tempo answered: the hash of a success, or its refusal. */
async function draw(row: KeyRow, to: Address, amount: bigint) {
  const memo = encodeMemo({ kind: 'card-topup', id: randomUUID() }) as Hex
  const started = Date.now()
  try {
    const hash = await sendWithFundingKey(row, { to, amount, memo })
    const sent = Date.now() - started
    const receipt = await publicClient.waitForTransactionReceipt({
      hash,
      timeout: 30_000,
      pollingInterval: 250,
    })
    console.log(`    (sent in ${sent} ms, receipt ${Date.now() - started - sent} ms later)`)
    return receipt.status === 'success'
      ? { ok: true as const, hash, memo, ms: Date.now() - started }
      : { ok: false as const, why: `reverted in ${hash}` }
  } catch (error) {
    const e = error as { shortMessage?: string; details?: string; message?: string }
    return {
      ok: false as const,
      why: (e.details ?? e.shortMessage ?? e.message ?? '').slice(0, 160),
    }
  }
}

step('A wallet with test dollars')
const owner = privateKeyToAccount(generatePrivateKey())
const balance = await money.fund(owner.address)
ok(`${owner.address} has ${dollars(balance)}`)
const wallet = walletFor(api, health.chain_id, owner, token)

step('Ren’s card backend makes its own P-256 key')
const limit = money.units(2_000_000n)
const topUp = money.units(1_000_000n)
const row = await createFundingKey(owner.address, { limit, to: treasury })
const terms = authorizationFor(row)
expect(row.keyType === 'p256' && row.sealedKey, 'not a sealed P-256 key')
ok(
  `key ${terms.key_id}: ${dollars(limit)} a day, only to ${treasury}, until ${row.expiresAt.toISOString().slice(0, 10)}`,
)

step('The wallet authorizes it once on Tempo (Ren pays the fee)')
const keyTerms: KeyTerms = {
  token,
  limit: BigInt(terms.limit_units),
  period: terms.period,
  expiry: terms.expiry,
  payees: terms.payees as KeyTerms['payees'],
}
let started = Date.now()
const { receipt: auth } = await Actions.accessKey.authorizeSync(
  wallet as never,
  {
    accessKey: { address: terms.key_id, type: 'p256' },
    expiry: keyTerms.expiry,
    limits: keyLimits(keyTerms),
    scopes: keyScopes(keyTerms),
    feePayer: true,
  } as never,
)
expect(auth.status === 'success', 'authorize reverted')
ok(`on Tempo in ${Date.now() - started} ms: ${auth.transactionHash}`)
const confirmed = await confirmKey(owner.address, row, auth.transactionHash as Hex)
expect(confirmed.row.status === 'active', `Ren didn’t switch it on: ${confirmed.row.status}`)
const live = (await fundingKeyOf(owner.address)) as KeyRow
ok('Ren checked the chain and switched it on')

step(`Ren draws a ${dollars(topUp)} top-up with the key; the wallet does nothing`)
const first = await draw(live, treasury, topUp)
expect(first.ok, `the top-up failed: ${'why' in first ? first.why : ''}`)
expect(
  await paidTreasury(first.hash, { from: owner.address, amount: topUp, memo: first.memo }),
  'the treasury didn’t get it from the wallet with the memo',
)
ok(`landed in ${first.ms} ms: ${first.hash}`)
const state = await fundingState(owner.address)
expect(
  state.linked && state.remaining === (limit - topUp).toString(),
  `remaining is ${JSON.stringify(state)}`,
)
ok(
  `Tempo says the key can send ${dollars(BigInt(state.linked ? (state.remaining ?? 0) : 0))} more today`,
)

step('Tempo refuses the key paying anyone but the card')
const stranger = privateKeyToAccount(generatePrivateKey()).address
const elsewhere = await draw(live, stranger, money.units(100_000n))
expect(!elsewhere.ok, 'Tempo let the card’s key pay a stranger')
ok(`refused: ${'why' in elsewhere ? elsewhere.why : ''}`)

step('Tempo refuses going past the day’s limit')
const over = await draw(live, treasury, money.units(1_500_000n))
expect(!over.ok, 'Tempo let the key go past its daily limit')
ok(`refused: ${'why' in over ? over.why : ''}`)

step('The wallet revokes the key on Tempo; Ren forgets it')
const kept = { ...live }
started = Date.now()
const { receipt: revoked } = await Actions.accessKey.revokeSync(
  wallet as never,
  { accessKey: terms.key_id, feePayer: true } as never,
)
expect(revoked.status === 'success', 'revoke reverted')
await unlinkFunding(owner.address, revoked.transactionHash as Hex)
expect(!(await fundingKeyOf(owner.address)), 'Ren still has the key')
ok(`revoked in ${Date.now() - started} ms: ${revoked.transactionHash}`)
const after = await draw(kept, treasury, money.units(100_000n))
expect(!after.ok, 'Tempo let a revoked key pay')
ok(`even with the key in hand, refused: ${'why' in after ? after.why : ''}`)

// Mainnet: what the wallet has left goes home.
await money.sweep(owner.address, async (to, amount) => {
  const { receipt } = await wallet.token.transferSync({
    token,
    to,
    amount,
    feePayer: true,
  } as never)
  if (receipt.status !== 'success') throw new Error(`reverted: ${receipt.transactionHash}`)
})

console.log('\nAll card funding key checks passed.')
process.exit(0)
