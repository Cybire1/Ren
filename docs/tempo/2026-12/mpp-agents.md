# Tempo for agents: MPP, x402, Tempo CLI, Tempo MCP, partners, and where Ren stands

Researched 2026-12-17. Sources: local copies of the Tempo docs (cited as `tempo.com/docs/<path>`),
the `tempoxyz/mpp-specs`, `tempoxyz/mpp` and other GitHub repos (read with `gh api`), npm/PyPI/crates
registries, the live catalog at `https://mpp.dev/api/services`, and Ren's code in
`/Users/cyber/kova-tempo` (read only). Raw working notes: `_raw-mpp.md` in this folder.

Conventions: amounts are TIP-20 base units, 6 decimals (`10000` = $0.01). Tempo mainnet chain ID
4217; testnet ("Moderato") 42431. OUSD `0x20c0000000000000000000006a37DA5C996874BE` (same address
on both networks), USDC.e `0x20c000000000000000000000b9537d11c60e8b50` (mainnet), pathUSD
`0x20c0000000000000000000000000000000000000`, USDT0 `0x20c00000000000000000000014f22ca97301eb73`.

---

## 0. The short version

- **MPP is Tempo's flagship agent bet.** An HTTP auth scheme called `Payment`, co-written with Stripe,
  submitted to the IETF (`draft-ryan-httpauth-payment`), payment-method agnostic, "chain-agnostic.
  Tempo is where it runs best" (`tempo.com/docs/agents/machine-payments`).
- **Three intents on Tempo:** `charge` (one payment), `session` (a payment channel with off-chain
  vouchers; Tempo's *recommended* type), `subscription` (a server-held access key with a periodic
  limit). Sessions are what Anthropic, OpenAI, OpenRouter, Dune and Tempo RPC use in the directory.
- **Access keys are the agent spending primitive**: per-token limits, periods, expiry, call scopes,
  recipient lists, enforced by the Account Keychain precompile "so prompt injection cannot overspend"
  (`tempo.com/docs/agents/machine-payments/spend-controls`). This is Ren's moat, and Tempo now ships
  it in its own CLI (`tempo wallet keys create claude --limit 5:USDC.e/1d`).
- **Tempo dogfoods MPP**: the Tempo API returns a 402 MPP session challenge instead of 429 once a
  key is over quota; Foundry 1.8.5 pays a paid RPC natively.
- **The directory is USDC.e-denominated.** Of 139 Tempo-method services, 138 accept USDC.e and only
  26 accept OUSD. A Ren agent key is single-token (OUSD by default) and refuses other currencies,
  so it can pay about 19% of the directory today.
- **Ren is on mppx 0.21.4 (2026-11-23); latest is 0.23.5 (2026-12-16)**, about 40 releases later.
  Ren implements charge only, on both server and client.

---

## 1. MPP end to end

### 1.1 Who, where, what versions

- Spec repo: `github.com/tempoxyz/mpp-specs` (98 stars, pushed 2026-12-14, specs CC0). Rendered at
  `https://paymentauth.org/`; IETF draft `https://datatracker.ietf.org/doc/draft-ryan-httpauth-payment/`.
  Core authors: Brendan Ryan, Jake Moxey, Tom Meagher (Tempo Labs), Jeff Weinstein, Steve Kaliski
  (Stripe). Docs and service directory: `github.com/tempoxyz/mpp` -> `mpp.dev`.
- Architecture: Core (`draft-httpauth-payment-01`) + Intents (`charge-00`, `subscription-00`; a
  generic `session` intent is open as PR #394) + Methods + Extensions (`discovery-01`,
  `transports/mcp-00`).
- Methods with specs: card (charge); evm (charge, session); hedera (charge, session); lightning
  (charge, session); nearintents (charge-01, session); solana (charge, session, subscription);
  stellar (charge); stripe (charge, subscription); **tempo (charge, session, subscription)**; usdc
  (charge); xrpl (charge, session).
- Open spec PRs (2026-12-17): #436 Nano charge, #424 TLA+ formal models, #412 nearintents session
  v2, #409 404/410 handling, #408 tempo-session configurable-account voucher signers (TIP-1166),
  #399 session gaps found by formal verification, #394 session intent, #389 attestation extension
  (charge requires attestations before settlement), #355 solana tx versions, #312 generic SPT.
  Recently merged: #403 attribution memo required for push charges (2026-11-24), #404 composing
  Payment with other auth (2026-11-11), #429 stripe livemode, #414 tagged requirements.
- SDKs (versions on 2026-12-17):

| SDK | Package | Latest |
|---|---|---|
| TypeScript | `mppx` (wevm/mppx, 197 stars) | **0.23.5** (2026-12-16) |
| Python | `pympp` (tempoxyz) | 0.32.2 |
| Rust | crate `mpp` (tempoxyz/mpp-rs) | 0.26.1 (2026-12-16) |
| Go | tempoxyz/mpp-go | v0.13.9 |
| Ruby | stripe/mpp-rb | (Stripe-maintained) |

### 1.2 The wire protocol (core spec)

1. Client requests a resource. Server answers **402** with one or more
   `WWW-Authenticate: Payment id="…", realm="…", method="tempo", intent="charge", request="<base64url JCS JSON>"`.
   Optional params: `digest` (RFC 9530 body digest), `expires` (RFC 3339), `description`,
   `header="Payment-Authorization"`, `opaque` (flat string map). Several challenges in one 402 =
   the client chooses (method/intent negotiation).
2. Challenge IDs are stateless: HMAC-SHA256 over `realm|method|intent|request|expires|digest|[header|]opaque`
   with the server's secret (`MPP_SECRET_KEY`, at least 32 bytes). Every instance must share it;
   rotating it or changing `realm` makes retries loop back to 402
   (`tempo.com/docs/agents/machine-payments/test-your-integration`).
3. Client retries with `Authorization: Payment <base64url JSON {challenge, source, payload}>`.
   `source` is RECOMMENDED, a DID naming the payer key. If the request already uses
   `Authorization` for app auth, the server sets `requiresAuth: true` and the credential moves to
   `Payment-Authorization`.
4. Server verifies, serves 200 with `Payment-Receipt: <base64url {status:"success", method, timestamp, reference}>`.
   A receipt is never sent on an error. For a Tempo charge `reference` is the tx hash; for a
   session it is the channel ID; for a zero-amount proof it is the challenge ID.
5. Clients may send `Accept-Payment: tempo/charge, tempo/session, stripe/charge;q=0.5` up front.
- Status codes: no credential -> 402; malformed -> 402 `malformed-credential`; unknown/used
  challenge -> 402 `invalid-challenge`; expired -> 402 `payment-expired`; bad proof -> 402
  `verification-failed`; valid payment but policy denies -> 403; resource gone -> 404/410 without
  consuming the payment.
