import { uuidv7 } from '@kova/db'
import { describe, expect, it } from 'vitest'
import {
  type KeyPaymentRow,
  type KeyRow,
  onTempoYet,
  publicKeyView,
  publicPayments,
  serializeKey,
} from '../src/services/keys.js'

/**
 * Who can spend shows on Home with no sign-in, so the public read may carry only what Tempo already
 * shows: never a name, a holder, an agent's rules, or what a payment was for.
 */
const owner = '0x1111111111111111111111111111111111111111'
const key = (over: Partial<KeyRow> = {}): KeyRow => ({
  id: uuidv7(),
  network: 'mainnet',
  ownerAddress: owner,
  kind: 'allowance',
  label: 'Pocket money',
  keyId: '0x2222222222222222222222222222222222222222',
  keyType: 'p256',
  publicKey: null,
  holderAddress: '0x3333333333333333333333333333333333333333',
  holderName: 'Mia',
  token: '0x20c0000000000000000000000000000000000000',
  spendLimit: 40_000_000n,
  period: 604_800,
  expiresAt: new Date(Date.now() + 30 * 86_400_000),
  rules: { perPayment: '5000000', approveAbove: '2000000', payees: 'anyone' },
  sealedKey: 'sealed',
  tokenPrefix: 'rk_abc',
  tokenHash: 'hash',
  inviteHash: null,
  status: 'active',
  authorizedTxHash: '0xabc',
  revokedTxHash: null,
  lastUsedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
})

const payment = (status: string, over: Partial<KeyPaymentRow> = {}): KeyPaymentRow => ({
  id: uuidv7(),
  walletKeyId: uuidv7(),
  kind: 'mpp',
  origin: 'https://api.example.com',
  url: 'https://api.example.com/v1/answer',
  recipient: '0x4444444444444444444444444444444444444444',
  amount: 250_000n,
  description: 'One answer',
  status,
  reason: status === 'denied' ? 'over the limit' : null,
  txHash: status === 'paid' ? '0xfeed' : null,
  request: { method: 'GET' },
  response: { ok: true },
  decidedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
})

describe('who can spend, without signing in', () => {
  it('shows a key’s limit and state, never its name, holder or rules', async () => {
    const shown = publicKeyView(await serializeKey(key(), { chain: false }))
    expect(shown).toMatchObject({
      kind: 'allowance',
      limit: '40.00',
      period: 'week',
      status: 'active',
    })
    expect(shown).toMatchObject({ label: null, holder: null, holder_name: null, rules: null })
    expect(JSON.stringify(shown)).not.toMatch(/Mia|Pocket money|rk_abc|sealed|0x3333/)
  })

  it('leaves out keys that aren’t on Tempo yet', () => {
    expect(onTempoYet(key())).toBe(true)
    expect(onTempoYet(key({ status: 'pending' }))).toBe(false)
    expect(onTempoYet(key({ keyId: null, status: 'pending' }))).toBe(false)
  })

  it('shows only payments that reached Tempo, without what they were for', () => {
    const row = key({ kind: 'agent' })
    const shown = publicPayments(row, [
      payment('paid'),
      payment('denied'),
      payment('pending_approval'),
      payment('declined'),
    ])
    expect(shown).toHaveLength(1)
    expect(shown[0]).toMatchObject({
      status: 'paid',
      amount: '0.25',
      tx_hash: '0xfeed',
      key: { id: row.id, kind: 'agent' },
      origin: null,
      url: null,
      description: null,
      reason: null,
    })
    expect(JSON.stringify(shown)).not.toMatch(/example\.com|One answer/)
    expect(publicPayments(key({ status: 'pending' }), [payment('paid')])).toEqual([])
  })
})
