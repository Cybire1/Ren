/**
 * Tempo T14 accounts, end to end against a running Ren API (its faucet and relay). Against a mainnet
 * API it moves a twentieth of each amount from Ren's test wallet and sweeps the rest home (e2e-money.ts).
 *
 *   1. A Ren wallet (one key) upgrades in place: its own key plus a backup, either approves alone.
 *      Same address, same balance, and an access key made before keeps working.
 *   2. It pays as a configurable account; its old single-key signature is refused.
 *   3. The phone is lost: the backup alone replaces the lost key with a new phone's. Same address.
 *      The lost key can't approve any more.
 *   4. A shared account, any 2 of 3: one member proposes, a second approves on their own device,
 *      and it pays; one approval alone is refused.
 *
 *   pnpm --filter @kova/api accounts:e2e        (API_URL, default http://localhost:4400)
 */
import { formatAmount, type KeyTerms, keyLimits, keyScopes, walletSignInMessage } from '@kova/tempo'
import { type Address, getAddress, type Hex, http, isAddressEqual, keccak256, toHex } from 'viem'
import { generatePrivateKey } from 'viem/accounts'
import { writeContractSync } from 'viem/actions'
import { Account, AccountConfig, Actions, createClient, P256, withRelay } from 'viem/tempo'
import { publicClient } from '../chain.js'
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
const why = (error: unknown) => {
  const e = error as { details?: string; shortMessage?: string; message?: string }
  return (e.details ?? e.shortMessage ?? e.message ?? String(error)).split('\n')[0]?.slice(0, 140)
}

const health = (await (await fetch(`${api}/health`)).json()) as {
  chain_id: number
  settlement_token: { address: Address }
}
const token = getAddress(health.settlement_token.address)
const money = await e2eMoney(api, 'accounts')
const cents10 = money.units(100_000n)

