# Tempo: every TIP and the network-upgrade history

As of 2026-12-17. Sources, all local and read-only:
- TIPs: `tempo-repo/tips/*.md` at repo commit c600587 (2026-12-16): 76 TIP files plus `tip_template.md`, and `tips/verify/` (reference Solidity for TIP-1034 and TIP-1091).
- Docs: `pages/docs__protocol__upgrades*.md` (upgrade schedule, network-upgrades changelog, node-releases), `pages/docs__guide__node__upgrade-cadence.md`, `pages/docs__protocol__transactions__AccountKeychain.md`.
- Audits: `tempo-repo/audits/*.pdf`. The front matter of each was read: scope, dates and finding counts.

Names: **Moderato** is testnet. **Presto** is mainnet. A hardfork is called "T<n>". A node release is "v1.x.y", tagged `tempo/v1.x.y` from v1.17.0 on.
Anything marked **(inferred)** is my reading, not a quoted source.

---

## 0. Quick reference

**Units**
- Gas prices are in **attodollars**: 10^-18 USD per gas.
- TIP-20 amounts are **microdollars**: 6 decimals.
- Fee in token base units = `ceil(gasLimit * maxFeePerGas / 10^12)`.

**Transaction type `0x76` (TIP-0001)**
- Fields: `chain_id`, `max_priority_fee_per_gas`, `max_fee_per_gas`, `gas_limit`, `calls: Vec<Call{to,value,input}>`, `access_list`, `nonce_key: U256`, `nonce: u64`, `fee_token: Option<Address>`, `fee_payer_signature: Option<Signature>`, `valid_before`, `valid_after`, `key_authorization: Option<SignedKeyAuthorization>`, `aa_authorization_list`.
- The sender signs a hash with domain byte `0x76`. A fee payer signs with magic byte `0x78`.
- When a fee payer is present, `fee_token` is encoded as `0x80` in the sender's hash.
- The fee payer signature is secp256k1 only.

**Signature encodings**

| Type | Prefix | Size | Since |
|---|---|---|---|
| secp256k1 | none | 65 B | T0 |
| P256 | `0x01` | 130 B, includes a `pre_hash` flag | T0 |
| WebAuthn (passkey) | `0x02` | 129–2049 B | T0 |
| Keychain V1 | `0x03` + `user_address` + inner signature | variable | T0; rejected from T1C |
| Keychain V2 | `0x04` | variable | only form accepted after T1C |
| Configurable account | `0x05` | variable | T14 |
| SLH-DSA-SHAKE-128s | `0x06` | 7,889 B | T15 |
| ML-DSA-65 | `0x0a` | 5,262 B | T15; TIP-1193 is not in the local repo |

**Intrinsic gas**
- secp256k1: 21,000. P256: 26,000. WebAuthn: 26,000 plus calldata.
- A keychain signature adds 3,000.
- A new nonce key adds 22,100. An existing nonce key adds 5,000.

**System addresses**

| Address | What it is |
|---|---|
| `0xAAAAAAAA00000000000000000000000000000000` | AccountKeychain (access keys) |
| `0x4E4F4E4345000000000000000000000000000000` | Nonce manager (2D nonces) |
| `0xfeec000000000000000000000000000000000000` | FeeManager / FeeAMM |
| `0xdec0000000000000000000000000000000000000` | StablecoinDEX |
| `0x403C000000000000000000000000000000000000` | TIP-403 policy registry |
| `0x5165300000000000000000000000000000000000` | SignatureVerifier (TIP-1020) |
| `0xFDC0000000000000000000000000000000000000` | AddressRegistry (virtual addresses, TIP-1022) |
| `0xB10C000000000000000000000000000000000000` | ReceivePolicyGuard (TIP-1028) |
| `0x4D50500000000000000000000000000000000000` | TIP20ChannelReserve ("MPP" channels, TIP-1034) |
| `0x1060000000000000000000000000000000000000` | Storage credits (TIP-1060) |
| `0xAACC000000000000000000000000000000000000` | Configurable-account precompile (TIP-1107/1113) |
| `0xCCCCCCCC00000000000000000000000000000001` | ValidatorConfigV2 (TIP-1017) |
| `0xC077E00000000000000000000000000000000000` | CurrentCommittee (TIP-1070) |
| `0x5AF2000000000000000000000000000000000000` | ZoneFactory (TIP-1091) |
| `0x5AD1000000000000000000000000000000000000` | ZonePortal implementation |
| `0x5AD0…` + zoneId | Zone portals; the first is `0x5AD0000000000000000000000000000000000001` |
| `0x5a56000000000000000000000000000000000000` | Zone verifier |
| `0x5A4d000000000000000000000000000000000000` | Zone messenger |

**Zone-side predeploys**

| Address | What it is |
|---|---|
| `0x1c00000000000000000000000000000000000001` | Native inbox |
| `0x1c00000000000000000000000000000000000003` | ZoneIdentity (TIP-1180) |
| `0x1C00000000000000000000000000000000000005` | Zone registry (TIP-1094) |

**Tokens**
- TIP-20 address prefix: `0x20C000000000000000000000`.
- pathUSD: `0x20c0000000000000000000000000000000000000`.
- OUSD: `0x20c0000000000000000000006a37da5c996874be`.

---

## 1. Every TIP

Status values come from each TIP's frontmatter:
- "Mainnet" means it has activated on Presto.
- "Scheduled" means it ships in the next fork, T15.

