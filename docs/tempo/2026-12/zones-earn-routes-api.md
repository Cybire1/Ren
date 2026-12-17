# Tempo platform products: Zones, Earn, Routes and propAMMs, Tempo API

Research date: 2026-12-17. Sources: the local docs mirror (`pages/docs__*.md`, cited by URL path), the
Tempo API OpenAPI document (`https://api.tempo.xyz/openapi.json`, 154 paths, fetched today), GitHub (`gh api`), and
read-only calls against mainnet and testnet. One live testnet write was made: a $1 pathUSD encrypted deposit into
testnet Zone 3 from a throwaway faucet account (details in 1.12).

Legend: **[doc]** = stated in the docs. **[live]** = observed today on chain or from the API. **[gh]** = GitHub.
Where a doc and the code disagree, both are given.

---

## 1. Zones

### 1.1 What they are
- "Tempo Zones are private stablecoin ledgers that settle to Tempo." Each Zone has a `ZonePortal` contract on Tempo.
  The portal holds the backing TIP-20 tokens one to one, and an operator runs a private ledger (a separate EVM chain
  with its own chain ID). [doc] `/docs/zones`, `/docs/protocol/zones`
- **Status: Beta.** "Tempo Enterprise Zone is in Beta on mainnet, and Tempo Labs onboards each organization." [doc] `/docs/zones`
- There are three kinds of zone:
  - **Tempo Enterprise Zone.** Shared and operated by Tempo Labs. Each business joins as an isolated "organization".
    This is the only mainnet product.
  - **Self-Hosted Zones.** Banks and regulated institutions run the sequencer and prover themselves, "by arrangement
    with Tempo Labs". `/docs/zones/self-hosted-zones`
  - **Trading Zones.** "Currently in development with design partners": private order books with millisecond
    pre-confirmations and a TEE sequencer. `/docs/zones/trading-zones`
- Use cases Tempo lists: consumer wallets and neobanks, payroll and treasury, remittances, and institutional
  settlement. `/docs/zones`

### 1.2 Networks, addresses, chain IDs [doc `/docs/zones/reference/networks`, live]
| Zone | Zone ID | Chain ID | Portal on Tempo |
|---|---|---|---|
| Tempo Enterprise Zone (mainnet) | `2` | `421700002` | `0x5AD0000000000000000000000000000000000002` |
| Testnet Zone (Moderato) | `3` | `1424310003` | `0x5AD0000000000000000000000000000000000003` |

- Chain-ID formula: mainnet `421700000 + zoneId`; testnet `1424310000 + zoneId`; any other parent
  `(parentChainId << 32) | zoneId`. Always read `eth_chainId` before signing.
- RPC for every Zone goes through the Tempo API: `https://api.tempo.xyz/rpc/<zoneChainId>`.
- Contracts on Tempo:
  - `ZoneFactory` `0x5AF2000000000000000000000000000000000000`
  - `ZonePortal` implementation `0x5AD1000000000000000000000000000000000000`
  - `ZoneMessenger` `0x5A4D000000000000000000000000000000000000`
  - Verifier (Nitro, native precompile) `0x5A56000000000000000000000000000000000000`
- Predeploys inside each Zone:
  - `TempoState` `0x1c00…0000`
  - `ZoneInbox` `0x1c00…0001`
  - `ZoneOutbox` `0x1c00…0002`
  - `ZoneIdentity` `0x1c00…0003` (T15)
  - `TempoStateReader` `0x1c00…0004`
  - `ZoneAddressRegistry` `0x1c00…0005` (T15)
  - `ZoneFeeManager` `0xfeec…0001`
- Tokens enabled on the mainnet Enterprise Zone, from `enabledTokenAt` on Dec 16, 2026:
  - **DLUSD (DeelUSD)** `0x20c0000000000000000000006fd9a167923ba194`
  - two Sentora pathUSD (Earn) share tokens: `…a4fd6202f154a670`, `…5fcf40533ab69481`
  - two Sentora OUSD Main (Earn) share tokens: `…7567e59227199efc`, `…d0b63f23bb6ce50c`
  - **pathUSD and OUSD are NOT enabled on mainnet.** The testnet Zone enables pathUSD (`0x20c0…0000`), AlphaUSD
    (`0x20c0…0001`) and test vault share tokens: 17 tokens in total [live].
- Live portal state today [live, via viem `zone.getPortalInfo` and cast]:
  - mainnet: admin `0xc46a0C9a0B778dfDB33cAB24A9C730152fef1C0b`, which is also the `ZoneFactory.owner()`. Three
    sequencers with threshold 2. `isAccessEnforced() = true`, `calculateDepositFee() = 0`,
    `lastProcessedDepositNumber = 48,795`.
  - testnet: admin `0x5FEDB95CDB5C512Fe93baf4D4F8c1b77f7767401`. Three sequencers with threshold 2.
    `isAccessEnforced() = false`, deposit fee 0, `lastProcessedDepositNumber ≈ 516,177`.

### 1.3 Architecture [doc `/docs/protocol/zones/architecture`, `/proving`, `/bridging`]
- **Sequencer.** The operator runs a Tempo node alongside the Zone nodes. One active leader produces Zone blocks
  (`setLeader(newLeader, expectedEpoch)`). A sequencer set of up to 8 signs settlement certificates
  (`setSequencerSet(newSequencers, newThreshold)`).
- **Batches.** The sequencer calls `ZonePortal.submitBatch`. The portal checks:
  - continuity with the previous batch
  - an increasing Zone height
  - deposit progress
  - token-enablement progress
  - quorum signatures (an EIP-712 certificate)
  - and then the verifier.

  A batch closes when a block processes deposits, has pending withdrawals, or reaches the batch interval (default
  120 Zone blocks, about 60 s). Treat a Zone credit as final only once its batch settles on Tempo.
- **Prover (TEE, not ZK).** T13 (mainnet Nov 3, 2026) shipped an AWS Nitro Enclave prover. The prover replays each
  batch with a stateless proof function (SPF) and signs an attestation. The native verifier `0x5a56…` checks:
  - the AWS certificate chain
  - the approved PCR0/1/2 measurements of image `ghcr.io/tempoxyz/tempo-zone-prover@sha256:ecac6ddc…` (a fork
    constant; only network upgrades change it)
  - the batch digest

  Two limits remain:
  - **The `NoProof` fallback (`verifierConfig 0x02`) is still accepted.** It keeps the quorum and continuity checks
    and skips attestation. "Strict onchain proof enforcement … is not live yet."
  - **"ZK proof generation isn't implemented."** `/docs/protocol/zones/proving`
- **Data availability: none outside the operator.** The trust-model table says: "If the operator stops publishing
  Zone data, nobody else can reconstruct the Zone's state. Forced exit is planned and not yet available." Tempo
  receives only batch commitments, attestations and signatures.
