# Tempo, December 2026: the whole picture

Studied 17 December 2026 from Tempo's full docs (292 pages, `tempo.com/docs/llms-full.txt`), all
76 TIPs in `tempoxyz/tempo/tips` (commit c600587), Tempo's 80 public GitHub repos, live chain
reads, and the press. Six detailed notes sit beside this file, each with its sources:

| File | What's in it |
|---|---|
| [tips-and-upgrades.md](tips-and-upgrades.md) | Every TIP in a table, every hardfork T0–T16 with dates, audits, stale spots in the TIPs |
| [protocol-core.md](protocol-core.md) | The node, consensus, blockspace, the 0x76 transaction, fees, TIP-20, TIP-403, the DEX, every precompile and selector |
| [accounts-keys-payments.md](accounts-keys-payments.md) | Accounts (single-key, configurable, org), access keys, payments, Tempo Wallet / Tempo ID / Accounts SDK, SDK versions, what Ren doesn't use yet |
| [mpp-agents.md](mpp-agents.md) | MPP end to end, agent products, CLI, MCP, partners, where Ren's MPP stands |
| [zones-earn-routes-api.md](zones-earn-routes-api.md) | Zones today and at T15, Earn vaults, Routes, the Tempo API and webhooks |

The company and market notes are kept outside this repo.

Older research from September is one folder up (`../01-…05-*.md`); where it disagrees, this wins.

## 1. Tempo in one page

- **What:** a payments-first Layer 1 for stablecoins, incubated by **Stripe and Paradigm**,
  announced 2025-09-04. Company: Tempo Labs Inc., New York and San Francisco.
- **Money:** $500M Series A at a $5B valuation (2025-10-17), led by Thrive and Greenoaks. No
  2026 round found.
- **People:** Matt Huang (CEO; Paradigm co-founder, Stripe board), Georgios Konstantopoulos (eng
  lead; Reth/Foundry), jxom (viem/wagmi), Dan Romero (Chief Business Officer) and Varun
  Srinivasan (both ex-Farcaster, joined 2026-02-09), Simon Taylor (market development), Dankrad
  Feist (research).
- **Dates:** testnet Andantino 2025-12-09 → Moderato (chain 42431) Jan 2026; mainnet genesis
  2026-01-16 (chain 4217, "Presto"); public launch with MPP 2026-03-18; OUSD live 2026-09-30;
  Enterprise Zone 2026-10-14 (Deel first); T14 configurable accounts 2026-12-08.
- **Tagline:** "Move money at internet speed." Patrick Collison: Tempo is "Stripe's default
  blockchain for new features."
- **The six use cases they sell:** cross-border payments, institutional settlement, tokenized
  deposits, stablecoin accounts, agentic payments (MPP), credit.
- **Products on top of the chain:** Accounts (Tempo ID, Tempo Wallet, Accounts SDK), Earn
  (vaults), Routes (cross-chain in/out), Zones (private balances), Machine Payments (MPP,
  Mercator), the Tempo API (relay, webhooks, data).