| TIP | Title | Status | Hardfork | What it means for a wallet or payments app |
|---|---|---|---|---|
| 0000 | TIP Process | Approved | n/a | Lifecycle from Draft to Mainnet. Read a TIP's `status` and `protocolVersion` before you build on it. |
| 0001 | Tempo Transaction | Mainnet | T0 | Type `0x76`: batched `calls`, 2D and expiring nonces, `fee_token`, `fee_payer_signature` for sponsorship, P256/WebAuthn passkeys, and `key_authorization` that grants an access key inline. Parts are stale: it still shows the `chain_id 0` wildcard and Keychain `0x03`, both removed at T1C. |
| 1000 | State Creation Cost Increase | Mainnet | T1 | A new storage slot or account costs 250,000 gas. Contract code costs 1,000 gas/byte plus 500,000 base. The first transfer to a fresh address is expensive, so price it into sponsorship budgets. |
| 1001 | Place-only mode for next quote token | Draft | not scheduled | DEX: open pairs against a token's staged next quote token. No wallet impact yet. |
| 1002 | Prevent crossed orders, same-tick flips | Cancelled | (was T5) | Superseded by TIP-1030. |
| 1003 | Client order IDs | Draft | not scheduled | DEX: client-chosen order IDs for idempotency. Useful for a swap or limit-order UI if it ships. |
| 1004 | Permit for TIP-20 | Mainnet | T2 | EIP-2612 `permit(owner, spender, value, deadline, v, r, s)`, `nonces(owner)`, `DOMAIN_SEPARATOR()`. The domain is the token's `name()` with version `"1"`. Gives gasless approvals, and lets you sweep an address that has never sent a transaction. From T2 it rejects an ecrecover result of `address(0)`. |
| 1005 | Fix ask swap rounding loss | Draft | not scheduled | DEX rounding fix (dust on ask partial fills). |
| 1006 | Burn At for TIP-20 | Mainnet | T12 | `burnAt(address from, uint256 amount)` with `BURN_AT_ROLE`; emits `BurnAt`. An issuer can burn from any unprotected account. A wallet should show this as an issuer action. |
| 1007 | Fee Token Introspection | Backlog | TBD | `getFeeToken` on FeeManager, so contracts can read the current transaction's fee token. Not live. |
| 1009 | Expiring Nonces | Mainnet | T1 | `nonce_key = uint256.max` plus `valid_before`. Replay protection is by transaction hash, not a sequence. Window was 30 s; 300 s from T11. Ideal for parallel, fire-and-forget payments. |
| 1010 | Mainnet Gas Parameters | Mainnet | T1 | Base fee 2×10^10 attodollars, about $0.001 for a 50k-gas transfer. Block limit 500M (non-shared 450M, of which general non-payment transactions may use at most 30M; shared/subblocks 50M). Transaction cap 30M. Target about 20k TPS at 500 ms blocks. |
| 1011 | Enhanced Access Key Permissions | Mainnet | T3 | Periodic limits `TokenLimit{token, amount, period}`; call scopes `CallScope{target, selectorRules}`; recipient allow-lists `SelectorRule{selector, recipients}`. This is the core of a "card with a limit" key. |
| 1015 | Compound Transfer Policies | Mainnet | T2 | TIP-403 policies with separate sender, recipient and mint-recipient rules (`createCompoundPolicy`, `isAuthorizedSender`, `isAuthorizedRecipient`, `isAuthorizedMintRecipient`). A transfer can fail on the recipient side, so check before sending. |
| 1016 | Exempt Storage Creation from Gas Limits | Backlog | TBD | Reservoir model (EIP-8037): storage gas is charged but does not count against limits. Not live. |
| 1017 | Validator Config V2 | Mainnet | T2 | Validator management precompile `0xCCCC…0001`. Operators only. |
| 1020 | Signature Verification Precompile | Mainnet | T3 | `recover`/`verify` for every Tempo signature type on chain (3,000 or 8,000 gas plus input); later `verifyKeychain` and `verifyConfigurableAccount`. Lets contracts check passkey signatures. |
| 1022 | Virtual Addresses (deposit forwarding) | Mainnet | T3 | Per-user deposit addresses that forward TIP-20 to a master wallet with no sweep. Layout `[masterId 4B][0xFDFDFDFDFDFDFDFDFDFD][userTag 6B]`. Details in section 4. |
| 1026 | Token Logo URI | Mainnet | T5 | On-chain `logoURI` (at most 256 bytes; https, http, ipfs, data); event `LogoURIUpdated`. Wallets can draw token icons from the chain. |
| 1028 | Address-Level Receive Policies | Mainnet | T6 | A receiver chooses which senders and tokens it accepts (`setReceivePolicy`). Blocked funds are held in ReceivePolicyGuard and claimable by receipt. A send UI needs three outcomes: Failed, Credited, Held. |
| 1030 | Allow same-tick flip orders | Mainnet | T5 | DEX: `flipTick` may equal `tick`. |
| 1031 | Consensus context in block header | Mainnet | T4 | `TempoHeader` gains `consensus_context{epoch, view, parent_view, proposer}`. Indexers only. The v1.6.0 notes list it under T3; its frontmatter and the docs say T4. |
| 1033 | Two-Hop FeeAMM Routing | Mainnet | T5 | Fee conversion falls back to user token → pathUSD → validator token when the direct pool is thin. M=0.9970, about 30 bps per hop, so about 60 bps for two hops **(inferred from M)**. Users can pay fees in more stablecoins. |
| 1034 | TIP-20 Channel Reserve | Mainnet | T5 | Enshrined payment channels (the MPP rail). `open/topUp/settle/close/requestClose/withdraw`, EIP-712 `Voucher(bytes32 channelId,uint96 cumulativeAmount)`. Up to 72% gas cut (open 1,055,229 → 294,425 gas). Runs on the payment lane. |
| 1035 | Implicit Approval List | Mainnet | T5 | FeeManager, StablecoinDEX and the channel reserve can pull TIP-20 without `approve` (`AddressRegistry.isImplicitlyApproved`). One fewer signature in swap and channel flows. |
| 1036 | T2 Meta TIP | Mainnet | T2 | 14 audit fixes. Keychain admin calls must come from `tx.origin`. Self-sponsored fee-payer signatures are rejected. `getRemainingLimit` returns 0 for revoked keys. The unused-gas part of a fee is refunded to the key's spending limit. |
| 1038 | T3 Meta TIP | Mainnet | T3 | New `authorizeKey` selector (`0x980a6025`, tuple `KeyRestrictions`). The old `0x54063a55` reverts with `LegacyAuthorizeKeySelectorChanged`. Access keys cannot CREATE. Zero `valid_before`, `valid_after` or expiry is rejected. Refunds are clamped. |
| 1042 | FeeAMM TIP-403 Policy Exemptions | Mainnet | T8 | Fee collection no longer fails because the FeeAMM address is blocked by a token's policy. LP mint and burn are now policy-gated. |
| 1045 | Payment Transaction Classification | Mainnet | T5 | Consensus rule for the payment lane: an allow-list of TIP-20 and channel selectors, an empty access list, no authorization lists, and `key_authorization` of 1024 bytes or less. Plain wallet payments get reserved blockspace. |
| 1046 | T4 Meta TIP | Mainnet | T4 | Audit fixes. A key authorization with scopes pays a surcharge of `5_000 + 7_000*S + 7_000*K + 5_000*W`. |
| 1047 | No code at TIP-20 prefix | Draft | tbd | Would reject CREATE and EIP-7702 delegations into the `0x20C0…` range. |
| 1049 | Admin Access Keys | Mainnet | T6 → removed T14 | `authorizeAdminKey`, `isAdminKey`, `is_admin` in the RLP. **Removed at T14** by TIP-1137. Do not build on it. |
| 1053 | Witnesses in Key Authorizations | Mainnet | T5 | Optional `witness: bytes32` in `key_authorization`. One passkey prompt can both log in and grant a key. The witness can be burned to revoke an unsubmitted grant. |
| 1056 | Same order ID on flip | Mainnet | T5 | DEX: a flipped order keeps its ID; emits `OrderFlipped`. |
| 1057 | T5 Meta TIP | Mainnet | T5 | T5 bundle: audit fixes and infrastructure. |
| 1059 | Discounted Pure Payment Transfers | Withdrawn | (was T6) | Would have priced plain transfers at 1.2×10^10. TIP-1067's cap did that instead **(inferred)**. |
| 1060 | Storage Credits | Mainnet | T7 | Deleting a slot earns a credit (`STORAGE_CREDIT_VALUE` 245,000, plus 5,000 residual). Modes `Refund`/`Preserve`/`Direct`. Precompile `0x1060…`: `balanceOf`, `modeOf`, `budgetOf`, `setMode`, `setBudget`. Repeat payees and channels get cheaper. |
| 1062 | Versioned DEX order storage | Mainnet | T8 | DEX storage layout, versioned. |
| 1064 | StablecoinDEX order storage credits | Mainnet | T7 | Order storage costs fall on the maker; credits are reused. |
| 1065 | TIP-20 balance slots as user state | Withdrawn | (was T6) | Not pursued. |
| 1067 | Dynamic Base Fee | Mainnet | T7 | EIP-1559-style base fee clamped to [6×10^8, 1.2×10^10] attodollars/gas, 10,000,000-gas target, max change 1/8 per block. A 50k-gas transfer costs about $0.0006 at the cap and about $0.00003 at the floor. Do not hard-code fee estimates. |
| 1070 | Current Committee State | Mainnet | T8 | `getCommitteeMembers()` at `0xC077E…`. Infrastructure. |
| 1075 | Deprecate TIP-20 Rewards | Mainnet | T7 (phase 1), T8 (final) | Rewards streams are off; settled claims are kept. Do not build "earn" on TIP-20 rewards. |
| 1087 | V2 DEX order storage with book indexes | Mainnet | T8 | DEX: compact orderbook index (`setBookIndex`). |
| 1088 | Unify quote/swap fill logic | Mainnet | T12 | DEX quote now equals swap result (no drift); adds `getTickLevel`. Tick totals stop updating at T12. Swap UIs can trust the quote. |
| 1091 | Enshrined ZoneFactory | Mainnet | T10 | `createZone` (owner-gated, at least 15,000,000 gas), `isZonePortal`. The basis for Zones (private sub-chains). |
| 1092 | TIP-20 Policy IDs in TIP-403 | Mainnet | T9 | `tokenTransferPolicyId(address) returns (bool isSet, uint64 policyId)`, `migrateTransferPolicyIds(address[])`. Lets a wallet prove a token's policy. |
| 1093 | Five-minute expiring nonce window | Mainnet | T11 | Window 30 s → **300 s**; replay ring 300,000 → 3,000,000 entries. Gives slow passkey prompts and sponsors more slack. |
| 1094 | Zone Virtual Deposit Addresses | Scheduled | T15 | Reusable encrypted deposit addresses into a Zone: `[zoneId 4][0xFCFCFCFCFCFCFCFCFC 9][version 1][ciphertext 6]`. A user deposits privately with a plain transfer. |
| 1095 | Policy-Aware Channel Reserve Transfers | Mainnet | T12 | TIP-403 checks apply to the payer → payee path of channels; unilateral refunds are kept. Closed-loop tokens work in MPP channels. |
| 1096 | Multi-block Tempo Imports for Zones | Mainnet | T13 | Zones catch up after downtime in bounded batches (230 deposits, 20 reserve, 8 token enablements). |
| 1098 | Nitro-Backed Zone Batch Verification | Mainnet | T13 | Zone batches are proven by AWS Nitro attestation, with a temporary `NoProof` fallback (sequencer signatures) during rollout. Trust model of Zones. |
| 1099 | RLP keychain mutations | Cancelled | (was T11) | Would have removed direct key authorization. Not shipped. |
| 1100 | Increase Precompile Input Gas | Mainnet | T11 | Precompile calldata 6 → 30 gas per 32-byte word. Re-estimate. |
| 1105 | T11 Pricing Hardening | Mainnet | T11 | Strict ABI decoding for precompiles; duplicate checks cost 20 gas per value. Trailing bytes caused breakage until T12. |
| 1106 | Expiring Nonce Discriminators | Mainnet | T12 | The `nonce` field of an expiring-nonce transaction may be any uint64, so two otherwise identical payments can coexist. |
| 1107 | Configurable Accounts | Mainnet | T14 | Native weighted multi-owner accounts (up to 48 owners) at a fixed address. Signature type `0x05`. Owners and threshold can rotate without moving funds. Passkey recovery is native. Details in section 4. |
| 1111 | Configurable Account Access Keys | Mainnet | T14 | A configurable account can grant access keys and can itself be an access key (`SignatureType.ConfigurableAccount = 3`). |
| 1113 | Account Migration and Original-Key Retirement | Mainnet | T14 | `upgradeAccount(threshold, owners)` turns an existing EOA or passkey account into a configurable account at the same address. The original key is retired (`RootKeyRetired`). |
| 1115 | Ordered Fallback Fee Tokens | Mainnet | T13 | When no fee token is chosen, use pathUSD, else OUSD (`[pathUSD, OUSD]`). Wallets must read the receipt's `feeToken` and not pin pathUSD. |
| 1116 | T12 Meta TIP | Mainnet | T12 | Trailing bytes allowed again (fixes T11). EIP-2200 stipend: native calls need more than 2,300 gas left before an SSTORE. Re-estimate fixed gas limits. |
| 1119 | Explicit block system calls | Mainnet | T13 | Only history-storage and committee system calls run automatically. Infrastructure. |
| 1122 | SWAPN, DUPN, EXCHANGE (EIP-8024) | Draft | TBD | EVM alignment. No wallet impact. |
| 1124 | Increase Calldata Floor (EIP-7976) | Draft | TBD | Calldata floor to 64 gas/byte. Large calldata (big signatures, batches) would cost more. Watch it. |
| 1137 | Remove Admin Access Keys | Mainnet | T14 | `authorizeAdminKey` reverts `UnknownFunctionSelector`. Configurable-account owners replace admin keys. Mainnet had zero `AdminKeyAuthorized` events (blocks 26,629,191–43,226,357); Moderato had 256. |
| 1146 | T13 Meta TIP | Mainnet | T13 | T13 bundle. `ZoneInbox.claimRefund` reverts `NoRefund`. |
| 1150 | Zone Outflow Limits | Scheduled | T15 | Per-token withdrawal rate limit on a Zone portal: `setWithdrawalLimit(token, uint128 maxAmount, uint64 period)`. Excess withdrawals queue (`queuedWithdrawals`, `processQueuedWithdrawals`) rather than fail. Show "queued" in the UI. |
| 1152 | T14 Meta TIP | Mainnet | T14 | Validator endpoint at most 255 bytes, no IPv4-mapped IPv6. Blocks must pay the proposer's fee recipient. Deferred verification mode. A paused portal rejects refund claims. Batch cold access is 2,600 gas only for a new target, 100 otherwise. |
| 1154 | Configurable Accounts on Zones | Mainnet | T14 | Zones accept `0x05` signatures against the account's commitment in the latest Tempo block they processed. `updateConfig` and `upgradeAccount` are rejected on zones. |
| 1158 | T15 Meta TIP | Scheduled | T15 | Bundles post-quantum keys and Enterprise Zones, plus 10 more changes (section 2). |
| 1160 | Zone TIP-20 Transfers, Pause Mirroring, Predeploy Removal | Scheduled | T15 | Transfers inside a zone on zones that enforce TIP-1180 identity. The Tempo pause flag is mirrored into zones. Permit2 and Multicall3 predeploys are removed from zones. |
| 1166 | Configurable Account Voucher Signers | Scheduled | T15 | A configurable account can sign channel vouchers. `salt` must equal the signer's config commitment. New `verifyVoucher`. Only `0x05` vouchers on those channels. |
| 1171 | Unbounded Deposit Queues for Zones | Scheduled | T15 | No deposit cap. Each deposit uses at least 900,000 gas (`DEPOSIT_GAS_FLOOR`), about $0.0006–$0.012 at TIP-1067 bounds. |
| 1180 | Zone Identity | Scheduled | T15 | Org-based allow-lists inside a zone (`createOrg`, `addMembers`, `setEdge`, `canRead`, …). Transfers, deposits and withdrawals are allowed only between orgs that permit them. |
| 1190 | SLH-DSA-SHAKE-128s Key Type | Scheduled | T15 | Post-quantum key type `0x06` (7,889-byte signature, 128,000-gas verify). Works as root key, configurable-account owner or access key. A transfer is about 301k gas. |
| 1209 | Disallow self-grants | Draft | T16 | An account cannot grant its own address as an access key (`InvalidKeyId`). Existing self-grants stay readable and revocable but cannot authorize. |

