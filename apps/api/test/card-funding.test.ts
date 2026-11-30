import { DAY, keyScopes, keyTermsProblem } from '@kova/tempo'
import { describe, expect, it } from 'vitest'
import { FUNDING_DAYS, refusalWords } from '../src/services/card-funding.js'

/**
 * The dollar card's funding key (services/card-funding.ts). Tempo enforces its bounds; these check
 * that Ren asks for bounds Tempo will take, and says Tempo's refusals in words. The refusals are the
 * exact errors Moderato returned in card-funding:e2e (2026-11-30).
 */

const TOKEN = '0x20c0000000000000000000006a37DA5C996874BE'
const TREASURY = '0xfe0e9C4Fce201d8EdE46e606b04a3eAcb3F38791'

describe('the funding key’s terms', () => {
  const terms = {
    token: TOKEN,
    // A day of top-ups ($100) plus Ren's 0.5% fee on them.
    limit: 100_500_000n,
    period: DAY,
    expiry: Math.floor(Date.now() / 1000) + FUNDING_DAYS * DAY,
    payees: [TREASURY],
  } as const

  it('are terms Ren lets any key have', () => {
    expect(keyTermsProblem(terms)).toBeNull()
  })

  it('scope the key to paying only the card’s funding address', () => {
    const scopes = keyScopes(terms)
    expect(scopes).toHaveLength(2)
    for (const scope of scopes) {
      expect(scope.address).toBe(TOKEN)
      expect(scope.recipients).toEqual([TREASURY])
      expect(scope.selector).toBeDefined()
    }
  })
})

describe('Tempo’s refusals, in words', () => {
  it('a payment to anyone but the card', () => {
    expect(
      refusalWords(
        new Error('execution reverted: Account keychain error: CallNotAllowed(CallNotAllowed)'),
      ),
    ).toBe('Tempo refused it: your card’s key can only pay your card.')
  })

  it('past the day’s limit', () => {
    expect(
      refusalWords({
        details:
          'execution reverted: Account keychain error: SpendingLimitExceeded(SpendingLimitExceeded)',
      }),
    ).toBe('Tempo refused it: that’s past what your card can draw from your wallet today.')
  })

  it('a revoked key', () => {
    expect(
      refusalWords({
        shortMessage:
          'keychain validation failed: AccountKeychainError(KeyAlreadyRevoked(KeyAlreadyRevoked))',
      }),
    ).toBe('Your card isn’t linked to your wallet on Tempo any more. Link it again.')
  })

  it('anything else moves nothing', () => {
    expect(refusalWords(new Error('fetch failed'))).toBe(
      'Tempo didn’t take that top-up. Nothing moved.',
    )
  })
})
