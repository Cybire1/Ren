/**
 * Money for the end-to-end scripts, on whichever network the Ren API they test runs on.
 *
 * - Testnet: amounts as written, and test dollars from the API's faucet.
 * - Mainnet: a twentieth of every amount ($5 becomes $0.25), paid from Ren's mainnet test wallet
 *   (the key in ~/kova-secrets/ren-mainnet-test.key, never printed). Payments to "someone else" go
 *   back to that wallet, so most of the money comes home. All runs together never take more than
 *   REN_E2E_MAINNET_CAP dollars (default 2) out of it: each funding is written to
 *   ~/kova-secrets/ren-mainnet-ledger.json before it's sent, and refused past the cap.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { formatAmount, networkByChainId, parseAmount } from '@kova/tempo'
import { type Address, getAddress, type Hex, http } from 'viem'
import { Account, Actions, createClient, withRelay } from 'viem/tempo'
import { fund as faucet } from './customer-tempo.js'

const SECRETS = path.join(os.homedir(), 'kova-secrets')
const LEDGER = path.join(SECRETS, 'ren-mainnet-ledger.json')
const SCALE = 20n

interface Ledger {
  spent_units: string
  fundings: { at: string; script: string; to: string; units: string; tx?: string }[]
}

function readKey(): Hex {
  const file = fs.readFileSync(path.join(SECRETS, 'ren-mainnet-test.key'), 'utf8')
  const key = file.match(/PRIVATE_KEY=(0x[0-9a-fA-F]{64})/)?.[1]
  if (!key) throw new Error('No key in ~/kova-secrets/ren-mainnet-test.key')
  return key as Hex
}

function readLedger(): Ledger {
  try {
    return JSON.parse(fs.readFileSync(LEDGER, 'utf8')) as Ledger
  } catch {
    return { spent_units: '0', fundings: [] }
  }
}

export interface E2eMoney {
  mainnet: boolean
  testnet: boolean
  /** An amount in base units, as this network's run moves it. */
  units: (units: bigint) => bigint
  /** A dollar string ("0.50"), as this network's run moves it ("0.025" on mainnet). */
  usd: (dollars: string) => string
  /** Dollars for `address`: test dollars, or a twentieth of `units` from the mainnet test wallet. */
  fund: (address: Address, units?: bigint) => Promise<bigint>
  /** Who a payment to "someone else" goes to: `fallback` on testnet, the test wallet on mainnet. */
  someone: (fallback: Address) => Address
  /** Sends whatever `address` still holds back to the test wallet (mainnet only). */
  sweep: (
    address: Address,
    send: (to: Address, amount: bigint) => Promise<unknown>,
  ) => Promise<void>
}

export async function e2eMoney(api: string, script: string): Promise<E2eMoney> {
  const health = (await (await fetch(`${api}/health`)).json()) as {
    chain_id: number
    settlement_token: { address: Address }
  }
  const network = networkByChainId(health.chain_id)
  const token = getAddress(health.settlement_token.address)
  const reader = createClient({
    testnet: network.id === 'testnet',
    transport: http(network.rpcUrl),
  })
  const balanceOf = async (account: Address) =>
    (await Actions.token.getBalance(reader as never, { account, token })).amount

  if (network.id === 'testnet')
    return {
      mainnet: false,
      testnet: true,
      units: (u) => u,
      usd: (d) => d,
      fund: (address) => faucet(api, address),
      someone: (fallback) => fallback,
      sweep: async () => {},
    }

  const cap = parseAmount(process.env.REN_E2E_MAINNET_CAP ?? '2')
  const wallet = Account.fromSecp256k1(readKey())
  const client = createClient({
    account: wallet,
    testnet: false,
    feeToken: token,
    transport: withRelay(http(network.rpcUrl), http(`${api}/rpc/relay`)),
  })
  console.log(
    `  (mainnet: amounts are a twentieth; funded from ${wallet.address}, cap $${formatAmount(cap)}, $${formatAmount(BigInt(readLedger().spent_units))} used)`,
  )

  return {
    mainnet: true,
    testnet: false,
    units: (u) => u / SCALE,
    usd: (d) => formatAmount(parseAmount(d) / SCALE),
    someone: () => wallet.address,
    async fund(address, units = 5_000_000n) {
      const amount = units / SCALE
      const ledger = readLedger()
      const spent = BigInt(ledger.spent_units)
      if (spent + amount > cap)
        throw new Error(
          `Mainnet cap: $${formatAmount(spent)} of $${formatAmount(cap)} used; $${formatAmount(amount)} more would pass it.`,
        )
      // Counted before it's sent, so a crash never lets a later run pass the cap.
      const entry = { at: new Date().toISOString(), script, to: address, units: amount.toString() }
      ledger.spent_units = (spent + amount).toString()
      ledger.fundings.push(entry)
      fs.writeFileSync(LEDGER, `${JSON.stringify(ledger, null, 2)}\n`, { mode: 0o600 })
      const before = await balanceOf(address)
      const { receipt } = await client.token.transferSync({
        token,
        to: address,
        amount,
        feePayer: true,
      } as never)
      if (receipt.status !== 'success')
        throw new Error(`funding reverted: ${receipt.transactionHash}`)
      Object.assign(entry, { tx: receipt.transactionHash })
      fs.writeFileSync(LEDGER, `${JSON.stringify(ledger, null, 2)}\n`, { mode: 0o600 })
      for (let i = 0; i < 40; i++) {
        const now = await balanceOf(address)
        if (now >= before + amount) return now
        await new Promise((r) => setTimeout(r, 250))
      }
      throw new Error(`the funding never showed at ${address}`)
    },
    async sweep(address, send) {
      const left = await balanceOf(address)
      if (left === 0n) return
      try {
        await send(wallet.address, left)
        console.log(`  (swept $${formatAmount(left)} back to the test wallet)`)
      } catch (error) {
        console.log(
          `  (couldn’t sweep $${formatAmount(left)} from ${address}: ${(error as Error).message.slice(0, 120)})`,
        )
      }
    },
  }
}