**Referenced but not in the local repo**

| TIP | What the docs say |
|---|---|
| 1066 | Channel storage credits, T7 (PR #5935); a credited reopen costs 60,225 gas |
| 1193 | ML-DSA-65, `0x0a`, T15 |
| 1196 | 96-byte AES-256 encrypted zone deposits, T15 |
| 1202 | Rejects `revealTo` on withdrawals, T15 |

Also referenced, no file and not needed here: 1012, 1044, 1055, 1058, 1108, 1109, 1112, 1189, 1191.

**Counts (local repo)**
- 0000 is Approved.
- 54 at Mainnet: 0001 plus 53 numbered 1000 and up. 1049 is Mainnet but removed by 1137.
- 8 Scheduled for T15.
- 7 Draft, including 1209 (T16).
- 2 Backlog, 2 Cancelled, 2 Withdrawn.

---

## 2. Hardfork timeline

### How upgrades work
- Cadence: one upgrade every 2–4 weeks ("bi-weekly to monthly").
- Announcements: testnet at least 3 days ahead; mainnet at least 7 days ahead.
- Mainnet usually follows testnet by about a week. T14 waited 14 days.
- Each release has a priority: Required, Recommended or RPC only.
- RPC: `tempo_forkSchedule` returns the schedule (from T3). Alloy has `is_active_hardfork`.

### Summary table (UTC; unix timestamps as published)

| Fork | Moderato (testnet) | Presto (mainnet) | Node | TIPs |
|---|---|---|---|---|
| T0 | Feb 5, 2026 15:00 (with T1) `1770303600` | Jan 16, 2026 (genesis) | v1.0.0 | 0001 |
| T1 "Bach" | Feb 5, 2026 15:00 `1770303600` | Feb 12, 2026 15:00 | v1.1.0 testnet, v1.1.1 mainnet | 1000, 1009, 1010 |
| T1A | Feb 23, 2026 15:00 | Feb 12, 2026 15:00 `1770908400` | v1.3.1 (v1.2.0 was a mainnet-only fix, Feb 13) | none (gas cap fix) |
| T1B | Feb 23, 2026 15:00 | Feb 23, 2026 15:00 `1771858800` | v1.3.1 | none (key-auth gas, nonce hardening) |
| T1C | Mar 9, 2026 15:00 `1773068400` | Mar 12, 2026 15:00 `1773327600` | v1.4.0 | none (Keychain V2) |
| T2 | Mar 26, 2026 15:00 `1774537200` | Mar 31, 2026 14:00 `1774965600` | v1.5.0 | 1004, 1015, 1017, 1036 |
| T3 | Apr 21, 2026 14:00 `1776780000` | Apr 27, 2026 14:00 `1777298400` | v1.6.0 | 1011, 1020, 1022, 1038 |
| T4 | May 14, 2026 14:00 `1778767200` | May 18, 2026 14:00 `1779112800` | v1.7.0 | 1031, 1046 |
| T5 | Jun 3, 2026 14:00 `1780495200` | Jun 9, 2026 14:00 `1781013600` | v1.8.0 / v1.8.1 | 1026, 1030, 1033, 1034, 1035, 1045, 1053, 1056, 1057 |
| T6 | Jun 18, 2026 14:00 `1781791200` | Jun 23, 2026 14:00 `1782223200` | v1.9.0 | 1028, 1049 |
| T7 | Jul 2, 2026 14:00 `1783000800` | Jul 9, 2026 14:00 `1783605600` | v1.10.1 (v1.10.0 superseded) | 1060, 1064, 1066, 1067, 1075 (phase 1) |
| T8 | Jul 27, 2026 14:00 `1785160800` | Jul 30, 2026 14:00 `1785420000` | v1.11.0 | 1042, 1062, 1070, 1075 (final), 1087 |
| T9 | Aug 5, 2026 14:00 `1785938400` | Aug 6, 2026 14:00 `1786024800` | v1.12.0 | 1092 |
| T10 | Aug 20, 2026 14:00 `1787234400` | Aug 21, 2026 14:00 `1787320800` | v1.13.0 (v1.13.1 security release) | 1091 |
| T11 | Sep 9, 2026 14:00 `1788962400` | Sep 10, 2026 14:00 `1789048800` | v1.14.0 | 1093, 1100, 1105 |
| T12 | Oct 8, 2026 14:00 `1791468000` | Oct 13, 2026 14:00 `1791900000` | v1.16.0 (v1.16.1 new mainnet identity) | 1006, 1088, 1095, 1106, 1116 |
| T13 | Oct 29, 2026 15:00 `1793286000` | Nov 3, 2026 15:00 `1793718000` | `tempo/v1.17.0` | 1096, 1098, 1115, 1119, 1146 |
| T14 | Nov 24, 2026 15:00 `1795532400` | **Dec 8, 2026 15:00 `1796742000`** (latest live) | `tempo/v1.19.0` (v1.19.1 Nov 25, v1.19.3 Dec 8) | 1107, 1111, 1113, 1137, 1152, 1154 |
| T15 | **Jan 7, 2027 (target)** | **Jan 12, 2027 (target)** | expected about Jan 4, 2027 | 1094, 1150, 1158, 1160, 1166, 1171, 1180, 1190, plus 1193, 1196, 1202 (no local files) |
| T16 | TBA | mid-January 2027 (target) | TBA | 1209 (Draft); scope "not final" |

Two oddities in the published dates:
- T1A's mainnet timestamp equals T1's (Feb 12 15:00 UTC), yet v1.2.0, a mainnet fix for the 16.7M gas-limit rejection, shipped Feb 13. The docs state the dates as given.
- Moderato ran a "Genesis" rule set until T0 and T1 activated together.

### Per-fork detail

**T0, mainnet genesis (Jan 16, 2026)**
- Shipped TIP-0001: the `0x76` transaction, passkeys, 2D nonces, fee sponsorship, batching, access keys (Keychain V1 `0x03`).
- TIP-20 tokens, the FeeAMM, the StablecoinDEX and TIP-403 policies were all live at genesis.

**T1 "Bach"**
- Mainnet gas economics (TIP-1010):
  - Base fee 2×10^10 attodollars/gas.
  - State creation 250,000 gas (TIP-1000).
- Expiring nonces (TIP-1009).
- Breaking for apps: the first send to a new address and contract deploys got much more expensive. Re-estimate.

**T1A and T1B**
- T1A removed the EIP-7825 per-transaction cap of about 16.7M in favour of 30M.
- T1B charged key authorizations as intrinsic gas.
- T1B hardened expiring-nonce replay: the hash no longer changes when the fee payer changes, so a sponsor cannot re-wrap a transaction.

**T1C (breaking for SDKs)**
- Only Keychain **V2** signatures (`0x04`) and hashes are accepted.
- The KeyAuthorization `chain_id = 0` "any chain" wildcard is removed.
- Precompiles moved from Prague to Osaka rules.
- Minimum tooling:

| Tool | Version |
|---|---|
| viem | 2.47.0 |
| tempo-go | 0.3.0 |
| pytempo | 0.3.1 |
| foundry | v1.6.0-t1c |
| tempo-alloy | v1.4.0 |

**T2**
- New features:
  - Compound TIP-403 policies (1015).
  - EIP-2612 `permit` on TIP-20 (1004).
  - ValidatorConfigV2 (1017).
- Breaking for developers (1036):
  - `authorizeKey`, `revokeKey` and `updateSpendingLimit` must be called directly by the owner (`tx.origin`); calls from contracts are blocked.
  - A fee payer that resolves to the sender is rejected.
  - Invalid legacy policy types are rejected.
  - Nonce-key gas repriced (adds 2×WARM_SLOAD).
  - The unused part of a fee is refunded to the access key's spending limit.

**T3 (biggest wallet fork before T14)**
- New features:
  - Access-key limits and scopes (1011).
  - SignatureVerifier (1020).
  - Virtual addresses (1022).
- Breaking:
  - Legacy `authorizeKey` selector `0x54063a55` reverts `LegacyAuthorizeKeySelectorChanged(newSelector: 0x980a6025)`. The new form is `authorizeKey(address keyId, SignatureType signatureType, KeyRestrictions config)`, plus a variant with `bytes32 witness`.
  - Access keys cannot do top-level CREATE.
  - Scoped-key checks run before execution.
  - `valid_before`, `valid_after` and key expiry must be non-zero when set (`NonZeroU64`).
  - Spending-limit refunds are clamped.
  - `getRemainingLimitWithPeriod` replaces `getRemainingLimit`.
  - Deposits to a virtual address emit two `Transfer` events; indexers must collapse them.
- New RPC: `tempo_simulateV1`, `tempo_forkSchedule`.
- SDKs:

| Tool | Version |
|---|---|
| viem | 2.47.11 |
| ox | 0.14.13 |
| tempo-alloy | 1.5.1 / 1.6.0 |
| tempo-go | v0.4.0 |
| pytempo | 0.5.0 |
| Foundry | v1.7.0 |

**T4**
- Consensus context in block headers (1031), which enables deferred verification.
- Audit bundle (1046), including the key-auth scope gas surcharge.
- Operators: `--consensus.fee-recipient` removed.
- Tooling: tempo-alloy 1.7.0; Foundry nightly.

**T5 (the payments fork)**
- Enshrined channel reserve for MPP (1034).
- Payment-lane classification (1045).
- Implicit approvals (1035).
- Two-hop FeeAMM (1033).
- Key-authorization witness (1053).
- Token `logoURI` (1026).
- DEX flip-order changes (1030, 1056).
- Performance: about 18k TPS at about 500 ms blocks.
- SDKs:

| Tool | Version |
|---|---|
| viem | 2.52.2 |
| mppx | 0.7.0 |
| tempo-alloy | 1.8.0 (v1.8.0 notes say 1.7.3) |

**T6**
- Receive policies (1028): a receiver can block or hold incoming funds.
- Admin access keys (1049), removed again at T14.
- Tooling: tempo-alloy 1.9.0.

**T7**
- Storage credits (1060, 1064; channel credits in 1066).
- Dynamic base fee (1067).
- TIP-20 rewards deprecated, phase 1 (1075).
- Fees fell: the base fee cap 1.2×10^10 is below T1's fixed 2×10^10.
- Tooling: tempo-alloy 1.8.1.

**T8**
- Committee state (1070).
- FeeAMM policy exemptions (1042).
- DEX order storage v2 (1062, 1087).
- Rewards fully off (1075).
- New `tempo-hardfork` crate; crates at 1.10.1.

**T9**
- TIP-20 policy-ID bindings (1092).
- TIP-1091 was moved from T9 to T10 after its audit (PR #6990).

**T10**
- Enshrined ZoneFactory (1091). Zones become a protocol feature.

**T11**
- Expiring nonce window raised to 5 minutes (1093).
- Precompile input gas ×5 (1100).
- Strict ABI decoding (1105).
- Breaking: trailing calldata was rejected, which broke some transfers, `eth_call`, gas estimation and mint/burn flows. T12 fixed it.

**T12**
- Expiring-nonce discriminator (1106).
- Closed-loop tokens in MPP channels (1095).
- Trailing bytes allowed again, plus the 2,300-gas stipend check (1116).
- Quote equals swap (1088).
- `burnAt` (1006).
- Breaking:
  - Re-estimate fixed gas limits.
  - DEX tick totals are frozen.
- v1.16.1 carried a new mainnet network identity, valid from epoch 2042. Testnet's new identity is valid from epoch 1747.
- Tooling:

| Tool | Version |
|---|---|
| viem | 2.57.3 (2.57.2 added 1106 and `burnAt`) |
| pytempo | 0.6.1 |
| tempo-go | 0.6.1 |
| tempo-alloy | 1.16.0 |
| Foundry | nightly 2026-10-03 |
| Zones | v0.3.4 |

**T13**
- Zones prover via AWS Nitro (1098), with a `NoProof` fallback.
- Multi-block imports for zones (1096).
- Explicit system calls (1119).
- **OUSD as a fallback fee token** (1115).
- Integration notes from the release:
  - Read the receipt's `feeToken`.
  - Do not pin pathUSD through SDK chain defaults.
  - Accept users who hold only OUSD.
- Release tags became `tempo/vX`; use tempoup 0.0.18 or later.
- Zones v0.4.0, prover v0.4.0.

**T14 (latest on mainnet, Dec 8, 2026): accounts**
- Configurable accounts (1107).
- Configurable-account access keys (1111).
- Migrating existing accounts in place (1113).
- Admin keys removed (1137).
- Configurable accounts on zones (1154).
- Meta changes (1152).
- Minimum tooling:

| Tool | Version |
|---|---|
| viem (`viem/tempo`) | **2.57.19 or later** |
| `accounts` | 1.0.0 or later |
| tempo-alloy | `tempo/v1.19.0` |
| Foundry | v1.10.0 or later |
| Zones | v0.6.0 |
| prover | v0.5.0 |

- Images are verified with `gh attestation verify`; Cosign is gone.

**T15 (next; testnet Jan 7, mainnet Jan 12, 2027, both targets)**

Post-quantum keys:
- SLH-DSA-SHAKE-128s, `0x06` (1190).
- ML-DSA-65, `0x0a` (1193).

Enterprise Zones:
- Zone transfers, pause mirroring, predeploy removal (1160).
- Encrypted zone deposit addresses (1094).
- Unbounded deposit queues (1171).
- Outflow limits (1150).
- Zone identity (1180).
- 96-byte AES-256 deposits (1196).

Configurable-account voucher signers (1166):
- New event `OpeningCommitmentRecorded`.
- New errors `SaltNotSignerCommitment`, `SignerConfigChanged`, `RootKeyRetired`.
- `ChannelAlreadyExists` if the same signer opens twice in one transaction.

Other T15 changes (1158):
1. Payment-lane calls may carry up to 32 trailing bytes.
2. The DKG outcome is checked in execution.
3. Trailing bytes are rejected in DKG extra data.
4. ValidatorConfig V1 is disabled.
5. Input cost is charged on fixed-gas zone precompiles.
6. Unaffordable cold account loads are skipped in precompile storage access.
7. **Zone memos are carried through `transferWithMemo` and `mintWithMemo`.**
8. A fallback nonce is added to the bounce-back event.
9. Zone outbox and inbox views are restricted to the zero caller.
10. `revealTo` is rejected on withdrawals (1202).

**T16 (mid-January 2027 target, scope not final)**
- Self-grants are disallowed (1209). A self-grant fails with `InvalidKeyId`.
- TIP-1028 also says: from T16, a transaction signed with an access key cannot change its own account's receive policy; `setReceivePolicy` reverts `Unauthorized`.

---

## 3. Themes: what Tempo is prioritising

1. **Accounts, keys and passkeys are the centre of the roadmap.** Passkeys at genesis. Then Keychain V2 (T1C), scoped and periodic access keys (T3), witness login (T5), admin keys (T6, later removed), configurable multi-owner accounts with in-place migration (T14), configurable-account vouchers (T15), post-quantum keys (T15), and no self-grants (T16). The direction is clear: **one stable address, rotating owners, and many narrowly scoped keys**.
2. **Payments throughput and cost.**
   - A dedicated payment lane (T1, formalised in T5).
   - Fees went from a fixed base fee (2×10^10) to a dynamic one clamped to [6×10^8, 1.2×10^10] (T7). A transfer costs $0.00003–$0.0006.
   - Storage credits (T7).
   - Implicit approvals (T5).
   - Fee fallback to OUSD (T13).
3. **Machine and streaming payments (MPP).** The channel reserve was enshrined at T5 and made policy-aware at T12. Configurable-account voucher signers come at T15. The payment lane admits channel operations.
4. **Compliance as a protocol feature.** TIP-403 policies at genesis, then compound policies (T2), receive policies with held funds (T6), FeeAMM exemptions (T8), provable policy IDs (T9), `burnAt` (T12), and zone identity orgs (T15). Issuers get controls. Wallets must surface "blocked", "held" and "burned".
5. **Enterprise Zones: private, permissioned sub-chains.** ZoneFactory at T10, Nitro proofs at T13, configurable accounts on zones at T14. T15 adds a large zone bundle: identity, encrypted deposit addresses, outflow limits, transfers inside a zone, and memos.
6. **Stablecoin DEX and FeeAMM correctness.** Many small DEX TIPs (1030, 1056, 1062, 1064, 1087, 1088) and two-hop fee routing. TIP-20 rewards were removed (T7–T8).
7. **Security cadence.** Every fork from T2 to T12 has a Sigma Prime audit. Large "meta TIPs" (1036, 1038, 1046, 1057, 1105, 1116, 1146, 1152, 1158) bundle audit fixes. Supply-chain attestations came in v1.7.0 and T14.
8. **Ethereum alignment where cheap.** Osaka precompile rules (T1C), EIP-2612 `permit`, an EIP-1559-style fee, the EIP-2200 stipend. Drafts for EIP-8024 and EIP-7976. Reth and Commonware upstream.
9. **Post-quantum readiness.** Two PQ signature schemes in T15. The mainnet gas price for SLH-DSA is not scheduled until benchmarked on minimum validator hardware. The fee payer stays secp256k1.

---

## 4. Building a wallet like Ren: the TIPs that change the build

Ren's features map to the TIPs below:

| Ren feature | TIPs |
|---|---|
| Sponsored fees | 0001, 1036, 1115, 1067 |
| Passkeys | 0001, 1020, 1093, 1106 |
| Access keys with limits and scopes | 1011, 1038, 1045, 1046, 1053, 1137, 1209 |
| Configurable accounts | 1107, 1111, 1113, 1154, 1166 |
| Memos | TIP-20 memo functions, 1158 |
| Virtual addresses | 1022 |
| Zones | 1091, 1094, 1096, 1098, 1150, 1160, 1171, 1180 |

### 4.1 Sponsored fees
- **Envelope:** the sender signs (`0x76` domain) with `fee_token` encoded as `0x80`. The sponsor adds `fee_payer_signature`, signing over the sender's hash with magic `0x78`. The fee payer must be secp256k1.
- **T2:** a fee payer equal to the sender is rejected.
- **Fee token selection, in precedence order:**
  1. Explicit `fee_token`.
  2. The stored user preference, set with FeeManager `setUserToken(address token)`.
  3. Inference from the call.
  4. From T13, the fallback list `[pathUSD, OUSD]`: the first token whose payer balance covers the full maximum fee. Balances are never combined.
- **What to show:** read `feeToken` from the receipt. The FeeAMM converts to the validator's token. Two-hop routing (T5) costs about 30 bps per hop, so about 60 bps (inferred from M=0.9970).
- **Budgeting:**
  - Base fee in [6×10^8, 1.2×10^10] attodollars/gas.
  - A 50k-gas transfer is about $0.00003–$0.0006.
  - First-touch state costs 250,000 gas (TIP-1000), partly offset by storage credits (TIP-1060).
  - Fee = `ceil(gasLimit * maxFeePerGas / 10^12)` microdollars.
- **Payment lane (TIP-1045):** keep sponsored payment transactions lane-eligible.
  - Only allow-listed TIP-20 and channel selectors.
  - Empty `access_list`.
  - No `aa_authorization_list`.
  - `key_authorization` RLP of 1024 bytes or less.
  - No trailing calldata (up to 32 bytes allowed from T15).

### 4.2 Passkeys and nonces
- **WebAuthn signatures:** `0x02 || webauthn_data (authenticatorData || clientDataJSON) || r || s || pub_key_x || pub_key_y`, 129–2049 bytes, 26,000 base gas. The node parses `clientDataJSON` and checks the challenge and type.
- **P256:** `0x01`, 130 bytes, with a `pre_hash` flag.
- **On-chain checks:** SignatureVerifier `0x5165…`, `verify`/`recover`. Input cost is 30 gas/word from T11.
- **Nonces:**
  - Use **expiring nonces** for payments: `nonce_key = uint256.max` and `valid_before` within **300 s** of now (T11).
  - From T12, `nonce` can be any uint64 as a discriminator (TIP-1106), so identical repeat payments do not collide.
  - Use **2D nonce keys** for ordered parallel streams. Keys whose top byte is `0x5b` are reserved.
- **Since T3:** zero `valid_before` or `valid_after` is rejected. Omit them instead.

### 4.3 Access keys: limits and scopes
Precompile: AccountKeychain `0xAAAAAAAA00000000000000000000000000000000`.

**Grant**
- Inline in the transaction: `key_authorization` RLP `[chain_id, key_type, key_id, expiry?, limits?, allowed_calls?, witness?]`. `chain_id` must be concrete (no `0` wildcard from T1C). Signed by the root or owner key.
- Or call directly: `authorizeKey(address keyId, SignatureType signatureType, KeyRestrictions config[, bytes32 witness])`, selector `0x980a6025` from T3.

**Structs**
- `KeyRestrictions{uint64 expiry, bool enforceLimits, TokenLimit[] limits, bool allowAnyCalls, CallScope[] allowedCalls}`.
- `TokenLimit{address token, uint256 amount, uint64 period}`. `period` = 0 means a one-time cap; otherwise the cap resets each `period` seconds.
- `CallScope{address target, SelectorRule[] selectorRules}`.
- `SelectorRule{bytes4 selector, address[] recipients}`. Recipient lists work only for `transfer` `0xa9059cbb`, `approve` `0x095ea7b3` and `transferWithMemo` `0x95777d59`.
- In the RLP, `allowed_calls` = None means unrestricted. `Some([])` means deny-all. TIP-1011 says wallets should default to scoped keys.

**Manage and read**
- Manage: `revokeKey`, `updateSpendingLimit`, `setAllowedCalls`, `removeAllowedCalls`.
- Read:
  - `getKey → KeyInfo{signatureType, keyId, expiry, enforceLimits, isRevoked}`.
  - `getRemainingLimitWithPeriod → (remaining, periodEnd)`.
  - `getAllowedCalls → (isScoped, scopes)`.
  - `getTransactionKey()`.
- Events: `KeyAuthorized`, `KeyRevoked`, `SpendingLimitUpdated`, `AccessKeySpend(account, publicKey, token, amount, remainingLimit)`.

**Limit semantics**
- Limits count only direct TIP-20 `transfer`, `transferWithMemo`, `approve` (increases only) and `startReward`, and only when `msg.sender == tx.origin`.
- Use call scopes to stop a key from reaching value any other way.
- The unused part of a fee is refunded to the limit (T2), clamped (T3).

**Rules**
- Admin calls must come from `tx.origin` (T2).
- Access keys cannot CREATE (T3).
- Scoped key authorizations pay a gas surcharge `5_000 + 7_000*S + 7_000*K + 5_000*W` (T4) and must stay at 1024 bytes or less to remain lane-eligible.
- Keychain signature is V2 only: `0x04 || user_address || inner_sig`.

**Witness (TIP-1053, T5)**
- Put an app challenge or session ID in `witness`, so one passkey prompt both logs in and grants the key.
- Revoke an unsubmitted grant with `burnKeyAuthorizationWitness(bytes32)` (root or admin only). Check it with `isKeyAuthorizationWitnessBurned(account, witness)`.
- Events: `KeyAuthorizationWitness`, `KeyAuthorizationWitnessBurned`.

**Gone or going**
- Admin keys (`authorizeAdminKey`) were removed at T14. Use configurable-account owners instead.
- Self-grants are banned at T16.
- From T16, access keys cannot change the account's receive policy.

### 4.4 Configurable accounts (T14)
Precompile `0xAACC000000000000000000000000000000000000`.

**Shape**
- `ConfigurableAccountOwner{address owner, uint8 weight}`.
- `ConfigurableAccountConfig{bytes32 salt, uint64 version, uint8 threshold, owners}`.
- Up to 48 owners. Weights sum to 255 or less. Threshold 1–255. The quorum must be reachable with 8 signatures.

**Address**
- `last20(keccak256("tempo:configurable-account:account" || salt || threshold || owner_count || owners...))`.
- Fixed forever. Rotate owners with `updateConfig(current, threshold, owners)`, which bumps `version`. Event `ConfigurableAccountConfigUpdated`.
- Registration costs 250,000 gas.
- **The same address on other chains is not controlled. Funds sent there are lost.**

**Signing**
- `0x05 || rlp([account, [salt, version, threshold, owners], approvals])`, with 1–8 approvals.
- Each owner signs `keccak256("tempo:configurable-account:signature" || inner_digest || account || uint64(version))`.
- Owners can be passkeys, EOAs or (T15) PQ keys.

**Views and verification**
- `deriveAccount`, `getConfigCommitment`.
- `verifyConfigurableAccount` on SignatureVerifier.
- ERC-1271 `isValidSignature`.
- `eth_getAccount` returns an `extension` field.

**Limits**
- Cannot be a fee payer. Sponsorship by another account is allowed.
- No `permit`.
- No channel vouchers until T15 (TIP-1166).

**As an access key (TIP-1111)**
- Key type `ConfigurableAccount = 3`.
- Envelope `0x04 || parent || delegate_sig`, with `inner_digest = keccak256(0x04 || sig_hash || parent)`.

**Migration (TIP-1113)**
- `upgradeAccount(uint8 threshold, ConfigurableAccountOwner[] owners)`.
- Must be a top-level call signed by the original key. Sponsored fees are allowed.
- Salt is `keccak256("tempo:configurable-account:upgrade" || account)`, version 1.
- Emits `AccountUpgraded`. Afterwards the old key fails with `RootKeyRetired(account)`.

**Zones (TIP-1154)**
- `0x05` signatures are checked against the commitment in the latest Tempo block the zone processed.
- Config changes must be made on Tempo.

**For Ren (inferred)** this is native social recovery and device rotation: a phone passkey plus a backup passkey or a guardian, at one stable address. Migrating existing passkey users keeps their address.

### 4.5 Memos
- `transferWithMemo(address to, uint256 amount, bytes32 memo)`, selector `0x95777d59`.
- Also `transferFromWithMemo`, `mintWithMemo`, `burnWithMemo`.
- Event `TransferWithMemo(address indexed from, address indexed to, uint256 amount, bytes32 indexed memo)`.
- The memo is a 32-byte reference: an invoice ID or a hash of an off-chain note.
- `transferWithMemo` is payment-lane eligible, counts against access-key limits, and accepts recipient scoping.
- From T15, zone memos are carried through `transferWithMemo` and `mintWithMemo` (TIP-1158).

### 4.6 Virtual addresses (TIP-1022, T3)
**Format**
- `[masterId 4B][0xFDFDFDFDFDFDFDFDFDFD 10B][userTag 6B]`.
- Gives one deposit address per customer or invoice, credited straight to the master. No sweep.

**Register**
- `registerVirtualMaster(bytes32 salt)` on AddressRegistry `0xFDC0…`.
- Needs a 32-bit proof of work: `keccak256(abi.encodePacked(sender, salt))[0:4] == 0`, with `masterId = hash[4:8]`.
- Event `MasterRegistered`.

**Views**
- `getMaster`, `resolveRecipient`, `resolveVirtualAddress`, `isVirtualAddress`, `decodeVirtualAddress`.

**Behaviour**
- Resolution applies only to TIP-20 `transfer`, `transferFrom`, `transferWithMemo`, `transferFromWithMemo`, `mint`, `mintWithMemo` and `systemTransferFrom`.
- Policies are checked against the resolved master.
- `balanceOf(virtual)` is always 0.
- Two events per deposit: `Transfer(sender, virtual, amt)` then `Transfer(virtual, master, amt)`. Collapse them in activity feeds and use `userTag` for attribution.

**Risks**
- An unregistered virtual-format recipient reverts with `VirtualAddressUnregistered`. Batch payouts should pre-check.
- ERC-20 (non-TIP-20) tokens and LP positions sent to a virtual address are lost.
- Show the full address, not a truncated form, against address poisoning.

### 4.7 Receive policies (TIP-1028, T6)
**Setting a policy**
- `setReceivePolicy(uint64 senderPolicyId, uint64 tokenFilterId, address recoveryAuthority)`.
- Read with `receivePolicy(account)` and `validateReceivePolicy(token, sender, receiver)`.

**Blocked funds**
- Held at ReceivePolicyGuard `0xB10C…`.
- Event `TransferBlocked(token, receiver, blockedNonce, amount, receiptVersion, receipt)`.
- Recover with `claim(to, receipt)` and `balanceOf(receipt)`. An issuer can use `burnBlockedReceipt`.

**For the send screen:** call `validateReceivePolicy` before sending and show the outcome as Failed, Credited or Held.

### 4.8 Payment channels (TIP-1034 and later)
- Reserve at `0x4D50500000000000000000000000000000000000`.
- `open(payee, operator, token, uint96 deposit, bytes32 salt, authorizedSigner)`, then `topUp`, `settle`, `close`, `requestClose`, `withdraw`.
- `withdraw` only after `CLOSE_GRACE_PERIOD` (15 minutes) from `closeRequestedAt`.
- **Vouchers:** EIP-712 `Voucher(bytes32 channelId,uint96 cumulativeAmount)`, domain name `"TIP20 Channel Reserve"`, version `"1"`.
- **Descriptor:** `ChannelDescriptor{payer, payee, operator, token, salt, authorizedSigner, expiringNonceHash}`.
- **State:** packed in one slot (settled uint96, deposit uint96, closeRequestedAt uint32).
- **Later changes:**
  - Policy-aware (TIP-1095, T12).
  - Configurable-account signers (TIP-1166, T15).
  - A zone deposit address as payee is rejected with `InvalidPayee` (TIP-1094).

### 4.9 Zones (private and enterprise sub-chains)
**Live now**
- ZoneFactory `createZone` (T10).
- Portals at `0x5AD0…`+id; check with `isZonePortal`.
- Nitro-attested batch proofs with a `NoProof` fallback (T13).
- Configurable accounts on zones (T14).

**T15**

| TIP | Change |
|---|---|
| 1094 | Encrypted deposit addresses `[zoneId 4][0xFC×9][version 1][ciphertext 6]` (FF1 AES-256, tweak "TEMPO-ZVDA-v"). `registerMaster(recipient, creator, salt)` on the zone registry. RPC `zone_deriveDepositAddresses`. Portal `depositVirtual`. Event `VirtualDepositMade`. |
| 1160 | Transfers inside a zone; the Tempo pause flag is mirrored. |
| 1180 | ZoneIdentity orgs: `createOrg`, `setOrgAdmin`, `addMembers`, `removeMember`, `setEdge`, `setReader`, `canRead`, `orgOf`, `edge`. Portal `setIdentityConfig(registrar, enforced)`. |
| 1150 | Outflow limits with queued withdrawals. |
| 1171 | Deposit floor of 900,000 gas. |
| 1196 | 96-byte AES-256 encrypted deposits. |
| 1202 | `revealTo` rejected on withdrawals. |

**For Ren (inferred):** private balances live in a zone. Deposits get cheaper and more private with TIP-1094 addresses. Withdrawals can now be queued, not just failed, so the UI needs a "queued" state.

### 4.10 Post-quantum (T15)
- SLH-DSA (`0x06`): `0x06 || pk(32) || sig(7,856)`.
- Address: `last20(SHAKE256("tempo:slh-dsa:shake-128s:address:v1" || pk))`.
- Cost: 128,000 gas to verify; a transfer is about 301k gas.
- At most 256 verifications per block; the transaction cap is 262,144 bytes.
- Usable as a root key, a configurable-account owner, or an access key (`SignatureType.SlhDsa128 = 4`). The fee payer stays secp256k1.
- ML-DSA-65 (`0x0a`, 5,262 bytes) is listed in the T15 meta; no local TIP file.

### 4.11 Checklist of breaking changes to respect (Ren)
1. Use viem 2.57.19 or later (`viem/tempo`) and `accounts` 1.0.0 or later for T14. Bump again for T15; no version has been published yet.
2. Keychain V2 (`0x04`) only, and no `chain_id 0` in key authorizations (T1C).
3. Use the T3 `authorizeKey` tuple selector (`0x980a6025`) and `getRemainingLimitWithPeriod`. Do not use `authorizeAdminKey` (removed at T14).
4. Do not assume pathUSD is the fee token: read the receipt's `feeToken` (T13).
5. Re-estimate gas. Do not hard-code it: TIP-1067 dynamic fee, T11 precompile input ×5, the T12 2,300-gas stipend, and T14 batch cold access.
6. The expiring nonce window is 300 s (T11). Use the `nonce` discriminator for repeat payments (T12).
7. Collapse the two-hop `Transfer` events for virtual addresses (T3).
8. Handle receive-policy "Held" outcomes (T6).
9. T16: no self-grants, and access keys cannot change receive policies.

---

## 5. Audits

Every audit in `tempo-repo/audits/` is by **Sigma Prime**. Scope and findings below are from each PDF's front matter. No audit file exists for T13 core, T14 or T15. The T13 Zones prover, TIP-1115 and TIP-1119 are covered by the 2026-10 report.

| File | Date | Version | Scope | Findings |
|---|---|---|---|---|
| 2026-01-sigma-prime-paradigm-tempo-v2.0 | Jan 2026 | 2.0 | Whole node before mainnet at commit e310d91: `bin/tempo`, `tempo-sidecar`, payload, precompiles, chainspec, consensus, evm, revm, primitives, transaction-pool, faucet, … | **67**: 4 Critical, 14 High, 16 Medium, 18 Low, 15 Info. Examples: a flip-order failure destroying DEX balances, chain halt via future timestamps, a TIP-403 bypass via DEX internal balances, O(n²) WebAuthn parsing DoS, `delegate_to_default()` signature forging. |
| 2026-02-sigma-prime-mainnet-v2.1 | Feb 2026 | 2.1 | Mainnet code at commit 3994f7c (alloy, evm, chainspec, consensus, contracts, node, DKG artifacts, payload, precompiles, …); fixes at ce77f6d | **41**: 2 Critical, 5 High, 10 Medium, 13 Low, 11 Info |
| 2026-04-sigma-prime-t2-v3.0 | Apr 2026 | 3.0 | T2 PRs (#2870, #2879, #2275, #2346, #2885, #2871, #2716, #2407, #2809, #2867, #2567, #2866, #2860, …) | **60**: 20 Medium, 27 Low, 13 Info |
| 2026-04-sigma-prime-t3-v2.0 | Apr 2026 | 2.0 | TIP-1011 (#3384, #3439), TIP-1020 (#3277, #3339), TIP-1022 (#3286), TIP-20 (#3411) at 7a31083 | **20**: 4 High, 1 Medium, 4 Low, 11 Info |
| 2026-05-sigma-prime-t4-v2.0 | May 2026 | 2.0 | Tempo PRs #2684, #3287, #3254 at 6ebf1a8e, plus upstream revm #3406, revm-inspectors #405, reth #23191, reth-core #10, alloy-evm #286 | **7**: 2 Medium, 1 Low, 4 Info |
| 2026-05-sigma-prime-t5-v2.0 | May 2026 | 2.0 | T5 at commit 44d597e plus PR #4110; fixes at c10fd7c | **28**: 1 Medium, 13 Low, 14 Info |
| 2026-06-sigma-prime-t6-v3.0 | Jun 2026 | 3.0 | T6 at bcbe4bd plus PRs #3800, #4265; fixes at 141b028 | **5**: 1 Low, 4 Info |
| 2026-06-sigma-prime-t7-v2.0 | Jun 2026 | 2.0 | T7 at 6f1b5c1 plus PRs #5228, #5653, #5758, #5305, #5257, #5433, #5591 (follow-ups incl. #5935 channel credits); fixes at 971290c | **6**: 3 Medium, 1 Low, 2 Info |
| 2026-07-sigma-prime-t8-v2.0 | Jul 2026 | 2.0 | TIP-1042, 1062, 1087, 1070 spec and implementation PRs; fixes at 7d49e29 | **5**: 5 Info |
| 2026-07-sigma-prime-t9-v2.0 | Jul 2026 | 2.0 | TIP-1091 (Tempo plus Zones PRs), TIP-1092 (Tempo, Zones, tempo-std), TIP-1088 (PR #6614). Notes TIP-1091 moved to T10 after review | **4**: 2 Low, 2 Info |
| 2026-08-sigma-prime-t10-v1.0 | Aug 2026 | 1.0 | TIP-1091 ZoneFactory spec, precompile and portal installation, plus ZonePortal, ZoneMessenger and Verifier | **9**: 2 Medium, 3 Low, 4 Info |
| 2026-08-sigma-prime-zones-earn-v1.1 | Aug 2026 | 1.1 | Zones crates (contracts, evm, l1, node, p2p, payload, precompiles, rpc, sequencer) and **Earn** (EarnVault, EarnFees, ERC4626Engine, SingleZoneEarnRouter, EarnContributionController, deploy scripts); Zones bc9c265→266a82d, Earn ea3307b→d0160d2 | **21**: 1 High, 6 Medium, 6 Low, 8 Info |
| 2026-09-sigma-prime-t11-v1.0 | Sep 2026 | 1.0 | TIP-1093 (PRs #7080, #7088, #7152), TIP-1100 (#7281), TIP-1105 (#7298, #7447, #7444, alloy-core #1180) | **0 reportable** (one informational summary entry). The private builder mitigation was excluded. |
| 2026-09-sigma-prime-t12-v1.1 | Sep 2026 | 1.1 | TIP-1116, 1106, 1088, 1095, 1006, plus SSTORE-sentry and static-call hardening, DKG reveal V1, leader election V1 | **4**: 1 Medium, 3 Info |
| 2026-10-sigma-prime-zones-prover-tee-v2.2 | Oct 2026 | 2.2 | "Tempo T13 – Zones Prover and TEE": zones spf, prover, enclave and VSOCK proxy, ZonePortal multi-block imports, TIP-1096, TIP-1098 Nitro verifier, `NoProof` fallback, Nitro-attested TLS, **plus TIP-1115 and TIP-1119** | **11**: 3 High, 3 Medium, 2 Low, 3 Info |

Observations:
- The client name moves from "Paradigm" (Jan–May 2026) to "Tempo Labs" (from T5).
- Finding counts fall sharply after mainnet: 67 and 41 before mainnet, then 0–9 per fork from T4 on, except T5 (28) and the zone reports.
- The zones and TEE work drew the most serious late findings: 1 High (Aug) and 3 High (Oct).
- **No public audit yet for T14 configurable accounts or the T15 zone and PQ bundle (inferred from the files present).**
- "Earn" appears in the zones-earn audit: an ERC-4626 vault with a closed-loop zone router. This is evidence of a yield product on zones that the TIPs do not describe **(inferred)**.

---

## 6. Discrepancies and stale text in the sources
- TIP-0001 still documents the `chain_id = 0` wildcard and Keychain `0x03`. Both were superseded at T1C (V2 `0x04`, no wildcard).
- TIP-1020 states 6 gas per input word. T11 (TIP-1100) made it 30.
- TIP-1011's interface lists expanded `authorizeKey` parameters. The live ABI takes the tuple `KeyRestrictions` (selector `0x980a6025`). The AccountKeychain doc page still lists an expanded legacy form in its summary.
- TIP-1031: the v1.6.0 notes list it under T3; its frontmatter and the docs say T4.
- TIP-1093 text implies `nonce = 0` for expiring nonces. TIP-1106 (T12) allows any uint64.
- T5 tempo-alloy version: the docs say 1.8.0, the v1.8.0 notes say 1.7.3.
- T1A mainnet timestamp `1770908400` equals T1's activation (Feb 12), yet the 16.7M fix release v1.2.0 is dated Feb 13.
- Admin keys (TIP-1049) still appear in the AccountKeychain doc interface (`authorizeAdminKey`, `isAdminKey`, `AdminKeyAuthorized`). They revert since T14.
