import { describe, expect, it } from 'vitest'
import { onTempo } from '../src/chain.js'
import { config } from '../src/config.js'
import { mppRealm } from '../src/routes/mpp.js'
import { type PaymentIntent, serializeIntent } from '../src/services/intents.js'

/** Every charge says where a person pays it and, on Tempo, where an AI agent pays it over MPP. */
describe('a charge’s addresses', () => {
  const intent = {
    id: '01937c5e-7a4b-7c1d-9e2f-0a1b2c3d4e5f',
    amount: 12_500_000n,
    currency: 'usd',
    status: 'requires_payment',
    network: config.KOVA_NETWORK,
    tokenAddress: '0x20c0000000000000000000000000000000000000',
    payTo: '0x0000000000000000000000000000000000000001',
    memo: `0x${'00'.repeat(32)}`,
    reference: 'Order 1042',
    metadata: {},
    isTest: true,
    expiresAt: new Date(),
    paidAt: null,
    createdAt: new Date(),
  } as unknown as PaymentIntent

  it('gives its pay link and its MPP address on Ren’s site', () => {
    const charge = serializeIntent(intent)
    expect(charge.id).toMatch(/^pi_[0-9a-z]{26}$/)
    expect(charge.pay_url).toBe(`${config.KOVA_PUBLIC_WEB_URL}/pay/${charge.id}`)
    expect(charge.mpp_url).toBe(
      onTempo ? `${config.KOVA_PUBLIC_WEB_URL}/mpp/charges/${charge.id}` : null,
    )
  })

  it('names the realm of Ren’s MPP challenges after the host agents pay at', () => {
    expect(mppRealm).toBe(config.MPP_REALM ?? new URL(config.KOVA_PUBLIC_WEB_URL).hostname)
    expect(mppRealm).not.toBe('Ren')
  })
})