- **Execution.**
  - Contract creation is disabled: the deployer allowlist is empty, so there is no `CREATE`/`CREATE2`.
  - Fixed 100,000 gas for `transfer`, `transferFrom`, `transferWithMemo`, `approve` and `permit`, to block
    gas side channels.
  - The Zone's base fee is 0.
  - Gas is paid in any enabled TIP-20 token through `ZoneFeeManager`, with no Fee AMM.
  - Tokens keep their Tempo addresses.
  - TIP-403 policies are read from the last *finalized* Tempo checkpoint imported via `TempoState`.
  - Zone-side enforcement of an issuer's token *pause* is "upcoming". `/docs/protocol/zones/execution`
- **Fees.**
  - Deposit fee = `FIXED_DEPOSIT_GAS (100,000) × zoneGasRate`. It is deducted from the deposit and paid to the admin.
  - Bounce-back fee depends on the Tempo base fee. Read `calculateDepositFee()` and `calculateBouncebackFee()`;
    the latter returns 0 via a plain `eth_call`, so compute it from `bouncebackGas()` × the base fee.
  - Withdrawal fee = `(WITHDRAWAL_BASE_GAS 50,000 + gasLimit) × tempoGasRate`, charged on top of the amount.
    The callback `gasLimit` is at most 10,000,000.
  - New RPC method (Dec 16, [gh] tempo#9718): `zone_estimateWithdrawalFee({token,to,amount,data?,revealOrg?})`.
- **Portal pause.** Admin, sequencer or pause guardian. It lasts 30 days, cannot be extended, and blocks deposits,
  withdrawal requests, payouts and refund claims.

### 1.4 Privacy model: who sees what [doc `/docs/zones/privacy`, `/docs/protocol/zones/accounts`, `/rpc`]
| Party | Sees |
|---|---|
| **Tempo Labs (operator)** | **Everything in the Enterprise Zone.** "Tempo Labs operates the Tempo Enterprise Zone and can read its state." |
| Account / its access key | Its own balances, nonce, receipts and logs, with an authorization token |
| Org admin and named readers (T15) | All current members of their org and their history. Removing a member revokes reads "across every block". |
| Your app (API key + zone access) | Only the enrolled accounts and tokens in the grant |
| Public on Tempo | Deposit token, amount, depositor, refund recipient and time. Withdrawal destination, token, amount, `senderTag`, memo and callback data. Earn router totals and vault inflows. State roots and proofs. |

- Encrypted on deposit: the recipient and memo.
  - Today's format: ECIES secp256k1 + HKDF-SHA256 + AES-256-GCM, bound to the depositor, with a Chaum-Pedersen
    proof so the sequencer cannot redirect funds.
  - From T15: a new 96-byte post-quantum AES-256 format.
- The redacted RPC enforces privacy as follows:
  - `balanceOf` and `allowance` revert `Unauthorized()` unless the caller is the owner (or the spender, for allowance).
  - There is no `eth_getStorageAt` or `eth_getProof`.
  - Full blocks return `-32005`.
  - Logs are filtered to the caller's own TIP-20 events, and queries must put the caller in `topics[1]` or `[2]`.
  - Other accounts get silent `0x0`/`null`. **Never treat `0x0` as a zero balance.**
- "Zones issue no global viewing or decryption keys." Auditors and regulators read as named readers.
- Edge leakage: amount and timing correlation, single-org vault inflows, and the pooled portal TVL. Never put
  personal data in public memos.

### 1.5 Compliance [doc `/docs/zones/compliance`, `/concepts/organizations`, `/concepts/accounts/organization-accounts`]
- **TIP-403 inheritance.** Every deposit, transfer and withdrawal checks the issuer's TIP-403 policy and the
  recipient's receive policy (TIP-1028), read from the latest finalized Tempo block. Pausing a token on Tempo
  pauses it in the Zone.
- **Organizations (TIP-1180, draft, ships with T15).**
  - `ZoneIdentity` holds `uint64` org IDs; org 0 means "no org", and nothing moves there.
  - Each address belongs to at most one org.
  - The admin adds members without the member's signature, and members cannot leave.
  - Rules are default-deny, per token: allowed tokens, listed senders, listed destinations, open
    deposits/withdrawals (default closed), transfers between members (default off), named readers.
  - The protocol supports cross-org "edges", but on the Enterprise Zone "Cross-organization transfers … stay off".
  - A denied flow reverts with `OrgPolicyForbids`.
- **Screening.**
  - "Mainnet accepts only allowlisted senders today."
  - Open external deposits come after a compliance review, and add Chainalysis + TRM screening:
    - indirect risk: rejected to the refund address with a customer alert
    - direct sanctions hit: sent to a segregated quarantine contract, released only with 2-of-3 multisig
      (end user, customer, Tempo Labs) after OFAC review
  - Withdrawals to sanctioned destinations are silently ignored.
- **Shared responsibility.** The customer (e.g. a wallet) does the KYC/KYB of every user and screens sanctioned
  geographies before enrolling them. Travel Rule data goes offchain, bound to `senderTag`. Org-rule changes go
  through "Tempo Labs' operational multi-signature governance".
- **Removed members.** Funds stay put. A member removed at the org's request can withdraw to *any* Tempo address.
  Offramps treat removed-member and forced exits as "unverified crypto".

### 1.6 Deposits, withdrawals, in-zone transfers
- **Encrypted deposit (live on mainnet).**
  - Call `ZonePortal.depositEncrypted(token, amount, keyIndex, encryptedPayload, tempoRefundRecipient)`, with a
    `maxFee` overload. It returns `newCurrentDepositQueueHash`. There is no plaintext-recipient entry point.
  - viem: `client.zone.encryptedDepositSync({ amount, recipient, tempoRefundRecipient, token, zoneId })`.
  - Track the deposit with `DepositMade` topic 1 → `GET /v1/zones/deposits/{depositHash}?chainId=…`, which returns
    `pending`, `completed` or `failed`.
  - Bounces go to `tempoRefundRecipient`, minus the fee. Parked refunds are claimed with `claimRefund(token)` on
    the portal. `/docs/zones/guides/onramp-to-a-zone`
- **Zone deposit addresses (T15).**
  - A virtual address made of the 4-byte zone ID, 9 bytes of `0xfc`, a 1-byte version, and a 6-byte encrypted
    (masterId, userTag).
  - Register with `registerMaster(recipient, salt)` on `0x1c00…0005`, then derive addresses with
    `zone_deriveDepositAddresses` (up to 1,024 per call and 65,536 per masterId).
  - Any wallet or exchange can then pay into a private balance with a plain TIP-20 transfer.
- **Withdrawal.**
  - `ZoneOutbox.requestWithdrawal` burns the amount plus the fee. The portal pays on Tempo after the batch and
    emits `WithdrawalProcessed` with `senderTag = keccak256(abi.encodePacked(sender, txHash, fallbackNonce))`.
  - Callbacks via `ZoneMessenger` run atomically: at most 1,024 bytes of data and 10,000,000 gas, and the target
    returns selector `0x0a137ff5`.
  - A failed payout bounces to the Zone-side `fallbackRecipient`. **viem defaults it to `to`, so set it to the
    sender.** The withdrawal fee is not refunded.
  - Track with `GET /v1/zones/withdrawals/{senderTag}?chainId=…`.
- **`revealTo` is removed at T15.** The docs still describe `revealTo` (encrypting the sender to one recipient's
  33-byte key), but [gh] tempo#9883 (Dec 11) implements **TIP-1202: "from T15, `ZoneOutbox.requestWithdrawal`
  reverts with `InvalidRevealTo` on any non-empty `revealTo`"**, because it is not post-quantum. `revealOrg`
  (org ID to a callback via `callbackSenderOrg()`) stays.
- **In-zone transfers.**
  - **Today, on every Zone, public TIP-20 `transfer` reverts with `Unauthorized()`**: "Before T15, Zone balances
    move only through deposits and withdrawals." `/docs/protocol/zones/accounts`, `/docs/protocol/upgrades/network-upgrades`
  - From T15: same-org P2P works via `token.transferSync` on the Zone client, but only when the org enables
    "transfers between members" for that token.
  - The receipt and `Transfer` log inside the Zone are the *only* record, so the app must store them.
  - [gh] tempo#9752 (Dec 3) removed the old `ZonePortal.transfersEnabled` flag. Transfers now work only while the
    portal enforces `ZoneIdentity` (`setIdentityConfig(registrar, true)`).
- **Forced exit (TIP-1012): planned, not live.** "Today, withdrawals depend on the Zone sequencer."
- **Other T15 zone items.**
  - per-token outflow limits (TIP-1150): withdrawals queue on Tempo once capacity is used up
  - an unbounded deposit queue, with each user deposit paying for at least 900,000 gas
  - multi-org isolation

### 1.7 RPC auth
- **Backend.**
  - A Tempo API key with `zone:read` and/or `zone:write`, plus `data:read` for the status routes.
  - The key carries `zoneTags`, a list of up to 50 Zone chain IDs.
  - It also needs an approved **zone access** grant ("delegation"), one Console project per Zone per environment.
  - List-scoped grants need each account to sign an EIP-712 `ZoneDelegationConsent` with its *root key* (access
    keys cannot sign it). Consents last at most 10 minutes. Submit up to 100 at a time to
    `POST /v1/zone-delegations/{chainId}/accounts` with a `zone:write` key. `/docs/zones/concepts/read-keys`,
    `/guides/read-and-reconcile`
- **App or end user.**
  - An **authorization token**: magic `"TempoZoneRPC"`, version, zone ID, chain ID, `issuedAt`/`expiresAt`.
    It is valid up to 30 days and signed over a raw keccak digest (not `personal_sign`).
  - Sent in the `X-Authorization-Token` header: `zone.signAuthorizationToken()`.
  - It never moves funds, and it dies when the signing access key is revoked.
- **Signing rules.**
  - Sign Zone transactions with the Zone chain ID.
  - Access keys do **not** carry over from Tempo: each Zone has its own Account Keychain.
  - Keychain V1 signatures are rejected.
  - In-zone call scopes and periodic spending limits on access keys are "not live yet".
  - Since T14, multi-signer and configurable accounts (passkeys) work on Zones with the same signers and threshold.
- **Live observations [live].**
  - `api.tempo.xyz` answers zone RPC with `access-control-allow-origin: *` and allows the
    `x-authorization-token` header, so a browser can call it directly.
  - Without a key, the error text says to "pass a Zone token via `X-Authorization-Token`".
  - **But my token-only calls to `/rpc/1424310003` all returned `502 upstream_error`, and
    `zone_getAuthorizationTokenInfo` returned `401 api_key_missing`.** In practice, a sandbox key with zone access
    is needed today.

### 1.8 Who can run or get a Zone today
- "Only Tempo Labs creates Zones today. Zone creation is restricted to `ZoneFactory.owner()`" (TIP-1091). The
  mainnet factory owner is `0xc46a0C9a…1C0b` [live].
- Mainnet means onboarding as an organization on the Enterprise Zone (contact Tempo Labs). Self-hosted and trading
  zones are also by arrangement.
- The standalone repo `tempoxyz/zones` is **archived** (Oct 16, 2026): "Zones has moved to the Tempo monorepo." Its
  old README still says "currently available in testnet only" and "deploy a Zone on Moderato" via `just
  deploy-zone`, but that path is now owner-gated. Releases: `zones/v0.6.0` and `prover/v0.5.0` (Nov 18–19), which
  operators had to run before T14.

### 1.9 Testnet vs mainnet availability
| Feature | Mainnet (Zone 2) | Testnet (Zone 3) |
|---|---|---|
| Private balances, encrypted deposits, withdrawals with sender tags | Live (Beta), onboarding required, `isAccessEnforced=true` | Live, `isAccessEnforced=false`: my $1 deposit from a fresh account was processed with no bounce-back [live] |
| Reads via API | Production key + zone access | Sandbox key (`tempo_sandbox:sk:`) + zone access ("once the organization's access is approved") |
| Orgs, same-org P2P, zone deposit addresses, `revealOrg` routers | T15: **mainnet Jan 12, 2027 (target)** | T15: **testnet Jan 7, 2027 (target)** |
| Forced exit, strict proof enforcement, open-deposit screening, in-zone key scopes and limits | Not live | Not live |

### 1.10 Ren's earlier build, and the Nov note, checked against today
- Ren's Oct build used **sandbox Zone A** (ID 6, chain `4217000006`, portal `0x7069DeC4E64Fd07334A0933eDe836C17259c9B23`,
  `https://rpc-zone-a.testnet.tempo.xyz`). It used an older portal interface with a 4-argument `depositEncrypted`.