- Problem types (RFC 9457) under `https://paymentauth.org/problems/`: `payment-required`,
  `payment-insufficient`, `payment-expired`, `verification-failed`, `method-unsupported` (400),
  `malformed-credential`, `invalid-challenge`, `bad-request` (400), `invalid-payload`,
  `internal-payment-error` (500), `payment-action-required`; mppx 0.22.4 adds `access-denied` (403
  from identity checks).

### 1.3 Tempo `charge` (`draft-tempo-charge-00`; `tempo.com/docs/agents/machine-payments/how-it-works`)

- `request`: `amount` (base-unit string), `currency` (TIP-20), `recipient`, `description?`,
  `externalId?`, `methodDetails: {chainId, feePayer, memo (bytes32), splits[], supportedModes: ['pull','push']}`.
- Payload types:
  - `transaction` (**pull**, the default): client signs a Tempo tx, server broadcasts; server may
    co-sign as fee payer so the client needs no gas token.
  - `hash` (**push**): client broadcasts itself, sends the hash. Zones use push with a `zone` payload.
  - `proof` (amount `"0"`): an EIP-712 signature over the challenge, `source` MUST be
    `did:pkh:eip155:<chainId>:<address>`. **Zero-dollar auth**: free proof of key ownership.
    Realm must be the public hostname. Reusable until expiry unless a `store` makes it single-use
    (`mpp.dev/guides/payer-identity`).
- **Challenge-bound attribution memo** (32 bytes in `transferWithMemo`): `0xef1ed712`
  (keccak256("mpp")[0..4]) | version `0x01` | keccak256(realm)[0..10] | keccak256(clientId)[0..10]
  or zeros | keccak256(challengeId)[0..7]. `Attribution.encode/decode/verifyChallengeBinding/verifyServer`
  in `mppx/tempo`. Required for push charges since spec PR #403; mppx 0.22.4 requires it on every
  non-co-signed transaction credential. Clients set a **client ID** so their volume is visible on
  chain (openclaw-mpp stamps `openclaw-mpp`).
- **Splits** are `methodDetails.splits` (not an intent): `[{amount, recipient, memo?}]`, at least
  one, at most 10 (enforced from mppx 0.22.6), primary recipient gets the non-zero remainder, all
  in one atomic tx, works with fee sponsorship. Use cases named: marketplace platform fee,
  referral bounty, revenue share (`mpp.dev/guides/split-payments`). Clients should pass
  `expectedRecipients` covering every split. Zone charges disallow splits.
- Replay: servers store used tx hashes / challenge IDs (`store`). In production mppx **throws at
  construction without a store** (NODE_ENV=production, or on Vercel, AWS Lambda, Netlify, Fly.io,
  Cloud Run, Render, Railway, Heroku, Deno Deploy, Cloudflare Workers). Stores: `Store.postgres`,
  `redis`, `upstash`, `durableObject`, `d1`, `sqlite`, `sql({dialect, query})`.
- Cost: a transfer is $0.00003 to $0.0006 (`tempo.com/docs/agents/machine-payments/choose-a-payment-type`).
- Server defaults: currencies OUSD then USDC.e on mainnet, OUSD then pathUSD on testnet;
  `allowedFeeTokens` default pathUSD + USDC.e (mainnet); `sponsorBudget.maxInFlightReservations`
  default 100 plus `maxInFlightTotalFee`.

### 1.4 Tempo `session` (`draft-tempo-session-00`; `.../machine-payments/sessions`)

- A payment channel in the **TIP20ChannelReserve precompile `0x4D50500000000000000000000000000000000000`**.
  Functions: `open(payee, operator, token, uint96 deposit, salt, authorizedSigner)`, `topUp`,
  `close(descriptor, cumulativeAmount, captureAmount, sig)`, `requestClose`, `withdraw`.
- Client deposits once, then signs off-chain **vouchers** (EIP-712 `{channelId, cumulativeAmount}`;
  domain "TIP20 Channel Reserve" version "1" in protocol v2, "Tempo Stream Channel" in legacy v1;
  `cumulativeAmount` uint96 in v2). Server settles periodically or at close. Example from the docs:
  $5 deposit, $0.002/request, 75 requests -> $0.15 settled, $4.85 back.
- `request`: `amount` per unit, `unitType` (`llm_token`, `byte`, `request`), `suggestedDeposit`,
  `currency`, `recipient`, `methodDetails: {escrowContract (REQUIRED), channelId?, minVoucherDelta?,
  chainId (default 4217), operator?, sessionProtocol ("v2" SHOULD), sessionSnapshot?}`.
  Payload actions: `open`, `topUp`, `voucher`, `close`.
- Costs: open $0.00018 floor, $0.000037 with storage credit; close $0.000049. Upgrades behind it:
  T5 TIP-1034 precompile escrow (open -72%, close -26%), TIP-1035 implicit approvals, TIP-1045
  payment blockspace; T7 TIP-1066 storage credit, TIP-1067 base-fee cap; T12 closed-loop sessions
  (TIP-403).
- Unclaimed deposit is a built-in refund: `requestClose` -> **900 s grace** -> `withdraw`.
  `tempo.session.superviseCloses()` reports closed/settled/unrecovered.
- Server: `tempo.session({account, currencies, settlementSchedule: {amount, intervalMs}, sse, store, feePayer})`;
  route `mppx.session({amount, suggestedDeposit, unitType})`; SSE streams call `stream.charge()` and
  emit `payment-need-voucher`. `sponsorshipLimit`: docs say 5 sponsored opens + 5 top-ups per payer
  per UTC day; mppx 0.22.11 changelog sets `perDay` default 10 (conflict, trust the code).
- Client: `tempo.session.manager({account, maxDeposit})` -> `session.fetch`, `session.sse`,
  `topUp`, `close` (close = POST to the same URL). `maxDeposit` caps one channel; "use an
  access-key limit to cap spend across channels and processes" (`mpp.dev/guides/managing-agent-spend`).
  Explicit closes bypass price/recipient policy so a client can always reclaim funds.
