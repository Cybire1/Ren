/**
 * Shared wallets end to end on Tempo testnet, through Ren's API (services/shared.ts, Tempo T14):
 * three people, any two approve.
 *
 *   1. Mia makes "Rent" with Tobi and Zara, any 2 of 3; they each join with their key.
 *   2. Its address is known at once and takes test dollars.
 *   3. Mia proposes paying $0.50, approving on her device; one approval isn't enough.
 *   4. Tobi approves on his; that's two, and it goes. Ren reads it on Tempo and marks it sent.
 *
 *   pnpm --filter @kova/api shared:e2e        (API_URL, default http://localhost:4400)
 *
 * Against a mainnet API it moves a twentieth of each amount from Ren's test wallet (e2e-money.ts),
 * pays it back instead of a stranger, and sweeps what's left in the shared wallet home.
 */
import { moneyActionMessage, walletSignInMessage } from '@kova/tempo'
import { type Address, getAddress, type Hex, http } from 'viem'
import { generatePrivateKey } from 'viem/accounts'
import { Account, AccountConfig, Actions, createClient, withRelay } from 'viem/tempo'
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

const health = (await (await fetch(`${api}/health`)).json()) as {
  settlement_token: { address: Address }
}
const token = getAddress(health.settlement_token.address)
const money = await e2eMoney(api, 'shared')