- **Zone A and B are not in today's docs at all.** viem 2.58.13 still exports `Zone.a` and `Zone.b`, plus
  `Zone.internal` (`421700001`) and `Zone.internalTestnet` (`1424310003`).
- Zone A is still alive [live]: its portal emits about 870 logs per 99k testnet blocks, including in the latest
  window, and its RPC still answers `401`. Treat it as legacy: older runtime, not upgraded to the documented interface.
- **The Nov note, "current Zones are enterprise-only with no in-zone transfers", is correct, with three
  qualifications:**
  1. In-zone (same-org) transfers arrive with T15, three to four weeks out (testnet Jan 7, mainnet Jan 12, 2027).
  2. A public testnet Zone 3 exists, and deposits into it are open.
  3. Cross-org transfers stay off on the Enterprise Zone even after T15, so "send privately to anyone" only works
     between members of Ren's own org.

### 1.11 What Ren must do to offer private balances on mainnet
1. **Get onboarded.** Contact Tempo Labs to join the Enterprise Zone as an organization. Ren is the "customer /
   wallet provider": **KYC every user and screen sanctioned geographies before enrollment** (`/docs/zones/compliance`
   shared-responsibility table). This is a regulatory commitment, not just engineering.
2. **Pick a token.** Mainnet Zone 2 enables DLUSD and Sentora Earn share tokens only, not pathUSD or OUSD. Use
   DLUSD, or ask the operator to `enableToken` Ren's dollar. Enabling is irreversible and operator-only.