- **Traction (17 Dec, DefiLlama and chain reads):** about $1.08B of stablecoins on Tempo (#11 of
  all chains; Circle's Arc has $1.86B). OUSD is $727M and ARQ USDs $277M, so two tokens are 93%.
  DeFi TVL $63M; DEX volume $8.1M in 30 days; chain fees $490 in 30 days. The homepage claims
  "$90B+ annualized volume" (self-reported).
- **Validators:** permissioned, with "a path towards permissionless validation" (FAQ). 19 active
  on mainnet; named operators include Stripe, Visa, Zodia (Apr), MoneyGram (May), zerohash (Oct).
- **Where they talk:** X @tempo (88K), @mpp, @stable_takes (weekly podcast, Romero and Taylor),
  @matthuang, @gakonst, @dwr, @sytaylor, @dankrad, @varunsrin. Upgrades are announced on GitHub
  releases and the docs changelog.

## 2. How the chain works

- **Node:** Rust, built on the **Reth SDK**, EVM at **Osaka**, no native token.
- **Consensus:** Commonware **threshold Simplex BFT**. Validators sign with ed25519; each block
  carries one BLS12-381 threshold signature; a DKG re-shares keys every epoch (21,600 blocks,
  about 3.2 h). Blocks about 0.54 s; **final on inclusion, no reorgs**.
- **Blockspace:** 500M gas a block. General (non-payment) transactions get at most 30M, so
  payments always have about 94%. A transaction counts as a payment only if it calls the 15
  allow-listed TIP-20/channel functions with no access list or authorization list (TIP-1045).
- **The Tempo Transaction (`0x76`):** up to 32 batched `calls`, all-or-nothing; `nonce_key`
  (0 = normal, others = parallel lanes, `uint256.max` = expiring nonce with a 300 s window);
  `valid_after`/`valid_before` scheduling; `fee_token`; `fee_payer_signature` (the sponsor signs
  over `0x78`, secp256k1 only); `key_authorization` (grant an access key inside any
  transaction). Signatures: secp256k1, P-256 `0x01`, WebAuthn `0x02`, access key `0x04`,
  configurable account `0x05`; T15 adds SLH-DSA `0x06` and ML-DSA-65 `0x0a`.
- **Fees:** paid in any USD TIP-20. Gas is priced in attodollars; fee = `ceil(gas × price /
  10^12)` in 6-decimal units. Base fee floats between 6×10^8 and 1.2×10^10, so a transfer costs
  **$0.00003 to $0.0006**. New state is costly: 250,000 gas per new slot or account. Fee token
  picked from: the transaction's field → the account's `setUserToken` → the token being sent →
  pathUSD → OUSD (TIP-1115). The Fee AMM (`0xfeec…`) converts to the validator's token at 0.9970
  a hop.
- **Tokens:** every stablecoin is a **TIP-20** precompile at `0x20C0…`: 6 decimals, 32-byte
  memos, roles, pause, supply cap, a fixed currency, `permit` (secp256k1 owners only), `burnAt`.
  **OUSD** `0x20c0000000000000000000006a37da5c996874be` (Open Standard: Coinbase, Mastercard,
  Shopify, Stripe, Visa) is the recommended dollar; **pathUSD** `0x20c0…0000` is the root
  quote token. Rewards are deprecated (TIP-1075).
- **Compliance:** TIP-403 transfer policies (allow/block lists, compound sender/recipient
  rules); **receive policies** (TIP-1028) let an address refuse senders or tokens, and blocked
  funds are **held** at `0xB10C…`, not bounced.
- **Virtual addresses** (TIP-1022): per-customer deposit addresses that forward to one master
  with no sweep.
- **Stablecoin DEX** (`0xdec0…`): an enshrined order book; each token trades against its quote
  token in a tree rooted at pathUSD; 1 bp ticks within ±2%; flip orders; no trading fee.
- **Payment channels** (TIP-1034, `0x4D50…`): deposit once, pay with off-chain vouchers; the
  rail under MPP sessions.
- **Upgrades:** a hardfork every 2–4 weeks; testnet first (3 days' notice), mainnet about a week
  later (7 days' notice). 17 shipped in 11 months. Every fork audited by Sigma Prime.

## 3. Accounts and keys (the part Ren is built on)

- **Single-key accounts:** address from one root key (secp256k1, P-256 or a passkey).
- **Configurable accounts** (T14, TIP-1107/1111/1113): 1–48 weighted owners and a threshold, at
  an address that never changes. Owners rotate in one transaction; recovery is native;
  `upgradeAccount` turns an existing account into one at the same address and retires the old
  key. A configurable account can itself be an access key.
- **Organization accounts** (T15, Zones only): an admin decides which tokens members move and
  who reads.
- **Access keys** (Account Keychain `0xAAAA…`): per-token limits, one-off or per period; call
  scopes down to selector and recipient; expiry; witnesses (TIP-1053: one passkey prompt signs
  in and grants a key; `burnWitness` cancels unsent grants). Revoked key IDs can never come back.
  Admin keys are gone since T14. Once a key has limits, any unlisted token (fees included) is
  limit 0; a sponsored fee doesn't count against the limit. **No native freeze** (Ren sets the
  limit to 0) and no way to extend an expiry.
- **Coming:** T15 (testnet Jan 7, mainnet Jan 12, 2027) adds post-quantum owners and keys, and
  lets configurable accounts sign channel vouchers (TIP-1166). T16 (mid-Jan) bans an account
  granting itself a key (TIP-1209).
- **Tempo's own wallet stack:** **Tempo ID** (id.tempo.xyz, email code or passkey), **Tempo
  Wallet** (passkey web wallet; no fiat onramp now), the **Accounts SDK** (`accounts` on npm,
  1.39.x: sign-in dialog, `pay`, access-key grants, relay plugin), the **Wallet CLI**
  (`tempo wallet`, `tempo request`, named agent keys like `keys create claude --limit
  5:USDC.e/1d`), and a hosted fee sponsor at `api.tempo.xyz/rpc/sponsor` (API key scope
  `rpc-relay:sponsor`; mainnet needs Stripe billing).

## 4. What Tempo is pushing hardest

1. **Agents paying for things (MPP).** An HTTP 402 scheme written with Stripe and sent to the
   IETF. Three intents on Tempo: **charge** (one payment), **session** (a channel deposit, then
   tiny off-chain vouchers; the recommended one, used by the Anthropic, OpenAI, OpenRouter and
   Dune listings), **subscription** (the payer gives the seller a key with a daily or weekly
   limit). The directory lists 143 services and 1,621 endpoints; 138 of 139 Tempo-paid services
   take USDC.e and only 26 take OUSD. Tempo dogfoods it: over-quota API calls cost $0.0001 each
   through MPP. Around it: Mercator (a task with a budget), machine-fetch, an x402 facilitator
   (USDC on Base in, OUSD out), plugins for Claude Code, Codex, Cursor and Gemini, and
   integrations with OpenClaw, Hermes Agent, Cloudflare Agents, Vercel AI SDK and Stripe Link's
   `link-cli`.
2. **Accounts that never move.** Passkeys at launch → scoped keys (T3) → one-prompt sign-in and
   key grant (T5) → multi-owner accounts at a fixed address (T14) → post-quantum (T15). The
   direction is one stable address, rotating owners, many narrow keys.
3. **Cheap, reserved payments.** The payment lane, the dynamic base fee, storage credits,
   enshrined channels, OUSD as a fallback fee token.
4. **Enterprise privacy (Zones).** One mainnet zone today: the Tempo Enterprise Zone (Zone 2,
   chain 421700002, beta, run by Tempo Labs, onboarding by organization, DLUSD only). No
   transfers inside any zone yet. T15 adds organizations, transfers between members of the same
   org, zone deposit addresses, AES-256 encrypted deposits and outflow limits that queue. The
   trust model: the operator reads everything, there's no forced exit, and proofs are AWS Nitro
   attestations, not ZK. A public testnet zone (Zone 3, chain 1424310003) takes anyone's
   deposits; the sandbox Zone A Ren used still runs but is off the docs.
5. **Yield and liquidity.** Earn: two mainnet OUSD vaults, both allowlisted (7.00% with a boost
   to Feb 1, 2027, and 5.13% holding $28M); both show zero instant liquidity. Routes: 140 routes
   (134 mainnet), including Monad USDC → OUSD by transfer or deposit address with fees coverable;
   delivering straight into a vault or zone isn't built (501).
6. **Compliance and institutions.** Issuer controls, receive policies, the relay's sanctions
   screening, tokenized funds (WisdomTree WTGXX native on Tempo, 2026-12-16), a 28-member
   post-quantum readiness group, policy hires in DC.

## 5. What this means for Ren

**Ren in Tempo's eyes:** one of 10 Tempo-track winners at Colosseum's Crypto World's Fair
(public post 2026-12-16), described as "a phone-based point-of-sale and spending control app".
Closest comparables: Stripe's Link balance (agent limits on Tempo, 2026-10-26) and Karta. Enact
and Sponge are listed partners selling the same spending-limit idea. **Ren's edge:** Tempo's keys
have on-chain limits but no human approval; Link has approval but no on-chain limit; Ren has
both, plus payee lists and a freeze.

**Upgrade first (everything below needs it):** viem 2.57.19 → **2.58.13**, `accounts` 1.3 →
**1.39**, mppx 0.21.4 → **0.23.5**, ox 0.14 → 1.10 (check viem's peer range).

**Ranked by how much they strengthen the key layer:**
1. **MPP sessions on agent keys** (pay per request through a channel, deposit counted against
   the key's limit) and an exchange scope with mppx `autoSwap`, so a Ren agent can pay the 138
   USDC.e services, not 19% of the directory.
2. **Subscriptions as keys**, both ways (Ren users paying, Ren shops billing).
3. **Index the Keychain's own events** (`KeyAuthorized`, `KeyRevoked`, `SpendingLimitUpdated`,
   `AccessKeySpend`) for a live spend feed per key, including keys made outside Ren.
4. **Change a live key's payees** with `setAllowedCalls`, not just its limit.
5. **Witnesses**, so a pre-signed key grant can be cancelled before it lands.
6. **Team budgets as a configurable account acting as an access key** (TIP-1111).
7. **Shared-wallet approvals through the relay's `account_*` methods** instead of Ren's own
   proposal tables.
8. Device-code pairing for agents and CLIs; scheduled payments (`valid_after`); a post-quantum
   backup owner after T15.
9. **Show up where Tempo looks:** `clientId: 'ren'` in memos so Tempo can count Ren's volume; a
   listing in the MPP directory and MPPScan; `renpay.app/llms.txt` (404 today); MPP realm set to
   `renpay.app`, not `'Ren'`; pass `mppx validate`; a Ren plugin or skill.
10. **Money in and out:** Routes deposit addresses (with fees covered) for adding and cashing out
    across chains; Tempo webhooks; Earn as savings (needs Tempo to allowlist Ren); the hosted
    sponsor only as a fallback, since Ren's own relay is where per-key limits are enforced.
11. **Private dollars:** port the zone code from Zone A's old interface to Zone 3 now; demo
    in-org transfers after Jan 7; mainnet only after Tempo onboards Ren as an org (KYC for every
    user, DLUSD, consent). Stop using `revealTo` (reverts from T15). Zones don't enforce key
    limits yet.

**Rules to respect in the code (from the TIPs):** only Keychain V2 (`0x04`) signatures and no
`chain_id 0` grants; `authorizeKey(keyId, signatureType, KeyRestrictions)` (`0x980a6025`) and
`getRemainingLimitWithPeriod`; never `authorizeAdminKey`; read the fee token from the receipt's
`feeToken`; re-estimate gas, never hard-code it; expiring nonces have a 300 s window and the
`nonce` field can tell identical payments apart; virtual-address deposits emit two `Transfer`
events to merge; a send can end **held** by the receiver's policy; a key allowed `approve` can
grant allowances that escape its limit, so never scope `approve`.
