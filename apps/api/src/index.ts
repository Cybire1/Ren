import { serve } from '@hono/node-server'
import { runMigrations } from '@kova/db'
import { Hono } from 'hono'
import { logger } from 'hono/logger'
import { feePayerAddress, kit, network, onTempo } from './chain.js'
import { config, nuvionProblem } from './config.js'
import { errorHandler } from './errors.js'
import { sweep } from './kv.js'
import { accountRoutes } from './routes/account.js'
import { cardRoutes, cardTapRoutes } from './routes/cards.js'
import { catalogRoutes } from './routes/catalog.js'
import { checkoutRoutes } from './routes/checkout.js'
import { demoRoutes } from './routes/demo.js'
import { healthRoutes } from './routes/health.js'
import { insightRoutes } from './routes/insights.js'
import { intentRoutes } from './routes/intents.js'
import { keyRoutes } from './routes/keys.js'
import { mcpRoutes } from './routes/mcp.js'
import { moneyRoutes } from './routes/money.js'
import { mppRoutes } from './routes/mpp.js'
import { nairaRoutes } from './routes/naira.js'
import { orderRoutes } from './routes/orders.js'
import { payoutRoutes } from './routes/payouts.js'
import { rateRoutes } from './routes/rates.js'
import { reportRoutes } from './routes/reports.js'
import { sharedRoutes } from './routes/shared.js'
import { signerRoutes } from './routes/signers.js'
import { stallRoutes } from './routes/stalls.js'
import { terminalRoutes } from './routes/terminals.js'
import { travelRoutes } from './routes/travel.js'
import { ussdRoutes } from './routes/ussd.js'
import { walletRoutes } from './routes/wallet.js'
import { webhookRoutes } from './routes/webhooks.js'
import { startDemo } from './services/demo.js'
import {
  autoTopUps,
  creditTopups,
  dollarCardLive,
  settleWithdrawals,
} from './services/dollar-card.js'
import { expireStaleIntents } from './services/intents.js'
import { checkPayingCashOuts, retryPayIns } from './services/naira.js'
import { payoutsLive, settlePayouts } from './services/payouts.js'
import { rateBook } from './services/rates.js'
import { expireTrips } from './services/travel.js'
import { relayHandler, relayPath } from './tempo/relay.js'
import { startWatcher } from './workers/watcher.js'
import { startWebhookWorker } from './workers/webhooks.js'

export const app = new Hono()
app.use(logger())
app.onError(errorHandler)
app.notFound((c) => c.json({ error: { code: 'not_found', message: 'No such endpoint' } }, 404))

app.route('/health', healthRoutes)
// Ren's MCP server: AI agents pay with the key their owner gave them (routes/mcp.ts).
app.route('/', mcpRoutes)
app.route('/v1/checkout', checkoutRoutes)
app.route('/v1/payment_intents', intentRoutes)
app.route('/v1/terminals', terminalRoutes)
app.route('/v1/card_taps', cardTapRoutes)
app.route('/v1', accountRoutes)
app.route('/v1', catalogRoutes)
app.route('/v1', stallRoutes)
app.route('/v1', orderRoutes)
app.route('/v1', travelRoutes)
app.route('/v1', insightRoutes)
// Public: wallets are addresses and prove themselves by signing. Mounted before any router whose
// middleware covers all of /v1 (reports asks for an API key).
app.route('/v1', walletRoutes)
app.route('/v1', ussdRoutes)
app.route('/v1', keyRoutes)
app.route('/v1', signerRoutes)
app.route('/v1', sharedRoutes)
app.route('/v1', nairaRoutes)
// The dollar card and cash-outs abroad, through Nuvion (off without its key, and on a test network
// with anything but its sandbox).
app.route('/v1', moneyRoutes)
app.route('/v1', payoutRoutes)
app.route('/v1', mppRoutes)
app.route('/v1', cardRoutes)
app.route('/v1', demoRoutes)
app.route('/v1', rateRoutes)
app.route('/v1', webhookRoutes)
app.route('/v1', reportRoutes)

// Tempo: the RPC endpoint with Kova's fee payer. Apps, the web wallet and terminals point their
// wallet transport here (viem's withRelay), so nobody needs a gas token.
const relay = onTempo ? relayHandler : undefined
if (relay)
  app.all(relayPath, async (c) => {
    const started = performance.now()
    const raw = c.req.raw.clone()
    const response = await relay.fetch(c.req.raw)
    if (process.env.KOVA_TRACE_RELAY) {
      const body = (await raw.json().catch(() => ({}))) as { method?: string }
      console.log(`[relay] ${body.method} ${(performance.now() - started).toFixed(0)}ms`)
    }
    return response
  })

if (process.argv[1]?.endsWith('index.ts') || process.argv[1]?.endsWith('index.js')) {
  await runMigrations(config.DATABASE_URL)

  // The watcher settles charges paid by any route and indexes transfers for wallets.
  void startWatcher().catch((error) => console.error('[watcher] failed to start', error))
  startWebhookWorker()
  // The App Review demo account stays stocked (testnet, and only where it is configured).
  startDemo()
  // Charges nobody paid close when their code expires, so "waiting" means someone could still pay.
  const expire = () => {
    void expireStaleIntents().catch((error) => console.error('[expiry]', error))
    void expireTrips().catch((error) => console.error('[expiry] trips', error))
    void checkPayingCashOuts().catch((error) => console.error('[naira] cash-outs', error))
    void retryPayIns().catch((error) => console.error('[naira] pay-ins', error))
    void settlePayouts().catch((error) => console.error('[payouts]', error))
    void creditTopups().catch((error) => console.error('[dollar-card] top-ups', error))
    void settleWithdrawals().catch((error) => console.error('[dollar-card] withdrawals', error))
    void autoTopUps().catch((error) => console.error('[dollar-card] auto top-ups', error))
  }
  expire()
  setInterval(expire, 30_000)
  // Expired claims and old sponsorships leave Postgres every few minutes (kv.ts).
  setInterval(() => void sweep().catch((error) => console.error('[kv] sweep', error)), 10 * 60_000)
  // Rates change every 15 minutes at most; keep Kova Travel's copy fresh without waiting for a request.
  void rateBook()
  setInterval(() => void rateBook(), 5 * 60_000)

  // A Nuvion key that mustn't be used here (a live one on a test network) switches nothing on: say
  // so once, loudly, rather than leave someone wondering why the card is off.
  const nuvion = config.NUVION_API_KEY ? nuvionProblem() : null
  if (nuvion) console.error(`[nuvion] the dollar card and cash-outs abroad stay off: ${nuvion}`)
  else if (config.NUVION_API_KEY)
    console.log(
      `[nuvion] dollar card ${dollarCardLive() ? 'on' : 'off'}, cash-outs abroad ${payoutsLive() ? 'on' : 'off'}`,
    )

  serve({ fetch: app.fetch, port: config.PORT }, (info) => {
    console.log(
      `kova api on :${info.port} (${network.name}, chain ${network.chainId}, ${kit.id})` +
        (feePayerAddress ? ` fee payer ${feePayerAddress}` : ' WITHOUT a fee payer'),
    )
  })
}