3. **Console setup.** A production key (`tempo:sk:`) with:
   - scopes `zone:read`, `zone:write`, `data:read`
   - `webhooks:write`, on request
   - `zone-deposit-allowlist:write`, on request
   - `zoneTags: [421700002]`, an IP allowlist, and an expiry

   Then get the zone-access grant approved.
4. **Enroll users.** Each user's root key signs `ZoneDelegationConsent` (domain `Tempo Zone Delegation` v1,
   `environment: 'production'`, `zoneChainId 421700002`). Ren submits the consents. Membership itself is added
   by Tempo Labs or the wallet provider (T15 `ZoneIdentity`).
5. **Move in.**
   - Mainnet takes only allowlisted senders. Allowlist each user's Tempo address via
     `PATCH /v1/zones/deposit-allowlist` (EIP-712 admin signature, domain `TempoZoneDepositAllowlist` v1, deadline
     ≤ 10 min), or get open deposits approved after compliance review.
   - Keep using `zone.encryptedDepositSync` with `tempoRefundRecipient` set to the user's own Tempo address.
   - Ren's relay can sponsor it.
   - Port from the sandbox runtime to the current one (5-argument call, sender bound in HKDF). Ren's
     `apps/web/src/lib/wallet/zone.ts` already has a `current` path.
   - After T15, offer a **zone deposit address** per user so any wallet or exchange can fund the private balance
     directly.