async function call<T>(
  path: string,
  body?: unknown,
  token?: string,
): Promise<{ status: number; body: T }> {
  const response = await fetch(`${api}/v1${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  return { status: response.status, body: (await response.json().catch(() => ({}))) as T }
}

/** Each person's sign-in at Ren, as their device keeps it: what lets them read their wallets. */
const sessions = new Map<Address, string>()
async function sessionOf(key: Key): Promise<string> {
  const kept = sessions.get(key.address)
  if (kept) return kept
  const message = walletSignInMessage({
    address: key.address,
    issuedAt: new Date().toISOString(),
    nonce: crypto.randomUUID().replaceAll('-', ''),
  })
  const signedIn = await call<{ token?: string }>(`/wallets/${key.address}/keys/sign-in`, {
    message,
    signature: await key.signMessage({ message }),
  })
  if (!signedIn.body.token) throw new Error(`sign-in: ${JSON.stringify(signedIn.body)}`)
  sessions.set(key.address, signedIn.body.token)
  return signedIn.body.token
}

/** Reads what only `key`'s wallet may see, signed in as it. */
const read = async <T>(key: Key, path: string) => call<T>(path, undefined, await sessionOf(key))

type Key = ReturnType<typeof Account.fromSecp256k1>
async function signed(key: Key, action: string, detail: string) {
  const signed_at = Math.floor(Date.now() / 1000)
  return {
    signed_at,
    signature: await key.signMessage({
      message: moneyActionMessage(key.address, action, signed_at, detail),
    }),
  }
}

/** Bigints travel as { $n: "…" }, both ways. */
const toStored = (v: unknown): unknown =>
  typeof v === 'bigint'
    ? { $n: v.toString() }
    : Array.isArray(v)
      ? v.map(toStored)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v as object)
              .filter(([k, x]) => k !== 'account' && typeof x !== 'function')
              .map(([k, x]) => [k, toStored(x)]),
          )
        : v
const fromStored = (v: unknown): unknown =>
  v && typeof v === 'object' && '$n' in (v as object) && Object.keys(v as object).length === 1
    ? BigInt((v as { $n: string }).$n)
    : Array.isArray(v)
      ? v.map(fromStored)
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, fromStored(x)]))
        : v

const relayed = (account: unknown) =>
  createClient({
    account: account as never,
    testnet: money.testnet,
    feeToken: token,
    transport: withRelay(http(process.env.TEMPO_RPC_URL), http(`${api}/rpc/relay`)),
  })

type Shared = {
  id: string
  address: Address | null
  status: string
  threshold: number
  members: { wallet: Address; status: string }[]
}

const [mia, tobi, zara] = [0, 1, 2].map(() => Account.fromSecp256k1(generatePrivateKey())) as [
  Key,
  Key,
  Key,
]

step('Mia makes “Rent” with Tobi and Zara: any 2 of 3')
const made = await call<Shared>(`/wallets/${mia.address}/shared`, {
  name: 'Rent',
  your_name: 'Mia',
  threshold: 2,
  members: [
    { wallet: tobi.address, name: 'Tobi' },
    { wallet: zara.address, name: 'Zara' },
  ],
  ...(await signed(mia, 'shared-create', 'Rent')),
})
expect(made.status === 200, `make: ${JSON.stringify(made.body)}`)
ok(`${made.body.id}, ${made.body.status}`)
const unsigned = await call(`/wallets/${tobi.address}/shared`)
expect(unsigned.status === 401, `read without sign-in: ${unsigned.status}`)
const invites = await read<{ invites: Shared[] }>(tobi, `/wallets/${tobi.address}/shared`)
expect(invites.body.invites.length === 1, 'Tobi has no invite')
ok('Tobi sees his invite once signed in; nobody else can read it')

step('Tobi and Zara join with their own keys')
for (const [key, name] of [
  [tobi, 'Tobi'],
  [zara, 'Zara'],
] as const) {
  const joined = await call<Shared>(`/wallets/${key.address}/shared/${made.body.id}/join`, {
    ...(await signed(key, 'shared-join', made.body.id)),
  })
  expect(joined.status === 200, `${name} join: ${JSON.stringify(joined.body)}`)
}
const ready = await call<Shared>(`/wallets/${mia.address}/shared/${made.body.id}/join`, {
  ...(await signed(mia, 'shared-join', made.body.id)),
})
expect(ready.status === 409, 'Mia joined twice')
const list = await read<{ wallets: Shared[] }>(mia, `/wallets/${mia.address}/shared`)
const rent = list.body.wallets[0]
expect(rent?.status === 'ready' && rent.address, `not ready: ${JSON.stringify(list.body)}`)
const address = rent.address as Address
ok(`ready at ${address}`)

step('It takes test dollars at once')
await money.fund(address)
ok('funded')

const view = (await call<{ config: AccountConfig.Rpc }>(`/wallets/${address}/account`)).body
const config = AccountConfig.fromRpc(view.config)
const asAccount = (here: Key[]) =>
  Account.fromConfig({
    address: 'infer',
    owners: config.owners.map(({ owner, weight }) => ({
      owner: here.find((k) => k.address.toLowerCase() === owner.toLowerCase()) ?? owner,
      weight,
    })),
    threshold: config.threshold,
    salt: config.salt,
  } as never)
expect(asAccount([]).address.toLowerCase() === address.toLowerCase(), 'the derived address differs')

step(`Mia proposes $${money.usd('0.50')} to a stranger, approving on her device`)
const stranger = money.someone(Account.fromSecp256k1(generatePrivateKey()).address)
const half = money.units(500_000n)
const strangerHad = (
  await Actions.token.getBalance(publicClient as never, { account: stranger, token })
).amount
const nobody = asAccount([])
const request = await relayed(nobody).prepareTransactionRequest({
  account: nobody,
  calls: [Actions.token.transfer.call({ token, to: stranger, amount: half })],
  feePayer: true,
  nonceKey: BigInt(`0x${crypto.randomUUID().replaceAll('-', '')}`),
} as never)
const miaApproval = await relayed(nobody).signTransaction({
  ...(request as object),
  account: mia,
} as never)
const proposed = await call<{ id: string; ready: boolean }>(
  `/wallets/${mia.address}/shared/${address}/proposals`,
  {
    request: toStored(request),
    approval: miaApproval,
    note: 'Half of the deposit',
    ...(await signed(mia, 'shared-propose', address.toLowerCase())),
  },
)
expect(proposed.status === 200 && !proposed.body.ready, `propose: ${JSON.stringify(proposed.body)}`)
ok('proposed; one approval of two')

step('Tobi approves on his device: that’s two, and it goes')
const detail = await read<{
  proposals: { id: string; request: Record<string, unknown> }[]
}>(tobi, `/wallets/${tobi.address}/shared/${address}`)
const theirs = detail.body.proposals[0]
expect(theirs?.id === proposed.body.id, 'Tobi doesn’t see it')
const stored = fromStored(theirs.request) as object
const tobiApproval = await relayed(nobody).signTransaction({ ...stored, account: tobi } as never)
const answered = await call<{ ready: boolean; answers: { approval: Hex | null }[] }>(
  `/wallets/${tobi.address}/proposals/${theirs.id}/approve`,
  { approval: tobiApproval, ...(await signed(tobi, 'shared-approve', theirs.id)) },
)
expect(answered.body.ready, `not ready: ${JSON.stringify(answered.body)}`)
const signatures = answered.body.answers.map((a) => a.approval).filter(Boolean) as Hex[]
const receipt = await relayed(nobody).sendTransactionSync({
  ...stored,
  account: nobody,
  signatures,
} as never)
expect(receipt.status === 'success', 'the payment reverted')
ok(`sent: ${receipt.transactionHash}`)
const sent = await call<{ status: string }>(`/proposals/${theirs.id}/sent`, {
  tx_hash: receipt.transactionHash,
})
expect(sent.body.status === 'sent', `Ren didn’t mark it sent: ${JSON.stringify(sent.body)}`)
const { amount } = await Actions.token.getBalance(publicClient as never, {
  account: stranger,
  token,
})
expect(amount - strangerHad === half, `the stranger didn’t get $${money.usd('0.50')}`)
ok(`Ren read it on Tempo; the stranger has $${money.usd('0.50')} more`)

// Mainnet: what's left goes home, approved by Mia and Tobi as any payment from it is.
await money.sweep(address, async (to, amount) => {
  const sweep = await relayed(nobody).prepareTransactionRequest({
    account: nobody,
    calls: [Actions.token.transfer.call({ token, to, amount })],
    feePayer: true,
    nonceKey: BigInt(`0x${crypto.randomUUID().replaceAll('-', '')}`),
  } as never)
  const both = await Promise.all(
    [mia, tobi].map((key) =>
      relayed(nobody).signTransaction({ ...(sweep as object), account: key } as never),
    ),
  )
  const swept = await relayed(nobody).sendTransactionSync({
    ...(sweep as object),
    account: nobody,
    signatures: both,
  } as never)
  if (swept.status !== 'success') throw new Error(`reverted: ${swept.transactionHash}`)
})

console.log('\nAll shared wallet checks passed.')
process.exit(0)
