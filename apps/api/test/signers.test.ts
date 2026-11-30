import { runMigrations, schema, uuidv7 } from '@kova/db'
import { encodeFunctionData, getAddress } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { Abis } from 'viem/tempo'
import { beforeAll, describe, expect, it } from 'vitest'
import { settlementToken } from '../src/chain.js'
import { config } from '../src/config.js'
import { db } from '../src/db.js'
import { paymentOf } from '../src/services/shared.js'
import { signsFor, walletSigned } from '../src/services/signers.js'

/**
 * Who speaks for a wallet at Ren once Tempo T14 lets it have more than one key (services/signers.ts),
 * and what a shared wallet's proposed payment pays (services/shared.ts). The signer list is checked
 * in a real database (DATABASE_URL).
 */

const net = config.KOVA_NETWORK
const key = () => privateKeyToAccount(generatePrivateKey())

/** A wallet with these key signers, as Ren saves it after reading Tempo. */
async function configured(wallet: string, keys: string[]) {
  await db.insert(schema.walletAccounts).values({
    id: uuidv7(),
    network: net,
    address: wallet.toLowerCase(),
    kind: 'personal',
    salt: `0x${'11'.repeat(32)}`,
    version: 2n,
    threshold: 1,
  })
  for (const k of keys)
    await db.insert(schema.walletSigners).values({
      id: uuidv7(),
      network: net,
      account: wallet.toLowerCase(),
      signer: k.toLowerCase(),
      weight: 1,
      kind: 'key',
      label: 'A Ren key',
    })
}

beforeAll(async () => {
  await runMigrations(config.DATABASE_URL)
})

describe('who speaks for a wallet', () => {
  it('a single-key wallet: only its own key', async () => {
    const wallet = key()
    expect(await signsFor(wallet.address, wallet.address)).toBe(true)
    expect(await signsFor(wallet.address, key().address)).toBe(false)
    expect(await signsFor(wallet.address, null)).toBe(false)
  })

  it('a recovered wallet: its new key, and never the lost one', async () => {
    const lost = key()
    const fresh = key()
    await configured(lost.address, [fresh.address])
    expect(await signsFor(lost.address, fresh.address)).toBe(true)
    expect(await signsFor(lost.address, lost.address)).toBe(false)
    const message = 'Ren account\nAction test'
    expect(await walletSigned(lost.address, message, await fresh.signMessage({ message }))).toBe(
      true,
    )
    expect(await walletSigned(lost.address, message, await lost.signMessage({ message }))).toBe(
      false,
    )
  })

  it('a passkey signer signs Tempo transactions, not Ren’s messages', async () => {
    const wallet = key()
    const passkey = key()
    await configured(wallet.address, [wallet.address])
    await db.insert(schema.walletSigners).values({
      id: uuidv7(),
      network: net,
      account: wallet.address.toLowerCase(),
      signer: passkey.address.toLowerCase(),
      weight: 1,
      kind: 'passkey',
      label: 'YubiKey',
    })
    expect(await signsFor(wallet.address, wallet.address)).toBe(true)
    expect(await signsFor(wallet.address, passkey.address)).toBe(false)
  })
})

describe('what a proposed payment pays', () => {
  const to = getAddress(key().address)
  const call = (data: `0x${string}`, target = settlementToken.address) => ({
    calls: [{ to: target, data, value: { $n: '0' } }],
  })

  it('reads one transfer of Ren’s dollar', () => {
    const data = encodeFunctionData({
      abi: Abis.tip20,
      functionName: 'transfer',
      args: [to, 500_000n],
    })
    expect(paymentOf(call(data))).toEqual({ to, amount: 500_000n })
  })

  it('refuses another token, another call, or more than one call', () => {
    const data = encodeFunctionData({
      abi: Abis.tip20,
      functionName: 'transfer',
      args: [to, 1n],
    })
    expect(() => paymentOf(call(data, getAddress(key().address)))).toThrow()
    expect(() =>
      paymentOf(
        call(encodeFunctionData({ abi: Abis.tip20, functionName: 'approve', args: [to, 1n] })),
      ),
    ).toThrow()
    expect(() =>
      paymentOf({ calls: [call(data).calls[0], call(data).calls[0]] as unknown[] }),
    ).toThrow()
  })
})