6. **Send privately.**
   - Before T15: an encrypted deposit addressed to another member (Ren's current approach).
   - After T15: real in-zone P2P (`token.transferSync` on the Zone client), once Ren's org rule enables transfers
     between members for the token. Members only, same org only.
   - Store every receipt and `Transfer` log yourself, because Tempo has no copy.
7. **Move out.**
   - Each destination must be a listed target, or Ren needs open withdrawals (screened).
   - Always set `fallbackRecipient` to the user's zone account.
   - Use `zone_estimateWithdrawalFee` to quote fees.
   - **Do not use `revealTo`** (it reverts from T15).
8. **Keys.**
   - Re-authorize any spend keys on the Zone itself; they don't carry over.
   - In-zone call scopes and spending limits are not live, so Ren's limited-key moat **cannot** be enforced inside
     a Zone yet. Only org destination allowlists bound a key.
   - Passkey and configurable accounts work (T14).
9. **Reads.**
   - The app uses an authorization token in `X-Authorization-Token`: CORS is open on api.tempo.xyz, so the
     `/api/zone` proxy may become unnecessary, but verify the 502 above is fixed first.
   - The backend uses the API key.
   - Subscribe `POST /v1/webhooks` with `chainId: 421700002`.
10. **Honest copy.**
    - Private from the public and other orgs, **not** from Tempo Labs.
    - Exits depend on Tempo's sequencer: there is no forced exit, and `NoProof` is still accepted.
    - A portal pause can halt everything for up to 30 days.

### 1.12 Probe details (testnet, throwaway)
- Account `0xd74efd92621128527a3ee76db45dbe77a77df2db` (generated, faucet-funded).
- Deposit tx `0xd00c7579b281d3b1d9c16edbece6b090529f7c174254ff8a475722d9d1d8fd6d` (success).
  `lastProcessedDepositNumber` went 516176 → 516177, with no `DepositBounceBack` after about 3 minutes.
- Reading the balance through `api.tempo.xyz/rpc/1424310003` with only `X-Authorization-Token` returned 502.
- Scripts: `/private/tmp/claude-501/s/984868446940/scratchpad/zprobe/`.

### 1.13 Related: private agent payments
- `mppx` `tempo.charge({ zones: [2] | [3] | true })` accepts MPP charges paid from a Zone balance (push mode, no
  splits). The server sees a `senderTag`, not the payer address.
- Tempo ID (`mppx/extensions/identity/tempo`) verifies signed-in payers, but it cannot be combined with zones.
  `/docs/agents/machine-payments/private-payments`
- This is relevant to Ren's MCP agent keys.

---

## 2. Earn

### 2.1 Model [doc `/docs/concepts/earn*`, `/docs/earn*`]
- **The parts.**
  - The vault takes deposits and redemptions and mints and burns shares.
  - The share token is a **non-rebasing TIP-20** (so TIP-403 applies).
  - The **engine** connects the vault to one venue.
  - The venue earns the yield.
  - Rewards are temporary.
- **Status: Live.** "A stablecoin on Tempo pays no yield by itself, and the protocol pays none." TIP-20 protocol
  rewards were switched off in T7 (Jul 9, 2026) and accrual stopped in T8.
- **Is it ERC-4626?** The vault itself is Tempo's own "EarnVault", with `redeem(uint256 shares, address recipient,
  uint256 minAssets)`, which "differs from the ERC-4626 signature". The *engine* type `erc4626` connects to any
  ERC-4626 venue, such as a Morpho vault.
- **Engine types.** `erc4626` is live. Veda BoringVault and PropAMM engines are options; the PropAMM engine is
  "experimental".
- **Engine migration.** The operator can swap engines. The vault address, share token and balances stay the same.
- **Strategy categories Tempo lists:** U.S. Treasuries, institutional credit, collateralized lending.

### 2.2 Who curates
- `verified: true` means the vault is in "Tempo's curated Earn registry, not a risk rating or a guaranteed return".
- "Use the vault address and network agreed for your integration. Contact Tempo to discuss which vaults fit."
- There is **no list-vaults endpoint** in the API: you need the vault address.
- Strategy operators "agree the engine interface and deployment with Tempo" (`/docs/earn/providers`).
- **Self-deploy is possible (experimental):** canonical factory pairs.
  | Network | Engine factory | Earn factory |
  |---|---|---|
  | Mainnet | `0xd43D00981222a8db444A528E69f19E3cE5A7D2Ff` | `0x3085A8003f340CD51C72D9e1a1298CDafB171B02` |
  | Testnet | `0x0d57c10249eb3a92b7d81bBA6221F80F2865448A` | `0x1de6B233984583F4d936ae4265f3b60282b70cc6` |

  viem has `earn.deployErc4626StackSync`. The factory drops the share token's admin role, so pass a whitelist
  `transferPolicyId` at deploy time if access must be restricted. `/docs/guide/earn/deploy-an-earn-stack`,
  `/protect-an-earn-vault`

### 2.3 Live vaults and yields [live, Earn API, 2026-12-17 03:30Z]
| Vault | Address | Access | Net APY (7d) | Vault APY | TVL | Share price | instantLiquidity |
|---|---|---|---|---|---|---|---|
| Tempo OUSD Vault | `0x770c011b436de8f56a8667cc337ad98aae3ccbe7` | **allowlisted** | **7.00%** (target) | 3.72% + 3.28% boost APR | $563,244 | 1.004464 | **0** |
| Tempo OUSD Vault (2nd) | `0x23D26636B00195204D25F85Bb3FF692Cd68DD7ce` | allowlisted | 5.13% | 5.13% | $27.97M | 1.008459 | **0** |

- First vault:
  - share token `senOUSDmainE` `0x20c000000000000000000000fdc779bb824b4907`
  - engine `0xa01dd931…5b53`
  - venue: Sentora OUSD Main (a Morpho vault) `0x0d136e26b4d9e4836fc5cb202baeb49cb6f5df48`
  - The depositor-boost campaign runs **Nov 5, 2026 → Feb 1, 2027** with a 7.00% target, paid as shares from
    Merkle roots.
- Both vaults:
  - `feesActive: false`, `asyncRedeem: false`, `privateRouting: false`
  - `redeem`, `exactWithdraw` and `inKindDeposit` are all true
- **`instantLiquidity` = "0" on both today.** The API defines it as "Assets the venue would release right now",
  and `null` would mean unknown. So an immediate redemption could revert now. Check this before showing funds as
  "available".
- Testnet:
  - "Tempo PathUSD Vault" `0x20147491b5701dea880263241c335caca9be326d`, open access
  - share token `tePATHE` `0x20c0000000000000000000006ac30cbdea0747fa`
  - engine `0x49c4600b…6a26`
  - API APY 0%; the demo describes a 5% test pool.

### 2.4 Risks [doc]
- Venue losses: share price can fall; "a loan can still lose money if its collateral falls in value too fast".
- Liquidity: immediate redemption reverts if the venue is short. **No mainnet vault offers queued redemption yet.**
- Rates are observed over windows (1h/1d/7d/30d), not promised, and boosts end on their end date.
- Fees: the Earn fee applies only above the high-water mark and is paid by minting shares: a fixed fee for up to 4
  recipients, or an excess-return fee over a target. Venue and provider fees are separate.

### 2.5 Earn API [doc `/docs/api/earn`; 9 operations, 5 open to anonymous callers]
- `GET /v1/earn/vaults/{vaultId}`
  - `?chainId=mainnet|testnet|<id>`
  - `&include=access,apy,capabilities,tvl,zones,token.logoUri`
  - `&apy.window=`
- `GET /v1/earn/vaults/{vaultId}/positions/{address}`: `shareBalance`, `value`, `valueToken`.
- `GET /v1/earn/addresses/{address}/positions`: includes Zone positions, but without earnings.
- `GET /v1/earn/vaults/{vaultId}/earnings/{address}`: `status: incomplete_cost_basis` means "unavailable".
- `GET /v1/earn/vaults/{vaultId}/share-prices`: daily history.
- `GET /v1/earn/vaults/{vaultId}/fee-accruals`
- `GET /v1/earn/transactions/{senderTag}`: private (Zone) Earn; returns `l1Execution` and `zoneDeposit`.
- `GET`/`POST /v1/earn/rewards/eligibility`: register wallets for the depositor boost. **"only registered wallets
  earn"**. Needs the `rewards:read` / `rewards:write` scopes, granted on request.
- The API only reads. Writes go through viem `client.earn.*` or direct calls.

### 2.6 Wallet integration (what Ren would build)
1. **Choose and check the vault.** Read the vault and check: `assetToken`, `access.status`
   (open or allowlisted), `capabilities.deposit`, `state.depositsPaused == false`, `isSynced`.
2. **Deposit.**
   - `client.earn.depositSync({ vault, assetAmount, shareAmountMin })` approves and deposits in one atomic
     Tempo transaction.
   - Quote with `Actions.earn.deposit.simulate`, then `EarnShares.minimumOutput(quoted, 50)` for 0.5% slippage.
   - `recipient` lets you deposit for another address.
   - The fee payer can sponsor it.
3. **Show the balance.** Show position *value*, never the share count. Keep "position value", "available to
   withdraw" and "pending withdrawal" separate.
4. **Exit.**
   - `client.earn.redeemSync({ vault, shareAmount, slippageBps })`, or `withdrawExactSync` for an exact amount.
   - To pay from Earn, redeem first and confirm the funds arrived.
5. **Rewards.** Register each wallet for the boost (`rewards:write`), and show boost APR apart from the vault APY.
6. **Revenue share.** Ren can be a fee recipient: "Contact Tempo to configure fee recipients".
7. **Private Earn.**
   - From a Zone, through an org-checked router (`revealOrg`, T15).
   - Testnet values: router `0xD8aBaB19daba6CC624f0E5780c0A8660C5C96Bd8`, vault `0x46b81bdFA3f184CC1c02BBbd45eaa3E3dAa25cD9`.
   - The API reports `privateRouting:false` for that testnet vault anyway.
   - Vaults with queued redemption cannot serve a Zone.
8. **The catch for Ren.** Both mainnet OUSD vaults are allowlisted, so Ren needs Tempo to admit its users, or Ren
   deploys its own vault.

---

## 3. Routes and propAMMs

### 3.1 What Routes is [doc `/docs/routes*`]
- **Status: Beta.** Routes moves stablecoins between Tempo and other networks, plus same-chain FX and RWA swaps on
  Tempo.
- Funding methods:
  - **Transfer:** the app signs the source calls.
  - **Deposit address:** any wallet or exchange pays a reusable address.
  - **Universal deposit address:** one address that takes deposits from several chain families.
  - **Authorization transfer:** the payer signs a Permit2 or EIP-3009 message and Routes pulls after delivery.
- It is a quote-and-prepare service: "Does the Tempo Routes API Execute a Transfer? No."
- **Providers are abstracted.** The quote takes `priority=price|speed`; `speed` allows terms up to 10 bp worse,
  and the docs mention "a provider … below its monthly volume commitment". So Routes is an aggregator over bridge
  providers.
- Routes does **not** deliver into vaults or Zones:
  - `POST /v1/routes/transfers/vault` and `POST /v1/routes/transfers/zone` exist but return **HTTP 501**.
  - Deliver to a Tempo account, then deposit.

### 3.2 Coverage [live: `GET /v1/routes`, no key, 140 routes]
- 134 mainnet routes and 6 testnet routes. The docs build listed 133.
- Source chains:
  | Chain | Routes |
  |---|---|
  | Tempo | 47 |
  | Base | 11 |
  | Ethereum | 9 |
  | Optimism | 8 |
  | Polygon | 8 |
  | Monad | 8 |
  | Arbitrum | 8 |
  | BNB | 8 |
  | Solana | 8 |
  | Avalanche | 4 |
  | Arc | 4 |
  | HyperEVM | 4 |
  | Tron | 4 |
  | Stellar | 3 |
  | Tempo Testnet | 6 |
- Destinations: Tempo 100, then Ethereum/BNB/Solana 6 each, Polygon/Base/HyperEVM/Stellar/Tron 3 each, Monad 1.
- Tempo-side assets:
  - OUSD `0x20c0…6a37da5c996874be`
  - pathUSD
  - USDC.e
  - USDT0
  - EURC.e `0x20c0…1621e21f71cf12fb`
  - USDY (Ondo) `0x20c0…d479b9f6ec0ceff9`
  - PRIME (Hastra) `0x20c0…58d0b8b2cfdb358c`
- **Monad:**
  - `eip155:143/usdc-eip155:4217/ousd`: transfer (exactSource) and deposit address, with 1:1 fee coverage on all
    methods.
  - Monad USDC and USDT → pathUSD, USDC.e and USDT0 on Tempo: deposit address only, with fee coverage.
  - **Tempo → Monad: only `eip155:4217/ousd-eip155:143/usdc`, transfer only, no fee coverage.**
- Changes since the docs build:
  - Added: PRIME ↔ OUSD and USDC.e routes; testnet AlphaUSD ↔ pathUSD, tEUR and tARS routes.
  - Removed: OUSD, USDC.e and USDT0 → pathUSD on Tempo.
- Route IDs look like `eip155:8453/usdc-eip155:4217/ousd`. Match tokens by `tokenKey`, never by symbol.

### 3.3 API [doc `/docs/api/routes*`, `/docs/routes/quotes`, `/transfers`, `/deposit-addresses`, `/delivery`, `/subsidies`]
- **Scopes.** `routes:read` (self-serve). **`routes:write` is on request** (Console Routes page). `data:read` for
  the directory.
- **Endpoints.**
  - Directory: `GET /v1/routes` (anonymous allowed; limit 5–100).
  - Transfers:
    - `GET /v1/routes/transfers/quote`: params `sourceChain`, `sourceToken`, `destinationChain`,
      `destinationToken`, `amount` (base units), `mode=exactSource|exactDestination`, `sender`, `recipient`,
      `refundAddress`, `slippageBps`, `priority`, `subsidize`. Limited to 40 requests/min per key.
    - `POST /v1/routes/transfers` (`idempotency-key` required; replays for 24h). Returns `rtr_…` and an `action`
      of type `evm:calls`, `tron:calls`, `stellar:xdr`, `solana:transaction` or `evm:typedData`. Only this
      response contains `action`.
    - `POST /v1/routes/transfers/{id}/source-transactions` (up to 10 hashes).
    - `POST /v1/routes/transfers/{id}/authorization`: in the docs, absent from the OpenAPI document.
    - `GET /v1/routes/transfers/{id}` and `GET /v1/routes/transfers`
  - Deposit addresses:
    - `GET /v1/routes/deposit-addresses/quote` (indicative; repriced on arrival)
    - `POST /v2/routes/deposit-addresses` (`refundAddresses` per chain family; entries `rda_…`; 10/min shared)
    - `GET /v2/routes/deposit-addresses[/{id}]`
    - `POST /v2/routes/deposit-addresses/{id}/reconcile` (10/min)
    - `GET /v1/routes/deposits[/{id}]`
  - Org settings: `GET`/`PUT /v1/orgs/{orgId}/routes-subsidy`, `GET /v1/orgs/{orgId}/routes-access`.
- **States.**
  - Transfers: `awaiting-source`, `processing`, `delivered` (authorization transfers), `completed`, `error`,
    `action-required`, `expired`, `refunding`, `refunded`.
  - Deposits: `detected`, `bridging`, `settling`, `completed`, `action-required`, `refunding`, `refunded`.
  - Webhooks: `routes:transfer.updated` (dedupe by `data.version`) and `routes:deposit.updated` (by `data.updatedAt`).
- **Fees.** "Quote-based, dynamic pricing." The cost combines liquidity/routing cost, chain settlement cost and the
  market FX rate.
  - Transfer quotes are binding: `destinationAmountMin` until `quote.expiresAt`.
  - Deposit quotes are indicative, and `destinationAmountMin` may be 0.
  - The `fees` array lists only separately billed items; deductions are already in `destinationAmount`.
- **1:1 delivery (subsidy).** Send `subsidize: true` on both the quote and the create.
  - Paid by the org (lifetime USD budget plus a per-transfer cap, billed) or by Tempo (`managedByTempo`).
  - Transfers: `exactSource` only.
  - Errors: `routes_subsidy_not_enabled`, `routes_subsidy_budget_exhausted`.
- **FX routes** (OUSD↔EURC.e and others):
  - only accounts on a propAMM account list can swap
  - `recipient` must equal `sender`
  - quotes last seconds
  - the price is in the amounts, with no separate fee
  - errors are `404 quote_not_available`

### 3.4 propAMMs, and how they differ from the enshrined DEX [doc `/docs/routes/propamm`, gh `tempoxyz/tempo-propamm`]
- A propAMM is a single market maker trading its own inventory with **listed takers**. There are no LPs, no LP
  shares, no public deposits, and no curve. Routes fills its FX and RWA routes from them.
- **Tempo PropAMM (`Venue`, "v2")**
  - The maker posts a mid price plus ladders: up to 10 levels per side, up to 256 ladders per pair.
  - The spread is the whole cost.
  - Fills are all-or-nothing.
  - Stale-quote controls: quote expiry, listed pairs, a priority-fee cap (default 10 gwei when on), and a mid band.
- **Oracle PropAMM (`ManagedDirectPropAMM`)**
  - One oracle per pair. Adapters: USDY `0xa1e2D13c513907aaa5e771D792D908C98E146766` (18 decimals), PRIME
    `0x64672f045089AdDC26b2FE6e3E1D2AD4DAc91A61` (8 decimals).
  - The docs say "no fee". The README says there is an optional fee hook (0% default, 10% max).
- **Access.**
  - Pair modes: Closed, Listed or Open. Open can only be set while the pool is paused.
  - Each pair has a home list (sponsor 0) plus **sponsor lists**: a fintech keeps its own users' list, edited via
    `POST /v1/prop-amms/{address}/access/prepare` (scope `propamm:write`, up to 50 accounts per request). Lists are
    public onchain addresses.
- **Settlement.** Through a Settler, one pool per call, no multi-hop. Approve the exact amount in the same
  transaction, because access-key spending limits are charged at approve time.
- **Mainnet addresses.**
  | System | Contract | Address |
  |---|---|---|
  | v2 | VenueFactory | `0x7b71Cd1F47EB6b98fD5aF5167872ce378fc7136b` |
  | v2 | Settler | `0xDD683c32d7379a8353b5b23E9a8159A2831F65b6` |
  | v2 | Implementation | `0xEc207E702C5eEC03b79fb687e82049ed60BF64F3` |
  | Managed | PoolFactory | `0x61e5C6b8B737930d07025eC88B34B307F61e162c` |
  | Managed | Settler | `0xf8Ed0Ed4D960f1F400400dA717Aba69708049595` |
  | Managed | Implementation | `0xa12a02d2917c4EFb4d4BFAf2fCca17c7Ab55215b` |
  | Testnet v2 (older build) | Factory | `0x8a928226A135bAb97956FAB313a2fa407bE6a7A3` |
- The README says the managed core was deployed on Moderato on Dec 8; the docs say it has "no recorded testnet
  deployment".
- v1 `DirectPropAMM` was retired on Dec 15.
- Audits: Sigma Prime, 2026-08 (propAMM + Earn v2.0), 2026-10 (v2 v2.1), 2026-11 (managed v1.0).
- Anyone can create a pool, so factory origin is not an endorsement. There is no onchain registry.

| | PropAMM pool | Enshrined Stablecoin DEX |
|---|---|---|
| Liquidity | One maker's inventory | Resting orders on shared books |
| Takers | Listed accounts (unless Open) | Anyone |
| Pairs | Any, across currencies and RWAs | Stablecoins of one currency |
| Price | Maker ladder or oracle | Fixed price grid |
| Contract | One per maker | One precompile |

- Exchange API for the DEX: `POST /v1/exchange/quotes`, then `/execute`. These return unsigned approve + swap calls
  and never submit.

---

## 4. Tempo API platform

### 4.1 Base, auth, keys [doc `/docs/api/overview`, `/authentication`, `/conventions`, `/console/api-keys`]
- **Base URL `https://api.tempo.xyz`:**
  - `/v1` (REST)
  - `/v2` (second versions, e.g. Routes deposit addresses)
  - `/rpc`, `/rpc/mainnet`, `/rpc/testnet`, `/rpc/{chainId}` (JSON-RPC proxy, including Zones)
