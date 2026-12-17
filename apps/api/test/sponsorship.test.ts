import { randomUUID } from 'node:crypto'
import { runMigrations } from '@kova/db'
import { encodeFunctionData, type Hex } from 'viem'
import { Abis, Addresses } from 'viem/tempo'
import { beforeAll, describe, expect, it } from 'vitest'
import { settlementToken } from '../src/chain.js'
import { config } from '../src/config.js'
import { shouldSponsor } from '../src/tempo/sponsorship.js'

/**
 * Ren's fee payer and access keys riding on payments. An access key's first transaction carries its
 * key authorization (Sign in with Tempo hands Ren such a key): Ren pays that fee only when it would
 * pay for the payment alone. Each test uses a fresh wallet, so it runs on any test database.
 */
beforeAll(async () => {
  await runMigrations(config.DATABASE_URL)
})

const wallet = () => `0x${randomUUID().replace(/-/g, '').padEnd(40, '0')}` as `0x${string}`
const someone = '0x000000000000000000000000000000000000dEaD'
const keyAuthorization = { keyId: someone, chainId: 42431n, keyType: 'p256' }
const transfer = (amount: bigint) => ({
  to: settlementToken.address,
  data: encodeFunctionData({
    abi: Abis.tip20,
    functionName: 'transfer',
    args: [someone, amount],
  }),
})

describe('a key authorization riding on a payment', () => {
  it('is sponsored when the payment alone would be', async () => {
    expect(
      await shouldSponsor(
        { from: wallet(), keyAuthorization, calls: [transfer(100_000n)] },
        { maxFee: 50_000n },
      ),
    ).toEqual({ sponsor: true, kind: 'send' })
  })

  it('is refused when the payment alone would be', async () => {
    const otherToken = { ...transfer(100_000n), to: `0x${'ab'.repeat(20)}` as `0x${string}` }
    expect(
      await shouldSponsor(
        { from: wallet(), keyAuthorization, calls: [otherToken] },
        { maxFee: 50_000n },
      ),
    ).toMatchObject({ sponsor: false })
  })

  it('rides on one call at most', async () => {
    expect(
      await shouldSponsor(
        { from: wallet(), keyAuthorization, calls: [transfer(1n), transfer(1n)] },
        { maxFee: 50_000n },
      ),
    ).toMatchObject({ sponsor: false, reason: 'a key authorization rides on one call at most' })
  })

  it('on its own is still a key change', async () => {
    expect(
      await shouldSponsor(
        { from: wallet(), keyAuthorization, calls: [{ to: undefined, data: '0x' as Hex }] },
        { maxFee: 50_000n },
      ),
    ).toEqual({ sponsor: true, kind: 'key' })
  })

  it('never makes a keychain call sponsored', async () => {
    expect(
      await shouldSponsor(
        {
          from: wallet(),
          keyAuthorization,
          calls: [{ to: Addresses.accountKeychain, data: '0xdeadbeef' as Hex }],
        },
        { maxFee: 50_000n },
      ),
    ).toMatchObject({ sponsor: false })
  })
})
