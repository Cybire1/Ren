import { randomBytes } from 'node:crypto'
import { runMigrations, schema, uuidv7 } from '@kova/db'
import { walletSignInMessage } from '@kova/tempo'
import { Hono } from 'hono'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { beforeAll, describe, expect, it } from 'vitest'
import { config } from '../src/config.js'
import { db } from '../src/db.js'
import { errorHandler } from '../src/errors.js'
import { payoutRoutes } from '../src/routes/payouts.js'
import { sharedRoutes } from '../src/routes/shared.js'
import { requireWallet, signInWallet } from '../src/services/wallet-auth.js'

/**
 * A wallet's saved bank accounts, cash-outs and shared wallets are read only with that wallet's
 * sign-in (services/wallet-auth.ts): an address alone shows nothing, and neither does another
 * wallet's token. A real database (DATABASE_URL); nothing touches Tempo or a bank.
 */
beforeAll(async () => {
  await runMigrations(config.DATABASE_URL)
})

const api = new Hono().onError(errorHandler).route('/v1', payoutRoutes).route('/v1', sharedRoutes)

async function signedIn() {
  const account = privateKeyToAccount(generatePrivateKey())
  const message = walletSignInMessage({
    address: account.address,
    issuedAt: new Date().toISOString(),
    nonce: randomBytes(16).toString('hex'),
  })
  const signature = await account.signMessage({ message })
  const { token, view } = await signInWallet({ address: account.address, message, signature })
  return { address: account.address, token, view: view.token, viewEnds: view.expiresAt }
}

const read = (path: string, token?: string) =>
  api.request(`/v1${path}`, token ? { headers: { authorization: `Bearer ${token}` } } : {})

describe('a wallet’s own reads', () => {
  it('need its sign-in, and refuse another wallet’s', async () => {
    const mia = await signedIn()
    const tobi = await signedIn()
    const paths = [
      `/wallets/${mia.address}/payout-recipients`,
      `/wallets/${mia.address}/payouts`,
      `/wallets/${mia.address}/shared`,
      `/wallets/${mia.address}/shared/${tobi.address}`,
    ]
    for (const path of paths) {
      expect((await read(path)).status, path).toBe(401)
      expect((await read(path, tobi.token)).status, path).toBe(403)
    }
    const shared = await read(`/wallets/${mia.address}/shared`, mia.token)
    expect(shared.status).toBe(200)
    expect(await shared.json()).toMatchObject({ wallets: [], invites: [] })
    const accounts = await read(`/wallets/${mia.address}/payout-recipients`, mia.token)
    expect(accounts.status).toBe(200)
    expect(await accounts.json()).toMatchObject({ data: [] })
  })

  it('include one cash-out by its id, which is public: it is its transfer’s memo', async () => {
    const mia = await signedIn()
    const tobi = await signedIn()
    const id = uuidv7()
    await db.insert(schema.payouts).values({
      id,
      network: config.KOVA_NETWORK,
      wallet: mia.address.toLowerCase(),
      recipientId: uuidv7(),
      amount: 5_000_000n,
      currency: 'KES',
      amountTo: 64_000n,
      rate: '128',
      expiresAt: new Date(Date.now() + 120_000),
    })
    expect((await read(`/payouts/${id}`)).status).toBe(401)
    expect((await read(`/payouts/${id}`, tobi.token)).status).toBe(403)
    const own = await read(`/payouts/${id}`, mia.token)
    expect(own.status).toBe(200)
    expect(await own.json()).toMatchObject({ id, currency: 'KES' })
  })
})

describe('the view token from the same sign-in', () => {
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` })
  // A route that only reads (who can spend), and one that changes something (freeze a key).
  const reads = new Hono()
    .onError(errorHandler)
    .get('/:address', (c) => c.json({ wallet: requireWallet(c, c.req.param('address'), 'read') }))
  const changes = new Hono()
    .onError(errorHandler)
    .post('/:address', (c) => c.json({ wallet: requireWallet(c, c.req.param('address')) }))

  it('reads its own wallet for thirty days, and nothing more', async () => {
    const mia = await signedIn()
    const tobi = await signedIn()
    expect(mia.viewEnds.getTime() - Date.now()).toBeGreaterThan(29 * 86_400_000)

    const own = await reads.request(`/${mia.address}`, { headers: bearer(mia.view) })
    expect(own.status).toBe(200)
    expect(await own.json()).toMatchObject({ wallet: mia.address })
    expect((await reads.request(`/${mia.address}`, { headers: bearer(tobi.view) })).status).toBe(
      403,
    )
    // It changes nothing, and the other private reads still need the sign-in itself.
    expect(
      (await changes.request(`/${mia.address}`, { method: 'POST', headers: bearer(mia.view) }))
        .status,
    ).toBe(401)
    expect((await read(`/wallets/${mia.address}/shared`, mia.view)).status).toBe(401)
    expect((await read(`/wallets/${mia.address}/payouts`, mia.view)).status).toBe(401)
  })

  it('can’t be made from the sign-in by renaming it, or the other way round', async () => {
    const mia = await signedIn()
    const [, wallet, ends, sig] = mia.token.split('.')
    const asView = `rv.${wallet}.${ends}.${sig}`
    expect((await reads.request(`/${mia.address}`, { headers: bearer(asView) })).status).toBe(401)
    const [, viewWallet, viewEnds, viewSig] = mia.view.split('.')
    const asSignIn = `rw.${viewWallet}.${viewEnds}.${viewSig}`
    expect(
      (await changes.request(`/${mia.address}`, { method: 'POST', headers: bearer(asSignIn) }))
        .status,
    ).toBe(401)
    // The sign-in itself still opens both.
    expect((await reads.request(`/${mia.address}`, { headers: bearer(mia.token) })).status).toBe(
      200,
    )
  })
})