- OpenAPI: `https://api.tempo.xyz/openapi.json`. MCP server: `https://tempo.com/mcp`, which can create production
  keys via `api_keys_create`; those expire after 30 days.
- Typed TypeScript client: **`tapimo`** (Hono-based).
- **The API is not stable yet:** "Endpoints are not yet stable and may change without notice."
- **Credentials.**
  - None: per-IP public quota.
  - `tempo-api-key: tempo:sk:…`, or `Authorization: Bearer …`.
  - MPP: `Authorization: Payment …`.
- **Environments.**
  - Production `tempo:sk:` works on any chain and defaults to mainnet.
  - Sandbox `tempo_sandbox:sk:` is non-mainnet only; pass `chainId=testnet`, otherwise mainnet returns
    `403 api_key_forbidden`.
  - Keys can carry IP allowlists (`403 api_key_ip_forbidden`).
  - The token is shown once and stored hashed.
- **Anybody can sign up** at tempo.com/console with an email.
- **Scopes** (self-serve unless marked):
  - `data:read`
  - `indexer:query`
  - `management:read`, `management:write`
  - `mpp:write`
  - `propamm:write`
  - `rewards:read`, `rewards:write` (on request)
  - `routes:read`
  - `routes:write` (on request)
  - `rpc-relay:read`, `rpc-relay:sponsor`
  - `webhooks:read`, `webhooks:write` (on request)
  - `zone-deposit-allowlist:write` (on request)
  - `zone:read`, `zone:write` ("once the organization's access is approved")