async function call<T>(path: string, body?: unknown): Promise<{ status: number; body: T }> {
  const response = await fetch(`${api}/v1${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  return { status: response.status, body: (await response.json().catch(() => ({}))) as T }
}

type AccountView = {
  kind: string
  threshold: number
  version?: string
  signers: { address: Address; kind: string; label: string }[]
}

/** Signs in to the wallet's keys at Ren with `key` (as a device does): the API answers or refuses. */
async function signIn(
  wallet: Address,
  key: { signMessage: (a: { message: string }) => Promise<Hex> },
) {
  const message = walletSignInMessage({
    address: wallet,
    issuedAt: new Date().toISOString(),
    nonce: crypto.randomUUID().replaceAll('-', ''),
  })
  return call<{ token?: string; error?: { message: string } }>(`/wallets/${wallet}/keys/sign-in`, {
    message,
    signature: await key.signMessage({ message }),
  })
}

/** A client that sends as `account` through Ren's relay, which pays the fee: as the app does. */
const clientFor = (account: unknown) =>
  createClient({
    account: account as never,
    testnet: money.testnet,
    feeToken: token,
    transport: withRelay(http(process.env.TEMPO_RPC_URL), http(`${api}/rpc/relay`)),
  })

const balance = async (address: Address) =>
  (await Actions.token.getBalance(publicClient as never, { account: address, token })).amount

const sorted = (owners: { owner: Address; weight: number }[]) =>
  [...owners].sort((a, b) => (a.owner.toLowerCase() < b.owner.toLowerCase() ? -1 : 1))

async function pay(account: unknown, to: Address, amount: bigint) {
  const started = Date.now()
  try {
    const { receipt } = await Actions.token.transferSync(
      clientFor(account) as never,
      { token, to, amount, feePayer: true } as never,
    )
    return receipt.status === 'success'
      ? { ok: true as const, hash: receipt.transactionHash as Hex, ms: Date.now() - started }
      : { ok: false as const, why: `reverted ${receipt.transactionHash}` }
  } catch (error) {
    return { ok: false as const, why: why(error) }
  }
}

const stranger = money.someone(Account.fromSecp256k1(generatePrivateKey()).address)

// ── 1. Upgrade in place ─────────────────────────────────────────────────────────────────────

step('A Ren wallet with test dollars: one key, as every wallet is today')
const phone = Account.fromSecp256k1(generatePrivateKey())
const address = phone.address
await money.fund(address)
const start = await balance(address)
ok(`${address} has ${dollars(start)}`)

step('Before the upgrade, it gives an allowance (an access key) of $1 a day')
const allowancePk = P256.randomPrivateKey()
const allowance = Account.fromP256(allowancePk, { access: address })
const terms: KeyTerms = {
  token,
  limit: money.units(1_000_000n),
  period: 86_400,
  expiry: Math.floor(Date.now() / 1000) + 7 * 86_400,
  payees: 'anyone',
}
const { receipt: keyReceipt } = await Actions.accessKey.authorizeSync(
  clientFor(phone) as never,
  {
    accessKey: { address: allowance.accessKeyAddress, type: 'p256' },
    expiry: terms.expiry,
    limits: keyLimits(terms),
    scopes: keyScopes(terms),
    feePayer: true,
  } as never,
)
expect(keyReceipt.status === 'success', 'authorize reverted')
ok(`allowance key ${allowance.accessKeyAddress}`)

step('It adds a backup: upgraded in place, either key approves alone (T14)')
const backupPk = P256.randomPrivateKey()
const backup = Account.fromP256(backupPk)
const backupCredential = `test-${crypto.randomUUID()}`
const kept = await call(`/wallets/${address}/account/passkeys`, {
  credential_id: backupCredential,
  public_key: backup.publicKey,
  address: backup.address,
  label: 'YubiKey',
})
expect(kept.status === 200, `Ren didn’t keep the backup: ${JSON.stringify(kept.body)}`)
ok('Ren kept the backup’s public key first')
const owners = sorted([
  { owner: address, weight: 1 },
  { owner: backup.address, weight: 1 },
])
let started = Date.now()
let upgradeHash: Hex
try {
  upgradeHash = await Actions.accounts.upgrade(
    clientFor(phone) as never,
    { owners, threshold: 1, feePayer: true, feeToken: token } as never,
  )
} catch (error) {
  expect(false, `upgrade refused: ${why(error)}`)
}
const upgraded = await publicClient.waitForTransactionReceipt({
  hash: upgradeHash,
  pollingInterval: 250,
})
expect(upgraded.status === 'success', `upgrade reverted: ${upgradeHash}`)
const v1 = AccountConfig.fromUpgrade(address, { owners, threshold: 1 })
const stored = await Actions.accounts.getConfigCommitment(publicClient as never, {
  account: address,
})
expect(stored === AccountConfig.getCommitment(v1), 'Tempo’s stored config isn’t the one Ren saved')
expect((await balance(address)) === start, 'the balance moved')
ok(`upgraded in ${Date.now() - started} ms: ${upgradeHash}`)
ok(`same address, same ${dollars(start)}, config v${v1.version} matches Tempo’s`)
const synced = await call<AccountView>(`/wallets/${address}/account/sync`, {
  tx_hash: upgradeHash,
})
expect(
  synced.status === 200 && synced.body.signers.length === 2,
  `Ren didn’t save the upgrade: ${JSON.stringify(synced.body)}`,
)
ok(`Ren read it from Tempo: ${synced.body.signers.map((s) => `${s.label} (${s.kind})`).join(', ')}`)
const before = await signIn(address, phone)
expect(before.status === 200, `the phone couldn’t sign in: ${JSON.stringify(before.body)}`)
ok('the phone’s key still signs in to Ren')

/** The account as Ren rebuilds it from the saved config, with these keys on this device. */
const openAccount = (config: AccountConfig.Config, here: { address: Address }[]) =>
  Account.fromConfig({
    ...config,
    address,
    owners: config.owners.map(({ owner, weight }) => ({
      owner: here.find((key) => isAddressEqual(key.address, owner)) ?? owner,
      weight,
    })),
  } as never)

// ── 2. Paying after the upgrade ─────────────────────────────────────────────────────────────

step('It pays as a configurable account, approved by the phone’s key')
const paid = await pay(openAccount(v1, [phone]), stranger, cents10)
expect(paid.ok, `the payment failed: ${'why' in paid ? paid.why : ''}`)
ok(`paid ${dollars(cents10)} in ${paid.ms} ms: ${paid.hash}`)

step('Its old single-key signature is refused: Tempo retired the root key')
const old = await pay(phone, stranger, cents10)
expect(!old.ok, 'Tempo took a payment signed the old way')
ok(`refused: ${'why' in old ? old.why : ''}`)

step('The allowance made before the upgrade still pays')
const spent = await pay(allowance, stranger, cents10)
expect(spent.ok, `the allowance failed: ${'why' in spent ? spent.why : ''}`)
ok(`paid ${dollars(cents10)} with the allowance: ${spent.hash}`)

// ── 3. Lost phone ───────────────────────────────────────────────────────────────────────────

step('The phone is lost. The backup alone puts a new phone’s key in its place')
const newPhone = Account.fromSecp256k1(generatePrivateKey())
const next = {
  owners: sorted([
    { owner: newPhone.address, weight: 1 },
    { owner: backup.address, weight: 1 },
  ]),
  threshold: 1,
}
started = Date.now()
let recoveryHash: Hex = '0x'
try {
  const receipt = (await writeContractSync(
    clientFor(openAccount(v1, [backup])) as never,
    {
      ...Actions.accounts.updateConfig.call({ currentConfig: v1, nextConfig: next }),
      feePayer: true,
      throwOnReceiptRevert: true,
    } as never,
  )) as { transactionHash: Hex }
  recoveryHash = receipt.transactionHash
  ok(`recovered in ${Date.now() - started} ms: ${receipt.transactionHash}`)
} catch (error) {
  expect(false, `recovery refused: ${why(error)}`)
}
const v2 = AccountConfig.update(v1, next)
expect(
  (await Actions.accounts.getConfigCommitment(publicClient as never, { account: address })) ===
    AccountConfig.getCommitment(v2),
  'Tempo’s config isn’t v2',
)
ok(`same address ${address}, config v${v2.version}`)
const found = await call<{ account: { address: Address } }>(`/recovery/${backupCredential}`)
expect(
  found.status === 200 && isAddressEqual(found.body.account.address, address),
  'Ren didn’t find the wallet from its backup',
)
ok('Ren finds the wallet from the backup passkey')

const recoveredView = await call<AccountView>(`/wallets/${address}/account/sync`, {
  tx_hash: recoveryHash,
  labels: { [newPhone.address]: 'New iPhone' },
})
expect(
  recoveredView.status === 200,
  `Ren didn’t save the recovery: ${JSON.stringify(recoveredView.body)}`,
)
ok(
  `Ren saved v${recoveredView.body.version}: ${recoveredView.body.signers.map((s) => s.label).join(', ')}`,
)
const opened = await call<{ data: { address: Address }[] }>(`/signers/${newPhone.address}/accounts`)
expect(
  opened.body.data.some((a) => isAddressEqual(a.address, address)),
  'the new phone’s key doesn’t open the wallet',
)
ok('the new phone’s key opens the same wallet')
const newIn = await signIn(address, newPhone)
expect(newIn.status === 200, `the new phone couldn’t sign in: ${JSON.stringify(newIn.body)}`)
const lostIn = await signIn(address, phone)
expect(lostIn.status === 403, `the lost phone still signed in to Ren: ${lostIn.status}`)
ok('Ren lets the new phone sign in, and refuses the lost one')

step('The new phone pays; the lost phone’s key can’t')
const fresh = await pay(openAccount(v2, [newPhone]), stranger, cents10)
expect(fresh.ok, `the new phone couldn’t pay: ${'why' in fresh ? fresh.why : ''}`)
ok(`new phone paid ${dollars(cents10)}: ${fresh.hash}`)
const lost = await pay(openAccount(v1, [phone]), stranger, cents10)
expect(!lost.ok, 'the lost phone still paid')
ok(`lost phone refused: ${'why' in lost ? lost.why : ''}`)
ok(`balance now ${dollars(await balance(address))} at the same address`)

// ── 4. Shared account, any 2 of 3 ───────────────────────────────────────────────────────────

step('A shared account: three members, any two approve')
const members = [0, 1, 2].map(() => Account.fromSecp256k1(generatePrivateKey()))
const salt = keccak256(toHex(`ren:shared:${Date.now()}`))
const shared = Account.fromConfig({
  address: 'infer',
  owners: members.map((m) => ({ owner: m.address, weight: 1 })),
  threshold: 2,
  salt,
})
await money.fund(shared.address)
ok(`${shared.address} (2 of 3) has ${dollars(await balance(shared.address))}`)
const sharedConfig = shared.config as AccountConfig.Config

step('One member proposes $0.25; a second approves on their own device')
const nobody = Account.fromConfig({
  address: 'infer',
  owners: sharedConfig.owners.map(({ owner, weight }) => ({ owner, weight })),
  threshold: 2,
  salt,
})
const relay = clientFor(nobody)
const request = await relay.prepareTransactionRequest({
  account: nobody,
  calls: [Actions.token.transfer.call({ token, to: stranger, amount: money.units(250_000n) })],
  feePayer: true,
} as never)
const [first, second] = members
const approve = (member: unknown) =>
  relay.signTransaction({ ...(request as object), account: member } as never)
const one = await approve(first)
try {
  await relay.sendTransactionSync({ ...(request as object), signatures: [one] } as never)
  expect(false, 'one approval was enough')
} catch (error) {
  ok(`one approval alone is refused: ${why(error)}`)
}
const two = await approve(second)
const receipt = await relay.sendTransactionSync({
  ...(request as object),
  signatures: [one, two],
} as never)
expect(receipt.status === 'success', 'the shared payment reverted')
ok(`two of three approved: paid ${dollars(money.units(250_000n))} ${receipt.transactionHash}`)

// Mainnet: what's left in both goes home, signed the way each pays.
await money.sweep(address, async (to, amount) => {
  const home = await pay(openAccount(v2, [newPhone]), to, amount)
  if (!home.ok) throw new Error(home.why)
})
await money.sweep(shared.address, async (to, amount) => {
  const sweep = await relay.prepareTransactionRequest({
    account: nobody,
    calls: [Actions.token.transfer.call({ token, to, amount })],
    feePayer: true,
  } as never)
  const signatures = await Promise.all(
    [first, second].map((m) =>
      relay.signTransaction({ ...(sweep as object), account: m } as never),
    ),
  )
  const swept = await relay.sendTransactionSync({ ...(sweep as object), signatures } as never)
  if (swept.status !== 'success') throw new Error(`reverted: ${swept.transactionHash}`)
})

console.log('\nAll T14 account checks passed.')
process.exit(0)