- Limits: sessions are public-account only (not Zones). **T14**: a configurable account cannot
  sign vouchers and needs a single-key `authorizedSigner`; **T15 (planned January 2027)** brings
  TIP-1166 configurable-account voucher signers natively (spec PR #408). The authorizedSigner is a
  hot delegation: if compromised it can drain that channel's deposit.
- Templates: `npx gitpick wevm/mppx/examples/session` (plus top-up, sse, multi-fetch, ws variants).

### 1.5 Tempo `subscription` (`draft-tempo-subscription-00`; `.../machine-payments/subscriptions`)

- Built on TIP-1011 periodic limits (live since T3). The buyer signs one key authorization granting
  a **server-controlled access key** with a periodic limit, call scope and expiry; the keychain
  precompile enforces it; the server pulls each period.
- `request`: `amount`, `currency`, `periodUnit` `day|week` (**month is rejected**: TIP-1011 periods
  are fixed seconds), `periodCount`, `subscriptionExpires` (REQUIRED), `recipient`,
  `methodDetails.accessKey: {accessKeyAddress, keyType: p256|secp256k1|webAuthn}`; payload
  `keyAuthorization`. (Spec typo: default chainId 42431 labelled "Tempo mainnet".)
- Server: `tempo.subscription({account, amount:'5.00', periodCount:'1', periodUnit:'day', subscriptionExpires, resolve({source}) -> {key}, store, feePayer: true})`;
  renew with `tempo.renewSubscription({store, subscriptionId})` on a cron; cancel by `canceledAt`;
  buyer revokes with `Actions.accessKey.revokeSync`.

### 1.6 MPP over MCP (`draft-payment-transport-mcp-00`; `.../machine-payments/charge-for-mcp-tools`)

- An unpaid paid tool returns JSON-RPC error **-32042** with `data.challenges`; the credential goes
  in `params._meta`, the receipt comes back in `result._meta`.
- Capability advertisement: `InitializeResult.capabilities.experimental.payment.methods = {tempo: {intents: ["charge"]}}`
  (protocolVersion 2025-11-25); clients advertise the same in `InitializeRequest`.
- Server: `Transport.mcpSdk()`; set `realm` explicitly (stdio has no origin); keep discovery tools free.
- Client: `McpClient.wrap(client, {methods: [tempo({account, allowedChainIds, currencies, decimals: 6, maxAmount: '0.05'})], trustedTempoProofRealms})`
  from `mppx/mcp/client`; mppx 0.22.27 adds an `onChallenge` hook to it.
- WebMCP (in-page browser tools) instead pays over HTTP headers (`mpp.dev/guides/webmcp-payments`).

### 1.7 Discovery (`draft-payment-discovery-01`; `.../make-your-service-discoverable`)

- `GET /openapi.json` (OpenAPI 3.1): root `x-service-info {categories (<=5 of communication, compute,
  data, developer-tools, media, search, social, storage, travel), docs: {homepage, apiReference, llms}}`;
  per paid operation `x-payment-info.offers[] {amount, currency, description, intent, method}` and
  a declared `402` response. Plus `/llms.txt` (text/plain).
- mppx: `discovery(app, mppx, {auto: true})` for hono/express/nextjs/elysia; `generate()` from
  `mppx/discovery`; CLI `npx mppx@latest discover validate <url>` and `discover generate`.
- Listings: PR to `tempoxyz/mpp` (template `.github/PULL_REQUEST_TEMPLATE/service.md`), public JSON
  `https://mpp.dev/api/services`, read-only **Services MCP `https://mpp.dev/mcp/services`**,
  **MPPScan `https://www.mppscan.com/register`**, and `tempo wallet services search <text>`.
- End-to-end checker: `npx mppx@latest validate https://<domain>` (funds an ephemeral testnet
  wallet, checks /openapi.json and /llms.txt, pays each endpoint, verifies receipts); `mppx inspect
  <url>` since 0.22.16.

### 1.8 MPP vs x402, and Tempo's x402 facilitator

- x402 v2 (spec `github.com/x402-foundation/x402`, `specs/x402-specification-v2.md`): headers
  `PAYMENT-REQUIRED`, `PAYMENT-SIGNATURE`, `PAYMENT-RESPONSE`; schemes `exact`, `upto`,
  `auth-capture`, `batch-settlement`; transports HTTP, MCP, A2A. MPP: method-agnostic (Tempo
  stablecoins, EVM tokens, cards via Stripe), transports HTTP and MCP, adds sessions and
  subscriptions, receipts are `Payment-Receipt` vs x402 `SettlementResponse`
  (`.../machine-payments/mpp-vs-x402`).
- One server can answer both: `mppx.compose([mppx.tempo.session, {...}], [mppx.evm.charge, {...}])`
  with `evm.charge({currency, recipient, x402: {facilitator, routeBinding: 'resource'}})`. Clients:
  `npx mppx@latest <url> --protocol auto|mpp|x402`. Adding `evm.charge` to a client lets mppx pay
  x402 `exact` endpoints too.
- **Tempo x402 Facilitator** (`https://api.tempo.xyz/v1/x402`): buyers pay **USDC on Base**
  (`eip155:8453`, `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, `exact` via EIP-3009 or Permit2),
  seller is paid **OUSD on Tempo mainnet**. `GET /v1/x402/supported` (public; gives the Base deposit
  `payTo`), `POST /verify`, `POST /settle` (need `mpp:write`). Settle returns the Base hash plus
  `extensions.tempoSettlement {status: 'pending', payoutId: 'x402pay_…'}`; poll
  `GET /v1/x402/payouts/{payoutId}` (pending/submitted/confirmed/failed). Per-route payout for
  marketplaces: `tempo.route({price: '$0.10', payoutAddress})`. Payout binding
  `extra.tempoSettlementBinding: 'nonce-v1'` signs the payout address into the EIP-3009 nonce
  (unbound -> `unbound_tempo_settlement`; `tempoX402({binding: false})` from mppx 0.23.3 to accept
  plain `@x402/fetch`). No registration, no minimum. Testnet via sandbox key on Base Sepolia.
- Facilitator error codes: `payto_not_deposit_address`, `missing_tempo_settlement`,
  `amount_above_maximum`, `settlement_pending`, HTTP 429 with Retry-After.

### 1.9 Relay (Tempo API) and fee sponsorship (`.../machine-payments/relay`, `tempo.com/docs/api/mpp`)

- `POST https://api.tempo.xyz/v1/mpp/validate` (no state change) and `/v1/mpp/broadcast`
  (`{success: true, receipt}`), scope `mpp:write` (+ `zone:write` for Zones). Auth `tempo-api-key:`
  header or `Authorization: Bearer tempo:sk:…`. `Idempotency-Key` scoped to key + credential;
  413 over 1 MiB; 504 after a 60 s deadline. **Charge intent only.**
- Five jobs: validation; **address screening** (mainnet: every participant, up to 32 parties,
  cached 24 h, fails closed; testnet `?screening=allow|reject|unavailable`); managed fee
  sponsorship (mainnet needs a production key with active billing, a verified 6-decimal USD fee
  token, org spend limits, **$1.00 default per-tx fee cap**); pull and push finalization;
  single-use + Zone support.
- Client side in mppx: `tempo.charge({relay: {apiKey, apiBaseUrl}, supportedModes: ['pull']})`, no
  store needed. Relay error codes: `already_used`, `broadcast_failed`, `expired` (leave at least 15 s
  of validity for sponsored pull), `insufficient_funds`, `invalid_payment`, `policy_denied`,
  `screen_rejected`, `simulation_failed`, `temporarily_unavailable` (retry the same credential),
  `unsupported`, `unknown`. Relay and facilitator answer HTTP 200 even on failure: read
  `success` / `isValid` (`.../machine-payments/errors`).
- Keys: sandbox `tempo_sandbox:sk:…` (testnet only), production `tempo:sk:…` (both).

### 1.10 Identity (`.../machine-payments/agent-identity`, `mpp.dev/extensions/identity`)

- Route option `identity: [verifier, …]` (request checks, before the challenge) or
  `identity: {request, payment}` (payer check before settlement). Since mppx 0.16.0 the old
  `attestation` option is gone; TAP and Web Bot Auth live in `mppx/extensions/identity/*`.
- Providers: **Tempo ID** ("Tempo's identity and compliance service"; `TempoId.Server.create`,
  `TempoId.Client.prover`, `paymentCheck` requires `clear` compliance status; issuer serves
  `POST /tempo-id/attest` + `/.well-known/jwks.json`, EdDSA attestations of type `tempo-id`/`email`,
  3,600 s); **Link** (Stripe agent identity tokens, verified-email claims, `@stripe/agent-identity`
  >= 0.3.0); **World ID** (a verified human behind the agent); **Poppy** (Personal Agent Protocol
  1.0 sessions); **x401** (W3C Digital Credential bound to the challenge); **Persona** (KYC);
  **ERC-8004** registered agents; **agent signatures** (Web Bot Auth, Visa TAP, RFC 9421 HTTP message
  signatures); **Email OTP**; **payer identity** / zero-dollar proof; **SIWX** (`Siwx.prover`, 0.22.8).
- Private Zone payments hide the payer (hashed sender tag) so `paymentCheck` rejects them; pair with
  Tempo ID attestations instead.

### 1.11 Hooks, events, refunds, payment links

- Hooks decide (`onChallenge`), events observe (`mppx.on('payment.success' | 'payment.failed' | 'settlement.success' | 'settlement.failed')`, among others).
  Per-method `onPaymentSuccess`
  and `onX` shortcuts are deprecated (0.22.24); settlement events need 0.23.0
  (`mpp.dev/extensions/payment-hooks`).
- Refunds: none in protocol for charges (send funds back to the *verified* payer, never the parsed
  `source`); sessions refund unclaimed deposit by design (`mpp.dev/extensions/refunds`).
- Payment links: `Mppx.create({html: true})` turns any paid endpoint into a hosted pay page with
  "Continue with Tempo"; programmatic clients still get 402 (`mpp.dev/guides/payment-links`).

### 1.12 Client-side spend controls in mppx

- Per method: `allowedChainIds`, `currencies`, `decimals`, `expectedRecipients`, `feeToken`,
  `maxAmount` (per charge or per session unit; `maxAtomicAmount` for raw units), `maxDeposit`.
- Global: `maxPayment`, `authorize: Budget.create({total: {currency: 'USD', value: '5'}})`
  (`budget.remaining()`), `funders`, `tokens`, `maxPaymentRetries`. Charge challenges only.
- `autoSwap` on Tempo charges: swaps only the missing balance on the stablecoin DEX
  (`0xdec0000000000000000000000000000000000000`); `autoSwap.fallback: false` makes `tokenIn` an
  allowlist; default order OUSD -> USDC.e -> pathUSD since 0.22.13. The DEX input counts against
  the access key's spending limit.
- Two-step approval: `mppx.prepareRequest(url, init)` then `payment.pay()`;
  `Challenge.isSamePayment(approved, next)` (0.22.5) checks a re-fetched challenge still matches
  what the human approved.
- **MACH** ("machine token", "machineUSD"): a Tempo dollar for machine payments, bought at
  `wallet.tempo.xyz/agent#mach`; `tempo request --mach`, `tempo wallet fund --mach`,
  `tempo wallet login --scope dex|mach`, mppx `machineTokenEnabled`, receipts carry the funding
  route. The docs never explain MACH beyond these flags; treat as early.

### 1.13 Production checklist (`.../machine-payments/go-to-production`)

1. Mainnet chain 4217; remove `testnet: true`; mainnet currencies (OUSD, USDC.e).
2. One shared `MPP_SECRET_KEY` (rotation via multiple keys from 0.22.4) and a stable `realm` =
   the public hostname (`MPP_REALM`).
3. A shared store (mppx throws without one in production).
4. Fee sponsorship budget (`sponsorBudget`, `allowedFeeTokens`) or the Tempo relay
   (`relay: {apiKey}`, stateless, mainnet screening that fails closed).
5. Bind request bodies: `digest: true` / `BodyDigest.compute()` for POST/PUT; `scope` per route.
6. Sessions: run `superviseCloses` inside the 900 s window.
7. Monitoring with `mppx.on(...)` events.
8. Publish `/openapi.json` with `x-payment-info`, `/llms.txt`; run `npx mppx@latest validate`;
   register in the directory.
9. `requireHttps` / `MPP_REQUIRE_HTTPS` (0.22.4/0.22.17).

### 1.14 Client error names worth mapping (`.../machine-payments/errors`)

Chain ID mismatch; "Tempo charge amount exceeds maxAmount"; "Tempo charge currency is not allowed";
`InsufficientBalanceError` (now with a `fundingUrl` to buy MACH on mainnet); `SpendingLimitExceededError`;
`PaymentExpiredError`; `CredentialReplayedError` (403); `PaymentOutcomeUnknownError` /
`BroadcastOutcomeUnknownError`; `ZoneSettlementPendingError` (`settlementTimeoutMs` 60000);
`ChannelNotFoundError`, `ChannelClosedError` (410), `AmountExceedsDepositError`; CLI
`E_NOT_AUTHENTICATED`, `E_PAYMENT_OUTCOME_UNKNOWN`, `KEYCHAIN_UNAVAILABLE`. mppx 0.23.1 gives every
error a stable `code` (`MppxError`, `Errors.code`); 0.23.4 explains each rejected challenge in
"No method found".

### 1.15 Tempo dogfoods MPP

- **Tempo API rate limits** (`tempo.com/docs/api/rate-limits`): anonymous 20 requests/IP/60 s,
  production key 10,000/scope/60 s; over quota most reads return **402** with
  `WWW-Authenticate: Payment … realm="tempo-api", method="tempo", intent="session"`, $0.0001 per
  request, suggested deposit $0.01. `GET /v1/indexer/query` has no anonymous quota: every anonymous
  call pays. Typed client: npm `tapimo`.
- **Foundry v1.8.5** has native MPP in cast/forge/anvil/chisel, paying the paid RPC
  `https://rpc.mpp.tempo.xyz` (mainnet) from the access key in `~/.tempo/wallet/store.json`; default
  deposit fallback 20,000 base units; `cast tempo login` (`tempo.com/docs/sdk/foundry/mpp`).
- Tempo RPC in the directory: $0.001/call, batches up to 100.

---

## 2. What Tempo is pushing for agents

### 2.1 Product surface

| Thing | What it is | Source |
|---|---|---|
| Tempo Wallet + access keys | `wallet.tempo.xyz` (mainnet by default), signed in with **Tempo ID** (`id.tempo.xyz`); named access keys per agent with limits/expiry/scopes | `tempo.com/docs/agents/wallet/set-up`, `tempoxyz/wallet-cli` |
| `tempo` CLI | `tempo wallet`, `tempo request` (1.0.5 each), `tempo api` (0.25.1), `tempo node`, `tempo download` | §3 |
| Tempo MCP | `https://tempo.com/mcp`: docs, chain reads, partners, API keys. **No payment tools** | §3.3 |
| Skills + plugins | `tempo-wallet`, `tempo-request` skills; `tempoxyz/plugins`: `docs@tempo`, `wallet@tempo`, `mercator@tempo` for Claude Code, Codex, Cursor, Gemini CLI, GitHub Agent Skills | `tempoxyz/plugins` README |
| MPP directory | 143 services, 1,621 endpoints; JSON catalog, Services MCP, MPPScan | §2.3 |
| Mercator | `mercator.sh`: give an agent a task + budget; it finds services, quotes, pays, runs as one job; MPP on Tempo plus x402; tools `search_services`, `get_connection_status` | `.../machine-payments/mercator` |
| Tempo API relay + x402 facilitator | managed verify/broadcast, screening, sponsorship; Base USDC in, OUSD out | §1.8, §1.9 |
| Tempo ID | sign-in + compliance; identity for paid APIs | §1.10 |
| Zones | private charges: testnet Zone 3 (chain 1424310003), mainnet **Enterprise Zone 2 (Beta, chain 421700002)**; `tempo.charge({zones: [3]})`; multi-org isolation and zone deposit addresses ship with T15 | `.../machine-payments/private-payments` |
| MACH | machine-payments dollar, see §1.12 | CLI docs, mppx changelog |
| machine-fetch | fetch with spend limits + automatic funding (DEX swap, bridge via Relay Protocol, Stargate or Privy), crash-safe op IDs, `Policy.LimitExceededError`; npm 0.6.0, pre-1.0, unaudited | `tempoxyz/machine-fetch` |
| Foundry native MPP | paid RPC from cast/forge | §1.15 |

### 2.2 Agent-runtime integrations

- **Anthropic and OpenAI**: payable as MPP *session* services through Tempo-run proxies
  (`anthropic.mpp.tempo.xyz` `/v1/messages`, `openai.mpp.tempo.xyz` `/v1/responses`, both routed
  via OpenRouter); `mppx/proxy` ships presets `openai`, `anthropic`, `stripe`. Also in the
  directory: OpenRouter, Grok, Groq, DeepSeek, Mistral, Perplexity, Microsoft AI.
- **Coding agents**: Claude Code (`claude mcp add --transport http tempo https://tempo.com/mcp`;
  `claude -p "Read https://tempo.com/skills/wallet/SKILL.md and set up tempo"`; `claude plugin
  marketplace add tempoxyz/plugins`), Codex, Amp, Cursor, VS Code, Claude web/desktop connectors,
  Gemini CLI.
- **Agent SDKs** (`mpp.dev/blog/mppx-agent-runtimes`, 2026-07-27): Cloudflare Agents
  (`McpClient.wrap`), Vercel AI SDK (`Mppx.create` before `createMCPClient`), official TypeScript
  MCP SDK, OpenClaw.
- **openclaw-mpp** (npm 0.2.8): `openclaw plugins install clawhub:openclaw-mpp --accept-capabilities`,
  `openclaw mpp setup`; default Tempo Wallet key **7 days, 10 USDC total**; pays charges, sessions,
  paid SSE and fetch-backed MCP; `mpp_fetch` tool; client ID `openclaw-mpp` in every memo.
- **hermes-mpp** (PyPI 0.1.3, experimental): Nous Research's Hermes Agent HTTPX traffic pays via
  pympp; `uvx hermes-mpp install --allowed-origin https://mpp.dev`.
- **Stripe Link / link-cli** (`stripe/link-cli`, 952 stars, npm `@stripe/link-cli` 1.7.1; Tempo
  keeps a fork): "Let your agents spend on your behalf. Your payment credentials are never exposed.
  You approve every purchase." Spend requests: create -> request approval (push to the Link app) ->
  approved credential: card PAN (Visa Intelligent Commerce, Mastercard Agent Pay, Amex ACE, or a
  single-use virtual card), Link Pay Token, or **Shared Payment Token** for MPP's `stripe` method.
  Example agent wallet limits: per transaction 50000, daily 500000 (cents). Recurring up to 1,827
  days. Runs as an MCP server. mppx `Link.Client.spt` (0.22.7) pays a `stripe.charge` from an
  approved Link spend request, capped by `Link.maxPayment` (500 USD).
- Stripe's own "payments from agents" docs: `docs.stripe.com/payments/machine`.
- Others in the orbit: **Locus** (`mpp.paywithlocus.com`, 33 services), **Orthogonal**
  (`mpp.orthogonal.com`, 42 services), **Merit Systems** (StableEmail/Enrich/Travel/Phone/Social/
  Studio/Upload), **tip.bot** ("chat-native stablecoin micropayments"), **treg** ("OpenRouter for
  agent tools", prepaid balance, not MPP-native), **bridgerton** (npm 0.7.0: CLI + MCP for Bridge.xyz,
  including **Tempo wallet-backed Stripe Issuing cards**).
- Archived: `wallet-rs` (replaced by `wallet-cli`), `agents-tempo-xyz` (Web Bot Auth key directory
  for Tempo-operated agents, 2026-07-30), `ungoogled-chromium-mpp` (2026-09-03).
- **Agent-wallet partners that compete with Ren's moat** (partners page, "Agentic" wallets):
  **Enact** (`enact.finance`: programmable wallets for teams and AI agents, spending limits,
  multisig thresholds, approval windows, self-custodial passkey wallet, Enact CLI) and **Sponge**
  (`paysponge.com`: AI agent wallets on Tempo, spending controls, allowlists, audit logs, MCP + SDK
  for Claude and agent frameworks).

### 2.3 The service directory, live (`https://mpp.dev/api/services`, fetched 2026-12-17)

- 143 services (141 active, 1 maintenance, 1 beta); 44 first-party, 99 third-party; 1,621 endpoints.
- Categories: data 73, ai 38, web 31, search 19, social 14, blockchain 12, media 8, compute 7, storage 4.
- Methods: tempo 139, stripe 10, evm 4. Intents: tempo/charge 134, **tempo/session 10**,
  stripe/charge 10, evm/charge 4.
- Session services: Boundless, Dune, Conduit, Tempo API, Locus, TempVPN, Anthropic, OpenAI,
  OpenRouter, Tempo RPC.
- **Currencies: 138 of 139 Tempo services accept USDC.e; 26 accept OUSD; 113 are USDC.e-only.**
  Tempo's own proxies on `mpp.tempo.xyz` accept OUSD, USDC.e and pathUSD.
- Notable endpoints: fal.ai (31 endpoints; `https://fal.mpp.tempo.xyz/fal-ai/flux/dev`), Exa
  (`https://exa.mpp.tempo.xyz/search`), Browserbase, Alchemy, ElevenLabs, HeyGen, Suno, Deepgram,
  Brave Search, Tavily, Firecrawl, Apollo, People Data Labs, CoinGecko, Wolfram|Alpha, Mapbox,
  AgentMail, AgentPhone, Stripe Climate, PostalForm (mails a letter), wineries/coffee via Stripe SPT.
- Free test endpoint: `https://mpp.dev/api/ping/paid` (0.1 pathUSD on testnet, fee-sponsored).

### 2.4 Access keys, as Tempo pitches them to agents (`tempo.com/docs/concepts/access-keys` and siblings)

- Key types: secp256k1, P-256, WebAuthn, or another configurable account; holds no funds. Keychain
  precompile `0xAAAAAAAA00000000000000000000000000000000`. The authorization can ride inline in the
  first transaction.
- Spending limits per TIP-20 token; period 0 = lifetime; no carry-over; limits do not aggregate
  across tokens; an unlisted token gets **zero** once limits are set (so the fee token must be in
  the limits unless fees are sponsored). Counted: transfers, approval increases, fees the account
  pays, precompile pulls (DEX swap input), `burnAt`. Not counted: sponsored fees, `transferFrom` on
  an existing allowance. Event `AccessKeySpend(account, publicKey, token, amount, remainingLimit)`.
- Call scopes (TIP-1011): `{address, selector?, recipients?}`; `transfer` scope does not allow
  `transferWithMemo`; recipient lists apply to transfer/transferWithMemo/approve only, not to other
  arguments (so not to a channel `open` payee or a swap's tokens). `CallNotAllowed` fails the whole batch.
- Witnesses (TIP-1053): a 32-byte value bound into the authorization (for example a sign-in
  challenge hash); `burnKeyAuthorizationWitness` cancels an unlanded authorization.
- Admin keys (T6) are rejected from T14 (TIP-1137).

---

## 3. Tempo CLI and Tempo MCP server

### 3.1 Install and shared conventions

- `curl -fsSL https://tempo.com/install | bash` (installs `tempo` + `tempoup`; subcommands download
  on first use). All commands: `--format toon|json|yaml|md|jsonl`, `--json`, `--schema`,
  `--llms`/`--llms-full`, `--dry-run` on anything that moves funds. State lives in `~/.tempo`
  (`~/.tempo/id/` for the new wallet CLI). `TEMPO_NETWORK=testnet`.

### 3.2 `tempo wallet` (1.0.5; source `tempoxyz/wallet-cli`)

- `login [--no-browser] [--limit <amount>:<token>[/<period>]] [--expiry 30d] [--name] [--scope dex|mach] [--force] [--no-wait]`;
  device-code approval on Tempo ID. Default key: **100 of the network's primary token, 30 days**.
  `login status`, `logout [--disconnect] [--yes]`, `whoami` (`ready=true`), `account`, `address [--qr]`,
  `balance`, `activity [--since 7d] [--by service]`.
- Keys: `keys list | create <name> --limit 5:USDC.e/1d [--public-key 0x04…] | update <name> --limit | refresh [name] | revoke <name> [--dry-run] [--local] [--yes]`.
  `--public-key` lets an agent hold its own key elsewhere (for example CI). Revocation goes through
  Tempo ID's connections page. Legacy keys are imported as `legacy-<address prefix>`.
- Money: `fund [--amount] [--mach]` (faucet on testnet, deposit page on mainnet), `send <amt> <token> <to> [--memo] [--fee-token] [--idempotency-key]`,
  `receive <amount> [token] --wait` (unique memo + a Tempo ID pay page link), `swap <amt> <in> <out>`
  (stablecoin DEX or buy MACH), `tx <hash>`.
- MPP: `services list | search <text> | show <id> [--refresh]`; `sessions list | sync | close [target] [--all] [--cooperative] [--finalize] [--dry-run]`;
  `funding` (cross-chain funding of EVM offers). If a server offers only x402 or MPP `evm`, a
  per-account **remote payer** pays USDC on Base; `--funding auto` bridges the shortfall from Tempo.
- Agents: `tempo wallet --mcp` serves every command as MCP tools; **`tempo wallet mcp add`**
  registers it with installed agents, pinned to an access key named `mcp` created with its own
  `--limit`; `tempo wallet --key <name> mcp add` pins another key; `skills add` syncs skill files.
- Misc: `config set network|max-spend|funding|rpc-url`, `doctor [--fix]`, `completions`.

### 3.3 `tempo request` (1.0.5): curl with payments

- curl flags: `-X`, `--json`, `-d`, `-F`, `-H`, `--bearer`, `-i`, `-D`, `-o`, `-L`, `-m`, `--sse`,
  `--sse-json`, `-s`, `-v`.
- Payment flags: `--dry-run`, `--max-spend` (default `TEMPO_MAX_SPEND` -> config -> **10**),
  `--payment-intent auto|charge|session|subscription` (auto prefers a reusable session),
  `--payment-token`, `--payment-network tempo|base|…`, `--mach`, `--key <name>` (`TEMPO_ACCESS_KEY`),
  `--private-key` (CI), `--network mainnet|testnet|local`, `--funding auto|off|tempo`,
  `--max-funding-spend`, `--write-meta FILE`.
- Example: `tempo request --dry-run -X POST --json '{…}' https://fal.mpp.tempo.xyz/fal-ai/flux/dev`.

### 3.4 `tempo api` (0.25.1)

- Signs in to Tempo Console; every `/v1/` endpoint is a command; `keys create --name --env production|sandbox --scopes --allowed-ips`;
  `tempo api --mcp`; `tempo api faucet --address`. Default approval scopes `data:read`,
  `routes:read`, `routes:write`, `rpc-relay:read`. Other scopes seen: `mpp:write`, `zone:write`,
  `rpc-relay:sponsor`, `management:read`. Env `TEMPO_API_KEY`, `TEMPO_API_URL` (`https://api.tempo.xyz`).

### 3.5 Tempo MCP server (`https://tempo.com/mcp`; `tempo.com/docs/mcp*`)

- Remote Streamable HTTP; no OAuth or key for reads; account actions use Tempo ID device sign-in
  (`auth_device_start`). Nothing it does moves mainnet funds.
- Tools:
  - Docs/code: `search`, `read` (up to 5 pages from tempo.com, tempo.xyz, mpp.dev, viem.sh),
    `content_list`, `repos_list`, `repos_files_list`, `repos_files_read`, `repos_files_search`.
  - Chain: `explorer_open` (MCP App), `explorer_fetch`, `addresses_activity_list`, `contracts_call`,
    `call_read_tool`, `get_tool_details`.
  - Assets/routes/partners: `assets_list`, `assets_get`, `routes_quote`, `partners_list`,
    `partners_get` (by name, currency, rail, country).
  - Events/forms: `events_list`, `events_get`, `events_meeting_form`, `contact_form`, `newsletter_form`.
  - Demos: `demos_open` (testnet), `prototypes_components`, `prototypes_create`, `diagrams_draw`.
  - Account: `auth_device_start`, `api_keys_create` (scopes `rpc-relay:read`, `rpc-relay:sponsor`,
    `data:read`; token shown once), `api_keys_claim`, `api_keys_revoke`, `billing_checkout`
    (Stripe Checkout for mainnet sponsorship), `feedback`.
- Rate limits: reads 120/min, writes 30/min, code search 5/min, feedback 2/min.
- Payments from an agent are **not** in this server: they come from `tempo wallet mcp add` plus the
  skills, or Mercator.

---

## 4. Partners (`tempo.com/docs/partners/*`)

- **Stablecoins**: OUSD (Open USD, Open Standard, native on Tempo, *recommended*); AllUnity USDAU,
  EURAU, SEKAU, CHFAU; bridged USDC.e and EURC.e (Stargate), USDT0 (LayerZero OFT); frxUSD (Frax),
  USDB (Bridge), USDs (Bridge for ARQ), SBC (Brale), USD1 (BitGo for World Liberty Financial), DLUSD
  (Bridge for Deel), USDe (Ethena), cUSD (Cap), rUSD (Reservoir), iUSD (InfiniFi), GUSD (Generic
  Money); local: GBPA (Agant), CADD (Tetra Trust), BRLA (Avenia), BRLV (Crown Digital), BRZ
  (Transfero), tBRL and tMXN (Tenbin). pathUSD is the root quote and fallback fee token. Token list:
  `https://api.tempo.xyz/v1/tokenlist?chainId=4217`.
- **Payments and ramps**: Brale, Bridge (orchestration, FX, virtual accounts, Open Issuance),
  Coins.ph (Philippines), Hercle, MoonPay Ramps, Mt Pelerin, Rio, **Stripe** (Crypto Onramp, Treasury
  stablecoin balances, Connect stablecoin payouts, stablecoin-backed Issuing cards, stablecoin
  payments, payments from agents), UR (Swiss IBANs, SEPA/SWIFT), Wirex, XFX.
- **Cards**: Bridge Cards (Visa via Bridge + Stripe Issuing, custodial and non-custodial funding),
  Wirex BaaS, UR Mastercard.
- **Wallets**: embedded Blockradar, Crossmint, Dynamic, Para (testnet), Privy, Turnkey; custodial
  Bridge Wallets, BitGo, Coinbase, Cubist, DFNS, Fireblocks, Utila; self-custodial Bitget Wallet,
  Bridge Wallet (Mt Pelerin), Gem Wallet, OKX Wallet, Rabby, Safe, Zerion; **agentic: Enact, Sponge**.
- **Smart accounts**: Pimlico, Safe, ZeroDev.
- **RWAs**: Ondo USDY, Figure YLDS, Hastra wYLDS + PRIME, Securitize (BlackRock BUIDL), Maple
  syrupUSDC, Ethena sUSDe, Tenbin, Re Protocol reUSD.
- **Exchanges**: Coinbase, Uniswap, 0x.
- **Bridges**: Across, Bungee, Chainlink CCIP, deBridge, LayerZero/Stargate, Relay, Rhino.fi, Squid
  (plus Tempo Routes).
- **RPC and nodes**: Alchemy, Blockdaemon, Chainstack, Conduit, dRPC, Dwellir, Luganodes, Quicknode,
  SenseiNode, Validation Cloud.
- **Data and oracles**: Allium, Artemis, Chainlink, Chronicle, Codex, CoinGecko, Dune, Envio,
  Goldsky, Moralis, Quicknode, Range, RedStone, SonarX, SQD, Zerion.
- **Explorers**: Tempo Explorer (`explore.tempo.xyz`), Tenderly.
- **Security and compliance**: Blockaid, Chainalysis Hexagate, Elliptic, TRES, TRM.
- The "Join" page lists "a service for agents to discover and pay for: use Machine Payments" as an
  integration path. Tempo MCP `partners_list` searches partners by currency, rail and country.

---

## 5. Where Ren stands, and what would impress Tempo

### 5.1 What Ren has today (read from `/Users/cyber/kova-tempo`, last commit cf55d97, 2026-11-30, plus uncommitted work)

- **mppx 0.21.4** in `apps/api` and `apps/web` (uncommitted upgrade from 0.16.0).
- **Server** (`apps/api/src/routes/mpp.ts`): `GET/POST /v1/mpp/charges/:id` makes any Ren charge
  payable by any MPP client: `tempo.charge({currency: settlementToken.address, testnet, feePayer, store: mppStore('mpp:')})`,
  `realm: 'Ren'`, a derived `secretKey`, `scope: charge:${id}`, then waits for the receipt's tx and
  settles. Store is Postgres with an advisory lock (`apps/api/src/kv.ts`). Fee-sponsored pull.
- **Client** (`apps/api/src/services/agents.ts`): custodial agent access keys (secp256k1, sealed
  server-side, `Account.fromSecp256k1(key, {access: owner})`); `agentFetch` uses
  `mppx.prepareRequest(…, {acceptPayment: 'tempo/charge'})` and refuses anything but
  `tempo`/`charge` ("Ren pays one-off Tempo charges only."); refuses a currency other than the
  key's token; `judge()` checks freeze, expiry, per-payment cap, payee allowlist, on-chain
  remaining, and **ask-first above a threshold** with a passkey-signed approval and a re-check that
  price and recipient did not change; SSRF guard, 512 KB body cap, 25 s timeout.
- **MCP** (`apps/api/src/routes/mcp.ts`): `ren_status`, `ren_pay`, `ren_pay_charge`, `ren_fetch`,
  `ren_payment`, `ren_history`, Bearer `ren_agent_…`.
- **Keys** (`packages/tempo/src/keys.ts`): one token, one limit, period DAY or WEEK, expiry up to 90
  days, limit up to $1,000, up to 20 payees; scopes `Scopes.tip20(token).transfer` +
  `.transferWithMemo` only. Ren already turns "other dollars" into OUSD on the stablecoin DEX
  (`packages/tempo/src/tokens.ts`).

**Ren's real edge over Tempo's own tools:** Tempo's CLI keys have on-chain limits but no human
approval; Link has human approval but no on-chain limit. Ren has both (on-chain limit + ask-first
passkey approval + payee allowlist + per-payment cap + freeze), in a consumer passkey wallet with
shops. Enact and Sponge are the partners pitching the same idea; neither has Ren's shop side.

### 5.2 Gaps against the current spec and SDK

1. **mppx is 40 releases behind** (0.21.4 vs 0.23.5). Missing: `mppx.on(...)` events and settlement
   events, `Challenge.isSamePayment` (built for exactly Ren's approve-then-pay flow), stable error
   `code`s, lost-response recovery, `digest`, secret rotation, `Store.put` `ttlMs` (Ren's custom
   store ignores TTL), "never double-pay after payment-expired" (0.23.5), split checks, `currencies`
   naming. The `as never` cast on `mpp().charge(...)` and the singular `currency` are type drift.
2. **Single-token agent keys vs a USDC.e directory**: about 26 of 139 directory services accept OUSD.
3. **No sessions**: Ren agents cannot pay the 10 session services (Anthropic, OpenAI, OpenRouter,
   Dune, Tempo RPC, Tempo API over quota…). Key scopes only allow `transfer`/`transferWithMemo`, so
   the key cannot call the channel reserve precompile.
4. **No subscriptions**, although Ren keys are already DAY/WEEK periodic keys, which is the exact
   mechanism of `tempo/subscription`.
5. **Not discoverable**: no `/openapi.json` with `x-payment-info`, no `/llms.txt`
   (`https://renpay.app/llms.txt` returns 404), not in the MPP directory or MPPScan.
6. **Realm is `'Ren'`**, not the hostname; zero-dollar proofs and Tempo's guidance expect the hostname.
7. **No client ID in attribution memos**, so Tempo cannot see Ren-originated agent volume on chain.
8. **Ren's MCP server** does not advertise `capabilities.experimental.payment`, and `ren_fetch`
   cannot pay paid MCP tools (-32042), only HTTP.
9. **No x402** (neither compose on Ren's server nor paying x402 endpoints), **no relay / screening**,
   **no splits**, **no identity** (Tempo ID, zero-dollar proof), **no Zone charges** (despite Ren's
   private dollars on a testnet Zone), **no payment-link `html: true`** (Ren has its own pay pages,
   so this one matters least).

### 5.3 Upgrade ideas, ranked against the moat (spending keys for agents)

1. **Upgrade to mppx 0.23.5 and pass `npx mppx@latest validate`.** Replace the re-check in
   `answerApproval` with `Challenge.isSamePayment`; move side effects to `mppx.on('payment.success')`
   and `settlement.*`; drop `as never`; honour `ttlMs` in `mppStore`; set `realm: 'renpay.app'`.
   Cheap, and it is what Tempo engineers will look at first.
2. **Let one OUSD limit pay any dollar.** Add a stablecoin-DEX scope (`0xdec0…0000`, as
   `tempo wallet login --scope dex` does) and use mppx `autoSwap` with `tokenIn: OUSD`,
   `fallback: false`. The DEX input counts against the key's OUSD limit, so the user's single limit
   still caps everything, and Ren agents can pay all 138 USDC.e services. Alternative: multi-token
   limits (limits do not aggregate across tokens, so the UI must split a budget).
3. **Sessions for agents.** Add a channel-reserve scope to agent keys, use `tempo.session.manager`
   with `maxDeposit` from the key's rules, keep the payee allowlist in `judge()` (scope recipients
   don't cover `open`), show open channels per key with "close and reclaim", run
   `superviseCloses`. Ren agent keys are single secp256k1 keys, so they can be the voucher signer
   today, before T15. This unlocks Anthropic/OpenAI/OpenRouter through MPP.
4. **Subscriptions both ways.** Buyer: a passkey-approved key authorization for a service's
   `tempo/subscription` (day/week). Seller: Ren shops sell subscriptions with
   `tempo.subscription` + `renewSubscription`. Ren's periodic keys already match TIP-1011.
5. **Stamp `clientId: 'ren'` in every memo** (as `openclaw-mpp` does), and show Tempo the on-chain
   count of agent payments made through Ren keys.
6. **Make Ren an MPP service, listed.** `discovery()` for a public Ren API (and each shop's charge
   endpoint), `/llms.txt`, PR to `tempoxyz/mpp`, register on MPPScan. Add
   `capabilities.experimental.payment` to Ren's MCP server, and let `ren_fetch` pay paid MCP tools
   via `McpClient.wrap`.
7. **Ship Ren as an agent plugin.** A `renpay.app/skills/SKILL.md` and a Claude Code / Codex plugin
   manifest (copy `tempoxyz/plugins` layout), so `claude plugin install ren@…` sets up a Ren key
   with limits. Ask to be listed beside `wallet@tempo` and `mercator@tempo`.
8. **Splits for shops**: route a Ren platform fee or a referral bounty atomically in the charge.
9. **x402 in**: compose `tempoX402()` on Ren's charge route so Base USDC buyers pay Ren shops and
   the shop receives OUSD via Tempo's facilitator.
10. **Mainnet hygiene**: the Tempo relay screens every participant and fails closed; that pairs with
    the OFAC screening already in Kova. Keep copy about privacy as "from strangers", not from the law.
11. **Identity**: zero-dollar proof for "sign in with your Ren agent key"; optional Tempo ID
    attestations for shops that need a known buyer.
12. **Private agent payments**: Zone charges (`zones: [...]`) for Ren's private dollars once the
    Zone IDs line up (docs name testnet Zone 3, chain 1424310003; Ren's notes call its zone "Zone A";
    confirm they are the same before claiming it).

### 5.4 Open questions and things not verified

- MACH: only flags and changelog lines; no doc explains its issuer or backing.
- `sponsorshipLimit` default: docs say 5/day, mppx 0.22.11 changelog says `perDay` 10.
- Subscription spec labels 42431 as "Tempo mainnet" (it is testnet).
- Session intent at the *core* level is still an open PR (#394); the Tempo session method spec is live.
- I did not run any paid request or `mppx validate` against Ren; the Ren gaps are from reading code.