### 4.2 Endpoint groups (one line each; scope `data:read` and anonymous allowed unless noted)
- **Activities:** `GET /v1/addresses/{address}/activities`, `GET /v1/transactions/{hash}/activities`.
- **Balances:** `GET /v1/balances`, `/v1/addresses/{a}/balances[/{token}]`, `/v1/addresses/{a}/valuation`.
- **Blocks:** `GET /v1/blocks`, `/v1/blocks/{block}` (number, hash, tag or timestamp).
- **Transactions:** `GET /v1/transactions`, `/receipts`, `/{hash}`, `/{hash}/receipt`, `/v1/tokens/{token}/transactions`.
- **Transfers:** `GET /v1/transfers`.
- **Tokens:** `GET /v1/tokens`, `/{symbol}`, `/{token}`, `/{token}/holders`, `/{token}/logo`.
- **Verified tokens:** `GET /v1/verified-tokens`, `/currencies`, `/{address}`, `GET /v1/tokenlist`.
- **Policies:** `GET /v1/policies/{policyId}/members` (TIP-403 members).
- **Fee AMM:** `GET /v1/fee-amm/pools` (1 request/min), `/v1/fee-amm/mints`.
- **Exchange:**
  - read: pairs, depth, OHLC, orders, fills, swaps
  - `POST /v1/exchange/quotes` and `/quotes/execute` (unsigned calls)
- **Indexer:** `GET /v1/indexer/query`. Read-only SQL with ABI-signature CTEs and `live=true` SSE (30 min).
  Scope `indexer:query`. **No anonymous quota: anonymous calls always pay via MPP.** It is backed by `tidx`
  (PostgreSQL + ClickHouse, open source).
- **Earn:** see 2.5.
- **Routes:** see 3.3.
- **Prop AMM:** `/v1/prop-amms/{address}/…` for access reads, prepare, metadata, sponsors and references
  (`data:read`, `propamm:write`).
- **Zones:** `GET /v1/zones/deposits/{depositHash}`, `GET /v1/zones/withdrawals/{senderTag}` (`data:read`),
  `POST /v1/zone-delegations/{chainId}/accounts`, `GET /v1/orgs/{orgId}/zone-delegations`.
  Unlisted onboarding route: `PATCH /v1/zones/deposit-allowlist`.
- **MPP:** `POST /v1/mpp/validate`, `/v1/mpp/broadcast` (`mpp:write`).
- **x402:** `GET /v1/x402/supported`, `POST /v1/x402/verify`, `/settle`, `GET /v1/x402/payouts/{id}`,
  `/settlements/{tx}`.
- **Webhooks:** `/v1/webhooks` CRUD, `/event-types` (anonymous), `/{id}/deliveries`, `/{id}/ping`, retry, plus
  org-level `/v1/orgs/{orgId}/webhooks…`.
- **Management:** `/v1/orgs/*`, `/v1/me`, `/v1/scopes` (Console). Also:
  - billing, usage (requests, fee payer, sponsorships, routes)
  - spend-limit requests
  - verified-token requests
  - routes-access requests
  - perks
- **Other:** `POST /v1/faucet` (testnet, 3/min); `/gecko/*` (CoinGecko feed).

### 4.3 Webhooks [doc `/docs/api/webhooks-guide`, live `/v1/webhooks/event-types`]
- **Events:**
  - `block:created`
  - `log:emitted` (filter by address, topics or decoded args)
  - `token:transfer`
  - `transaction:included` (filter by sender, recipient, calldata, inner AA calls, fees, nonce)
  - `routes:transfer.updated`
  - `routes:deposit.updated`

  Set `chainId` in the body for Zones (e.g. `1424310003`). Omitting it means mainnet.
- **Headers:** `tempo-event-id` (`evt_<64hex>`), `tempo-event-type`, `tempo-signature: t=<unix>,v1=<hex>`.
- **Signature:** HMAC-SHA256 over `<t>.<rawBody>`, keyed by the *full* `whsec_…` string. Use a 300 s tolerance.
- **The secret** is returned once, in top-level `secret`. The Zones guide calls it `signingSecret`, so check the
  real response.
- **Delivery:** at-least-once, unordered, 10 s timeout.
- **Retries:** up to 30 attempts over about 25 h (5 s, 25 s, 125 s, 625 s, 3,125 s, then hourly).
- **Auto-disable** at 20 net failures.
- **Log:** 7-day delivery log with replay.
- **Rotation:** no rotation endpoint. Create a second subscription and overlap the two.

### 4.4 Rate limits and pricing [doc `/docs/api/rate-limits`, `/authentication`]
| Caller | Limit / 60 s | Over the limit |
|---|---|---|
| Anonymous | 20 per IP | `402` MPP challenge (or `429`) |
| Production key | 10,000 per scope | `402` MPP challenge (or `429`) |
| Sandbox key without billing | 20 per key | `429` + `Retry-After` |
| Console session | 1,200 per user | `429` |

- Exceptions:
  - `POST /rpc`: 20 requests/second anonymous
  - Routes quotes: 40/min per key
  - deposit-address creates: 10/min
  - reconcile: 10/min
  - faucet: 3/min
  - fee-amm pools: 1/min
- MPP over quota: a session costing **$0.0001 per request**, suggested deposit $0.01, settled in pathUSD or OUSD
  (testnet stablecoins on testnet).
- Billing: Stripe payment method per environment, an optional monthly spend limit, and a per-transaction
  "sponsorship limit". **Mainnet sponsorship needs active billing** (otherwise `billing_required`). No price list
  for sponsorship is published.

### 4.5 Hosted RPC relay and fee sponsorship [doc `/docs/guide/payments/sponsor-user-fees`, `/docs/api/rpc`]
- **Fee Payer API:** JSON-RPC relay at **`https://api.tempo.xyz/rpc/sponsor`**.
  - It fills, sponsors and broadcasts every transaction with `feePayer: true`, and forwards everything else.
  - Needs `rpc-relay:read` + `rpc-relay:sponsor`.
  - Testnet works immediately; mainnet works once billing is active.
  - It sponsors configurable (multi-owner) accounts.
- **Public keyless testnet relay:** `https://sponsor.moderato.tempo.xyz`. It requires a validity window of at most
  one hour; `--tempo.expires 300` is the cast limit.
- **Self-hosted:** viem `Relay` + the `Relay.feePayer` plugin with a `validate(request)` policy. A rejection returns
  "Sponsorship rejected.".
- Sponsorship covers the network fee only. A reverted-but-included transaction still costs the payer.
- `/rpc` (proxy) is "Not part of the stable API contract; best-effort". Size caps: 64 KiB for Zone and anonymous
  requests, 16 MiB otherwise, 100-call batches. Direct node RPCs: `https://rpc.tempo.xyz` (4217) and
  `https://rpc.moderato.tempo.xyz` (42431).

---

## 5. What Ren should adopt, ranked against the limited-key spending moat

1. **Routes deposit addresses and transfers, with 1:1 subsidy, for "add money from any chain" and "cash out to any
   chain".**
   - Biggest user-visible gain; it replaces bespoke bridging.
   - Use a universal deposit address per user, refunding to the user's own address.
   - Includes Monad USDC → OUSD with fee coverage.
   - Ask for `routes:write` and subsidy terms. Credit only on `completed`, via the webhook.
2. **Tempo webhooks (`token:transfer`, `routes:*`) in place of polling.** Self-serve except `webhooks:write`
   (on request). Dedupe on `tempo-event-id`.
3. **Earn as a "savings" balance.**
   - Show value, net APY and the boost separately.
   - Register users for the boost.
   - Gate exits on `instantLiquidity` and `capabilities`.
   - Blocked on the allowlist for the OUSD vaults, so ask Tempo. Also ask to be a fee recipient (revenue share).
4. **Hosted Fee Payer API as a fallback or overflow for Ren's own relay.** Keep Ren's relay as the policy point:
   it enforces per-key limits, which is the moat. The Tempo relay has only org-level caps.
5. **Zones, mainnet private balances.**
   - Strategic, and impressive to Tempo, but gated: onboarding, Ren doing KYC, a DLUSD-only token list, allowlisted
     senders and destinations, and T15 for P2P.
   - In-zone key scopes and limits are not live, so the moat cannot extend inside a Zone yet.
   - Do now: port Ren's zone code from Zone A's legacy runtime to Zone 3 + the `current` runtime + viem ≥ 2.58,
     drop `revealTo`, and adopt `zone_estimateWithdrawalFee`.
   - Then demo same-org P2P on testnet after Jan 7, 2027.
6. **Private MPP charges from Zones (`mppx` `zones: [...]`)** for agent payments, once Zones are live for Ren users.
7. **propAMM sponsor list.** Only if Ren offers FX (EURC.e) or RWAs (USDY, PRIME): Ren could run its own sponsor
   list of users. Low priority.
8. **Indexer SQL (`indexer:query`)** for analytics and history backfill. Low priority; Ren has its own watcher.

## Doc vs code / doc vs live discrepancies found
- `revealTo`: documented throughout, but rejected from T15 by TIP-1202 (tempo#9883).
- Oracle PropAMM fee: docs say "no fee"; the README has an optional fee hook (0–10%).
- Managed propAMM testnet: docs say not deployed; the README says Moderato, Dec 8.
- Webhook secret field: `secret` (webhooks guide) vs `signingSecret` (Zones guide).
- `POST /v1/routes/transfers/{id}/authorization`: in the docs, missing from the OpenAPI document.
- The Routes directory has drifted from the docs (140 live routes vs 133 listed; pathUSD destinations removed).
- Zone token-only RPC via api.tempo.xyz returns 502 today, though the docs and the error text say it is supported.
- The testnet private-Earn vault `0x46b8…` reports `privateRouting: false`, even though the Zone guide uses it.
