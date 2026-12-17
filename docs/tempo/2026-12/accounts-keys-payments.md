# Tempo: accounts, access keys, payments, wallet stack, SDKs

Research notes for Ren (dollar wallet on Tempo). Compiled 2026-12-17 from the local snapshot of tempo.com/docs
(`scratchpad/tempo/pages/*.md`), GitHub (tempoxyz/accounts, tempoxyz/tempo-apps), npm, and Ren's installed
packages in /Users/cyber/kova-tempo (read-only). Quotes of API names and numbers are exact. Each section cites
its source pages (docs path; full URL is https://tempo.com/<path>).

Key system addresses (from the docs):
- Account Keychain precompile (access keys): `0xAAAAAAAA00000000000000000000000000000000`
- Configurable account precompile (T14): `0xAACC000000000000000000000000000000000000`
- Signature verifier precompile (TIP-1020): `0x5165300000000000000000000000000000000000`
- Zone `ZoneIdentity` predeploy (orgs, T15): `0x1c00000000000000000000000000000000000003`

---

## 1. Account model

Sources: docs/concepts/accounts, …/configurable-accounts, …/single-key-accounts, …/owner-types,
…/owners-and-thresholds, …/account-updates, …/organization-accounts; docs/guide/accounts/create-an-account,
sign-in-with-a-passkey, collect-owner-approvals, connect-to-a-relay, set-owner-weights, mix-key-types,
sponsor-owner-approvals, rotate-owners, upgrade-an-account, migrate-an-account.

### 1.1 Three kinds of account

| Kind | What controls it | Status |
|---|---|---|
| Single-key account | One root key (secp256k1, P-256 or WebAuthn passkey). Like an EOA. Nothing can replace a lost root key. | Mainnet + testnet today |
| Configurable account | 1 to 48 weighted owners + threshold; address stays the same when owners change. "New accounts should be configurable accounts by default." | Arrived with **T14** ([TIP-1107](https://tips.sh/1107)); active on testnet and mainnet |
| Organization account | A Zone account inside an org; the org admin decides where funds move and who reads state | **Upcoming (T15)**, TIP-1180 draft |

Tempo checks owner approvals "in the protocol on every transaction, with no wallet contract, bundler, or
paymaster." Access keys work on both single-key and configurable accounts and never count toward the threshold.

### 1.2 Owner types (docs/concepts/accounts/owner-types)

| Owner type | Prefix | Sig length | Contents | Gas as sender | Gas as approval in `0x05` / verifier |
|---|---|---|---|---|---|
| secp256k1 | none | 65 bytes | r,s,v | 21,000 (base) | 3,000 |
| P-256 | `0x01` | 130 bytes | r,s,x,y,`pre_hash` flag | 26,000 | 8,000 |
| WebAuthn | `0x02` | 129 to 2,049 bytes | authenticatorData + clientDataJSON, r,s,x,y | 26,000 + data | 8,000 + data |

- WebAuthn data charge: 16 gas per non-zero byte, 4 per zero byte (150-byte payload w/ 4 zeros = 2,352 gas).
- WebAuthn rules: `type` must be `webauthn.get`, challenge = signing hash (Base64URL), authenticator data exactly
  37 bytes with UP or UV flag. **Tempo does NOT check origin, rpId hash or signature counter: the app must.**
- `pre_hash`: P-256 signature verified over `sha256(hash)` (for WebCrypto signers that hash first).
- Address rule for all three: last 20 bytes of `keccak256(x ‖ y)`. Same 32-byte secret gives different addresses
  as P-256 vs secp256k1. P-256/WebAuthn addresses are unusable on other EVM chains (funds sent there are stuck).
- A fee payer signs only with secp256k1 (passkey accounts can still be sponsored).
- Recommended holders table: customer passkey = WebAuthn **owner**; customer device key (Secure Enclave,
  Android Keystore/StrongBox, Windows TPM, non-extractable WebCrypto in IndexedDB) = P-256 **access key** for
  "payments without a prompt"; wallet provider (Turnkey/Privy) = secp256k1 owner weight 1; Cloud KMS/HSM =
  recovery owner or access key for backend payouts; CLI wallet / `cast` = access key for scripts and agents.
- "Weight counts by party, not by key." "Set weights so that only the customer reaches the threshold alone."
- Gotcha: a wallet provider's policy engine sees only the raw hash, so it can't tell an access-key authorization
  from a payment; "The app checks the access key, its limits, scopes, and expiry before the provider signs."
- Passkey limits: rpId fixed up front; WebAuthn returns the public key only at creation, so **store credential ID
  + public key**; HTTPS or localhost only; cancelled prompt = `NotAllowedError`; security-key passkeys don't sync.

### 1.3 Configurable accounts (TIP-1107, T14)

Configuration fields:
| Field | Rule |
|---|---|
| `owners` | 1 to 48 unique owner addresses, ascending order, weight ≥ 1 each, weights total ≤ 255 |
| `threshold` | 1 to 255, and at most the eight largest weights combined (an approval holds ≤ 8 owner sigs) |
| `salt` | any 32 bytes, fixed forever; different salt = different address for same owners |
| `version` | 0 at creation, +1 per update |

- **Address** = last 20 bytes of a hash of the version-0 configuration, **no chain ID**. Computable before first tx;
  can receive stablecoins immediately. Cannot hold EIP-7702 delegation or contract code. Same address exists on
  other EVM chains but nobody controls it there.
- **Registration**: first transaction stores the hash of config v0 before any call runs; survives call reverts.
  Cost 250,000 + 2,405 + 512 gas per owner, once. (2-of-3 secp256k1 example: 253,941 gas once.)
- **Signature** `0x05 || rlp([account, config, approvals])`, `config = [salt, version, threshold, owners]`,
  `owner = [address, weight]`. 1 to 8 owner sigs, each ≤ 2,049 bytes, sorted by owner address. Rejected if total
  < threshold **or if it still reaches threshold without the lightest signature** (no stripping / no extra sigs).
  Two secp256k1 approvals on a 2-of-3 = 269 bytes. `0x05` is NOT valid for a fee payer, an authorization list, or
  a TIP-20 `permit`.
- Each owner signs `keccak256("tempo:configurable-account:signature" || inner_digest || account || version)`.
  Old-version approvals fail with `account configuration commitment mismatch`; nodes drop pending txs signed for
  an old version.
- **Stored state**: only the 32-byte commitment. The wallet must keep the full config (`Account.serialize`).
  Recovery of a lost config: from `ConfigurableAccountConfigUpdated` (registration v0 + every update) or
  `AccountUpgraded` events, or from any `0x05` signature on chain. **A never-transacted account's config (incl.
  salt) exists nowhere but your copy.** Check with `getConfigCommitment(account)` (zero before registration).
- Errors: `TooManyOwners`, `InvalidWeight`, `InvalidThreshold`, `InvalidOwnerOrder`, `InvalidConfig` (stale
  current config), `UnauthorizedConfigurableAccountCaller`, `AccountHasCode`, `AccountAlreadyConfigurable`,
  `PrimitiveRootRequired`, `RootKeyRetired`.
- Gas: secp256k1 approval 3,000; P-256/WebAuthn 8,000; config hash 30 + 6/word over 75 + 21 bytes/owner;
  owner update 5,000 for the commitment write.
- **Contract verification**: registered account answers ERC-1271 `isValidSignature` → `0x1626ba7e` (Permit2,
  `SignatureChecker` work). Unregistered account has no code, so ERC-1271 callers fall back to ecrecover and fail;
  use `verifyConfigurableAccount(account, hash, signature)` on `0x5165…` which works pre-registration.
- Precompile `0xAACC…`: `deriveAccount(salt, threshold, owners)`, `getConfigCommitment(account)`,
  `updateConfig(current, threshold, owners)`, `upgradeAccount(threshold, owners)`.
- **Viem ≥ 2.57.17 required** for configurable accounts ("Earlier versions build approvals or addresses that Tempo
  rejects, or can't use a configurable account as an access key"). Relay `account_*` coordination needs
  **Viem ≥ 2.58.7**.
- A configurable account **can't be an owner** of another account, but **can be another account's access key**.

### 1.4 Updates, rotation, recovery (docs/concepts/accounts/account-updates)

- `updateConfig` must be a **top-level call** in a tx approved by a **direct quorum of current owners**. Access
  keys, contracts and fee payers can't approve an update (`UnauthorizedConfigurableAccountCaller`). Takes effect
  in the including block, **no delay/timelock**. Address, salt, balances, token approvals and **access keys stay**
  ("An update doesn't revoke access keys").
- Situations table: add backup/recovery owner (current owners approve); rotate key (current owners incl. old key);
  replace lost/compromised owner (other owners, without it); offboard approver (remaining approvers); move to
  self-custody (app's owners replace themselves with a user-held owner).
- **Recovery has no override, no recovery service, no waiting period.** Survival test: total weight − largest
  owner weight ≥ threshold. Canonical example: passkey w2 + backup key w1 + recovery provider w1, threshold 2.
- A recovery owner "is an ordinary owner with full authority at its weight" — keep its weight minimal.
- After a compromise: revoke each access key the attacker could reach; an access key authorized by a removed owner
  "keeps spending until the new quorum revokes it". Leaked access key: revoke + zero its token approvals.
- `ConfigurableAccountConfigUpdated` event = the hook for "alert on every owner change" (security notifications).

### 1.5 Upgrade single-key → configurable (TIP-1113)

- Call `upgradeAccount(threshold, owners)` on `0xAACC…`; signed by the **root key alone** (new owners don't
  co-sign); a fee payer can sponsor. Only a top-level call in a direct primitive-root tx; access key signature
  reverts `PrimitiveRootRequired`.
- Eligible: no code, no EIP-7702 delegation, no configuration yet. Installs **version 1**, salt
  `keccak256("tempo:configurable-account:upgrade" ‖ account)`, costs 250,000 gas, installs a one-byte code marker
  so Permit2 etc. use ERC-1271. Keeps balances, nonce, token approvals, access keys. **Permanent.**
- Root key is **retired** on Tempo (`RootKeyRetired`, and its TIP-20 permits are rejected even if pre-signed)
  unless re-listed as an owner. It still controls the address on other EVM chains, and contracts that try
  ecrecover first (OZ `SignatureChecker` < v5.1) still accept it.
- Pattern "Funds on other chains": start as single-key from a fresh secp256k1 key, upgrade to the real owners
  before funding (without listing itself), keep the old key offline to rescue mis-sent funds on other chains.

### 1.6 Post-quantum path

Configurable account address comes from config v0, not a key, so owners can change type at the same address.
Four steps: (1) upgrade single-key → configurable; (2) Tempo adds a quantum-safe owner type such as ML-DSA (FIPS
204) — **the only step not built yet**; (3) one owner update adds the PQ owner and removes old ones, counterparties
do nothing; (4) revoke old-type access keys and authorize PQ replacements. Sizes: ML-DSA-65 signature 3,309 bytes
+ 1,952-byte public key vs ≤ 2,049 bytes for WebAuthn today. Tempo must also stop accepting old access-key sigs
and permits.

### 1.7 Organization accounts (T15, upcoming, Zones only)

Org = ID + one admin + members in `ZoneIdentity`. Registrar creates orgs. Admin adds members without their
signature (`addMembers`, `AlreadyMember`), members can't leave; un-org'd addresses are org 0 (nothing moves).
**Edges** per token: sending admin opens outbound half, receiving admin opens inbound half; both needed, else
`OrgPolicyForbids`. Edges restrict counterparties, never amounts. Per-token deposit/withdraw **targets**.
**Readers** can read members' balances, allowances, nonces, access keys, txs, receipts, logs; removing a reader
revokes reads of earlier blocks. Portal admin turns it on with `setIdentityConfig`.

### 1.8 Account APIs (viem/tempo) seen in the guides

- `Account.fromSecp256k1`, `Account.fromP256`, `Account.fromWebAuthnP256`, `Account.fromWebCryptoP256`,
  `Account.fromConfig({ owners, threshold?, salt?, address?, version?, kind?: 'upgraded' })`,
  `Account.fromConfig(address)` (address-only, for relay-coordinated clients), `Account.serialize` /
  `Account.deserialize(json, { credentials })`. Helpers `P256.randomPrivateKey()`, `WebCryptoP256.createKeyPair()`,
  `WebAuthnP256.createCredential({ label })`, `WebAuthnP256.getCredential({ getPublicKey })`.
- `client.accounts.updateConfigSync({ account, nextConfig, owner })`, `client.accounts.upgradeSync({ account,
  owners, threshold, feePayer?, keyAuthorization? })` → `{ commitment, config }`, `client.accounts.getConfig`,
  `client.accounts.getConfigCommitment({ account, blockTag: 'finalized' })`, `Actions.accounts.upgrade.call(...)`
  (batchable, can sit anywhere; later calls run against the upgraded account). `kind: 'upgraded'` needs
  **Viem ≥ 2.58.13**. `Abis.configurableAccount`, `Addresses.configurableAccount`.
- Multi-owner send: `client.sendTransactionSync({ account, calls, owner })` returns a synthetic pending receipt
  (`status: 'pending'`, `transactionHash` = **operation hash**, `operation: { status, weight, threshold }`);
  later owners pass `{ account, hash, owner }`. `getTransaction` on the operation hash returns `operation`.
  Stateless alternative: `prepareTransactionRequest` once, `signTransaction` per owner, `sendTransactionSync({
  ...request, signatures })`.
- Relay: `createClient({ transport: http('https://api.tempo.xyz/rpc/sponsor', { fetchOptions: { headers: {
  'tempo-api-key': … } } }) })` or local `withRelay(http(), { plugins: [Relay.accounts({ store })] })`; host your
  own with `Relay.create({ client, plugins: [Relay.accounts({ store }), Relay.feePayer({ account })] })` →
  `{ fetch }`. Store: `Store.memory()` (tests only) or `Store.from({ getItem, setItem, removeItem,
  compareAndSet(key, expected, value) })` (atomic CAS required). Relay picks a deterministic minimal quorum
  (higher weight first, address tiebreak). Pending approvals sit on random **nonce lanes**.
- Sponsored multi-owner: `feePayer: true` (relay signs after quorum) or a local `feePayer` account.
  `cast mktx --tempo.digest` refuses sponsored txs. Public testnet sponsor `https://sponsor.moderato.tempo.xyz`
  (no API key; validity window must end within 1 hour; `--tempo.expires 300` is the max used).
- `verifyHash` / `verifyMessage` / `verifySiweMessage` return false for a retired root key (they read the
  commitment, also with `mode: 'eoa'`).
- CLI (Foundry ≥ 1.10): `cast wallet new --configurable-account | --eoa`, `cast wallet owners [add|remove]
  --weight --threshold [--json]`, `cast wallet upgrade --owner ADDR[:W] --threshold [--force]`, `cast mktx
  --raw-unsigned --tempo.digest`, `cast wallet sign --no-hash [--p256]`, `cast wallet assemble`, `cast publish`,
  `--tempo.owner private-key://|env://|keystore://|account://|ledger://`, `--tempo.config`, `--tempo.sponsor`,
  `--tempo.sponsor-signer`, `--tempo.print-sponsor-hash`, `--tempo.sponsor-sig`, `--sponsor-url`,
  `cast rpc tempo_fundAddress`. Testnet RPC `https://rpc.moderato.tempo.xyz`.
- Migration checklist (guide/accounts/migrate-an-account): check `getCode` empty and commitment zero → optionally
  batch `Actions.accessKey.revoke.call` before `Actions.accounts.upgrade.call` (a reverting revoke aborts the
  migration) → sponsor with `feePayer` → confirm commitment at `blockTag: 'finalized'` → store config → after
  migrating, re-check each known access key with `accessKey.getMetadata` (old key could have added keys) and
  "Repeat on each zone once it processes the migration." "Migrate while the key is trusted."
- Upgrade best practice: after upgrade, existing access keys and channel vouchers keep working, but the root key
  can no longer sign new key authorizations, permits, channel opens/top-ups, or act as fee payer.

---

## 2. Access keys

Sources: docs/concepts/accounts/access-keys (+ /spending-limits, /call-scopes, /expiry-and-revocation,
/key-authorization, /witnesses); docs/guide/access-keys/authorize-access-keys, set-permissions-and-limits,
manage-access-keys, revoke-with-a-witness, sponsor-access-key-fees, verify-signatures;
docs/protocol/transactions/AccountKeychain; docs/agents/machine-payments/spend-controls;
docs/zones/guides/spend-with-a-card, authorize-card-payments.

### 2.1 What an access key is

- A secp256k1, P-256, or WebAuthn key, **or another configurable account** (TIP-1111, key type `configurable`),
  that signs for an account within bounds. Holds no funds. Stored and enforced by the **Account Keychain
  precompile `0xAAAAAAAA00000000000000000000000000000000`** on every Tempo Transaction it signs.
- Never counts toward a threshold; never signs a key authorization; can't upgrade or update the account.
  "A stolen access key can't add another one."
- Device key = P-256 key in Secure Enclave / Android Keystore (StrongBox) / Windows TPM / non-extractable WebCrypto
  in IndexedDB ("until the user clears the site data").
- Admin keys (T6) are dead: from T14 new admin keys are rejected (TIP-1137). Old admin keys still spend unbounded;
  their management calls revert `UnauthorizedCaller`. "A second device that manages keys becomes an owner instead."

### 2.2 Key authorization (the signed grant)

Payload = keccak256 of `rlp([chain_id, key_type, key_id, expiry?, limits?, allowed_calls?, witness?])`;
`key_type` 0 secp256k1, 1 P-256, 2 WebAuthn. Signed by the root key (single-key) or an owner quorum
(configurable). Two registration paths:
1. **Inline** (`key_authorization` field of a Tempo Transaction, signed by the new key in the same tx).
   **The authorization persists even if the calls revert.** This is the recommended onboarding path: "Defer to
   Avoid Upfront Cost" — the first payment registers the key.
2. **Direct** `authorizeKey(...)` call; rolls back if the tx reverts.

Each key ID can be authorized once (`KeyAlreadyExists`); a revoked ID can never be re-authorized
(`KeyAlreadyRevoked`). Event `KeyAuthorized(account, publicKey, signatureType, expiry)`.

`authorizeKey` overloads: legacy pre-T3 `(keyId, signatureType, expiry, enforceLimits, LegacyTokenLimit[])`; T3
`(keyId, signatureType, KeyRestrictions config)`; TIP-1053 `(keyId, signatureType, KeyRestrictions config,
bytes32 witness)`. Other keychain functions: `revokeKey`, `updateSpendingLimit(keyId, token, newLimit)`,
`setAllowedCalls(keyId, CallScope[])`, `removeAllowedCalls(keyId, target)`, `getKey(account, keyId)`,
`getRemainingLimitWithPeriod(account, keyId, token) → (remaining, periodEnd)`, `getAllowedCalls(account, keyId)
→ (isScoped, scopes)`, `getTransactionKey()` (which key signed the current tx — usable inside contracts),
`isAdminKey`, `burnKeyAuthorizationWitness`, `isKeyAuthorizationWitnessBurned`.

### 2.3 Every capability

| Capability | Exact rule |
|---|---|
| **Spending limit** | Per TIP-20 token, base units. `period: 0` = one-time lifetime cap; `period > 0` seconds = resets to full each period, **no carry-over, first period starts at authorization (not calendar)**. Once any limit is set, unlisted tokens have limit 0 (fees included). Empty list = spends no TIP-20. Duplicate token → `InvalidSpendingLimit`. Limits don't aggregate across tokens (100 on 4 stablecoins = 400). Over-limit tx reverts entirely with `SpendingLimitExceeded`. Event `AccessKeySpend(account, publicKey, token, amount, remainingLimit)` on every spend. |
| What counts | Transfers the key signs; approval **increases**; fees the account pays; tokens a precompile pulls (DEX swap input); `burnAt` burns (T12+). **Not counted:** sponsored fees; `transferFrom` spending an existing allowance; non-TIP-20 assets. |
| `updateSpendingLimit` | Sets limit **and remaining** to the new value, keeps the period (spent 400/500 → set 600 → 600 more this period). On a key with no limits it turns limits on. Reverts on expired key. |
| **Call scopes** (TIP-1011) | Entries `{ address, selector?, recipients? }`. `selector` = signature or 4-byte; `recipients` restrict the recipient of `transfer`/`transferWithMemo` or spender of `approve` only. A `transfer` scope does NOT allow `transferWithMemo` (separate selector). Out-of-scope call fails the **whole batch** with `CallNotAllowed`. No scopes = anything; empty list = nothing. Scopes don't check other args (swap tokens, vault receiver) or nested calls ("An allowed factory can deploy contracts"). `setAllowedCalls` replaces rules per named contract; `InvalidCallScope` on empty list/zero address/duplicate. |
| **Expiry** | Unix timestamp vs **block timestamp**. Past expiry → `ExpiryInPast`; after expiry → `KeyExpired`. No expiry = never expires. **No call extends an expiry; renewal = new key** (overlap allowed: old and new both spend, each to its own limit). |
| **Revoke** | `revokeKey(keyId)` immediate; sets expiry 0, limits/scopes read empty; `KeyRevoked` event; key ID burned forever. Payments stay final; **approvals it granted stay until zeroed**. |
| **Witness** (TIP-1053) | Optional 32 bytes signed into the authorization. Bind to a sign-in challenge (one signature = grant + login proof). `burnKeyAuthorizationWitness(witness)` cancels any not-yet-landed authorization carrying it (`KeyAuthorizationWitnessAlreadyBurned`); one burn cancels every authorization sharing it; doesn't revoke landed keys. Event `KeyAuthorizationWitness(account, witness)`. |
| **Freeze** | No native freeze/pause. Options: `updateSpendingLimit(key, token, 0)` (reversible "freeze", since it resets remaining), `setAllowedCalls` to an innocuous target, or revoke (permanent). |
| Recipients allowlist | Via `recipients` in a TIP-20 scope (`Scopes.tip20(token).transfer({ recipients })`). |
| Survives | Owner updates, upgrades, migrations ("Revoke Grants Explicitly"). |
| Verify signatures | `Actions.accessKey.verifyHash(client, { account, hash, signature, admin? })` — default `admin: true` accepts only root/admin; `admin: false` accepts any active access key (session-key auth). Precompile `verifyKeychainAdmin` / `verifyKeychain` on `0x5165…`. Expects **V2 keychain signature envelope**, rejects legacy. |

### 2.4 viem/tempo access-key API (exact)

`Account.fromP256(pk, { access: rootAccount })` (also `fromSecp256k1`, `fromWebCryptoP256`, `fromConfig(cfg, {
access })`), `client.accessKey.authorizeSync({ accessKey, expiry: Expiry.hours(1)|days(30)|years(1), limits: [{
token, limit, period: Period.days(1)|months(1) }], scopes: [Scopes.tip20(token).transfer({ recipients }) |
.transferWithMemo(...) | raw { address, selector, recipients }], witness })`,
`client.accessKey.signAuthorization({ account, accessKey, ... })` (offline; for multi-owner returns pending
`{ hash }` then `{ status: 'success' }`), `client.accessKey.prepareAuthorization` → `signPayload` (stateless
multi-owner), `keyAuthorization` param on any write (e.g. `client.token.transferSync({ account: accessKey,
keyAuthorization, feePayer, ... })`), `client.accessKey.updateLimitSync({ accessKey, token, limit })`,
`client.accessKey.revokeSync({ accessKey })`, `Actions.accessKey.revoke.call`, `client.accessKey.burnWitnessSync`,
`client.accessKey.isWitnessBurned`, `client.accessKey.getMetadata({ account, accessKey })`,
`client.accessKey.getRemainingLimit({ account, accessKey, token })` → `{ remaining, periodEnd }`.
Rust: `tempo_alloy::provider::keychain::{authorize_key, update_spending_limit, revoke_key}`, `KeyRestrictions`,
`CallScopeBuilder::new(token).transfer(vec![..])`, `TokenLimit { token, limit, period }`,
`KeyAuthorization::unrestricted(...)`, `.with_witness`, `TempoProviderExt::get_keychain_key`,
`get_keychain_remaining_limit_with_period`. CLI: `cast keychain authorize KEY [type] [expiry] --limit
TOKEN:AMOUNT[:30d] --scope TARGET[:SELECTORS[@RECIPIENTS]] --witness`, `cast keychain ul|revoke|check|rl|
burn-witness|is-witness-burned|verify|verify-admin`, `cast key-authorization sign`, `cast tempo
import-access-key`, `--tempo.access-key`, `--tempo.root-account`, `--tempo.configurable-access-key`.

### 2.5 Recommended patterns from the docs

- **Passkey owner + device access key** (owner-types, sign-in-with-a-passkey): passkey approves rarely; a
  non-extractable P-256 device key pays "without a prompt". This is literally Tempo's recommended consumer wallet
  shape — and Ren's.
- **Sponsored access key** (guide/access-keys/sponsor-access-key-fees): root signs offline a 30-day key, 50 OUSD
  per day, `transfer` only to one merchant; first payment carries `keyAuthorization` + `feePayer`; "Pass the fee
  payer on every transaction" or the fee counts against the limit. 2 × $1 payments leave 48 OUSD remaining.
  Off-scope payment fails with `Access key "0x…" is not allowed to make this call.`
- **Subscriptions**: "Prefer Recurring Limits for Subscriptions" — `period` + an `expiry` bounding lifetime;
  scope `transfer`/`transferWithMemo` to the merchant.
- **Agents** (spend-controls): one P-256 key **per agent runtime**, daily `period`, recipient scopes, 7-day expiry,
  re-authorize weekly; scope `transferWithMemo` because "MPP charges use TIP-20 transferWithMemo"; set `feeToken`
  to a token in `limits`; plus client caps in `mppx` (`maxAmount`, `maxDeposit`, `expectedRecipients`,
  `allowedChainIds`, `currencies`). CLI: `tempo wallet keys list|revoke`, `tempo request --max-spend 0.50
  --dry-run`. "prompt injection cannot overspend."
- **Card programs** (Zones): cardholder authorizes a Zone access key (example: `Expiry.years(1)`, 500 pathUSD per
  month, scopes `approve` on `Addresses.zoneOutbox` + `requestWithdrawal(...)`); each spend batches exact-amount
  `approve` + `requestWithdrawal` (no standing allowance); org rules lock withdrawals to the card router. Note:
  **"Zones do not enforce call scopes and limits yet"** (not live). Rotate = authorize new ID, then revoke old.
- **Server-held keys / backend payouts**: Cloud KMS/HSM key as access key with limits; owners have no limit, so
  "a key that pays with no person's approval is an access key."
- **Team / treasury**: configurable account as an access key of a parent (e.g. team 2-of-2 can spend
  2,000,000,000 base units of the treasury).
- **Sign-in**: witness = hash of server challenge (one passkey signature both grants the key and proves login).

### 2.6 Gotchas

- Fees paid by the account count against the limit, in the fee token; if the fee token isn't in `limits`, the
  key has 0 for it and the tx fails. Sponsor every access-key tx, or include the fee token.
- `transfer` scope ≠ `transferWithMemo` scope. If Ren sends memos, scope both selectors.
- Approval **increases** count, but a later `transferFrom` by the spender doesn't — a key with an approve scope can
  create an allowance whose spending escapes the limit window. Revocation does not reset approvals.
- No extend-expiry, no re-use of revoked IDs: keep a key-ID-per-grant model; store the private key at creation.
- Witness burns don't touch landed keys; revoke does. Removed owners' keys keep spending until revoked.
- Wallet-provider owners can't tell an authorization from a payment by the hash: the app must check bounds.
- WebAuthn: Tempo doesn't check origin/rpId — the app must for login flows.
- Zones: scopes/limits not enforced yet inside Zones.


---

## 3. Payments

Sources: docs/concepts/payments, docs/concepts/payments/transfers-and-memos, docs/guide/payments/{send-a-payment,
accept-a-payment, verify-a-payment, transfer-memos, transactions-and-transfers, virtual-addresses,
pay-fees-in-any-stablecoin, sponsor-user-fees}, docs/concepts/payments/{virtual-addresses,payment-channels},
docs/concepts/policies/receive-policies, docs/concepts/transactions/scheduled-execution,
docs/concepts/fees/fee-sponsorship, docs/concepts/blockspace/payment-lanes, docs/agents/machine-payments/{sessions,
subscriptions,spend-controls}, docs/api/webhooks-guide.

### 3.1 What a payment is
- A payment is a TIP-20 `transfer` (or `transferWithMemo`) call. Every TIP-20 has **6 decimals**.
- Memo: **32 bytes**, carried by `transferWithMemo`, which emits both `Transfer` and `TransferWithMemo` (memo is
  indexed). An address written as text is 42 bytes, so it "never fits in a memo".
- Transfers ride the **payment lane** (reserved blockspace). All six channel calls also use the payment lane.
- Batch: **up to 32 calls** atomically in one Tempo Transaction (docs/concepts/transactions/batch-calls).
- Cost: transfer ~50,000 gas; base fee floats **6 × 10⁸ to 1.2 × 10¹⁰ attodollars/gas**; fee = ceil(gas × gasPrice
  / 10¹²) base units. Worked example (fee-sponsorship page, testnet Dec 8 2026): 55,542 gas used × 600,000,001 =
  **0.000034** pathUSD charged.
- Upcoming T15 (payment-lanes page): "a payment call can carry up to 32 bytes after its arguments, such as an
  attribution tag. A channel `settle` or `close` can carry a configurable account's voucher signature."

### 3.2 Send (viem/tempo)
```ts
await client.token.transferSync({
  amount: parseUnits('10', 6), to, token,
  memo: toHex('INV-12345', { size: 32 }),   // optional → transferWithMemo
  feePayer: true,                           // optional → relay sponsors
})
// batch payouts: one tx, one hash, a separate memo per call
await client.sendTransactionSync({ calls: rows.map(r => Actions.token.transfer.call({ amount: r.amount, to: r.to, token, memo: r.memo })) })
```
- Independent payments in parallel: use `nonceKey` lanes (first use of a lane costs **250,000 gas**) or expiring
  nonces (`validBefore` ≤ **300 s** after inclusion).
- Before re-sending, check the hash (no double pay). Fee shows up as a transfer to FeeManager
  `0xfeec000000000000000000000000000000000000` (skip it in ledgers).
- Fees in any USD TIP-20: `client.fee.validateToken`, `client.fee.setUserTokenSync({ token })`, `client.fee.getUserToken`;
  Fee AMM converts to the validator's token at **0.9970**.

### 3.3 Accept and verify
- Watch: `client.token.watchTransfer({ args: { to }, onTransfer, token })`, or
  `getContractEvents({ abi: Abis.tip20, eventName: 'TransferWithMemo', args: { to, memo } })`.
- Verify recipe (verify-a-payment): receipt must succeed; exactly **one** `TransferWithMemo` matching
  `{ to, amount, memo }` and exactly one `Transfer` from the same sender delivering it. Record once under
  `${chainId}:${txHash}:${logIndex}`.
- Rules: "Credit a customer from a confirmed `Transfer` event, never from a balance change"; never credit from a memo
  alone; a receive policy can route the payment to the guard instead (see 3.6).
- Tempo API (needs key, `data:read`): `GET /v1/addresses/{address}/balances/{token}`,
  `GET /v1/transfers?chainId=&recipient=&token=&limit=&include=memo` (cursor/nextCursor),
  `GET /v1/transactions/{hash}?include=receipt`; tokenlist `https://api.tempo.xyz/v1/tokenlist?chainId=4217`.
  Typed client `tapimo`: `Client.create({ apiKey })`, `client.v1.transfers.$get(...)`.
- Webhooks (docs/api/webhooks-guide): events `token:transfer`, `transaction:included`, `log:emitted`,
  `block:created`, `routes:transfer.updated`, `routes:deposit.updated`; header `tempo-signature: t=<unix>,v1=<hex>`,
  HMAC-SHA256 with the whole `whsec_…` string as UTF-8 key (do not strip/base64-decode), tolerance 300 s,
  at-least-once delivery. Scopes `webhooks:read`/`webhooks:write` are **on request**.

### 3.4 Invoices, refunds, payroll (transfer-memos, transactions-and-transfers)
- Invoice: memo = invoice/order ID, verify as 3.3.
- Refund: "Use the original payment's ID, or a refund ID, as the refund's memo." Keep the refund address in the
  payment record (it won't fit in a memo). Store tx hash + transfer `id` so "a refund or a dispute finds the same
  transfers again".
- Payroll/batch: "Encode a separate reference for each call, such as one per payroll record."

### 3.5 Virtual addresses (TIP-1022, registry `0xFDC0000000000000000000000000000000000000`)
- 20 bytes = **Master ID (4)** + marker **`fdfdfdfdfdfdfdfdfdfd` (10)** + **user tag (6)**; e.g.
  `0x2fb5b208fdfdfdfdfdfdfdfdfdfd000000000001`. Every TIP-20 sent to it lands at the registered master, "with no
  sweeps and no new account state".
- Costs (testnet): mining a salt "About 4.3 billion hashes offchain"; registration **277,100 gas** (250,000 is the
  slot); deriving: none; each transfer "About 3,800 gas more".
- API: `VirtualMaster.mineSaltAsync(...)`, `client.virtualAddress.registerMasterSync({ salt })`,
  `VirtualAddress.from({ masterId, userTag })`, `VirtualAddress.parse/isVirtual`, `client.virtualAddress.resolve`,
  `getMasterAddress`. Error `InvalidMasterAddress`.

### 3.6 Receive policies (TIP-1028, guard `0xB10C000000000000000000000000000000000000`)
- Per-address token filter + sender policy (TIP-403 allowlist/blocklist, or built-ins `1` allow all / `0` reject
  all; `COMPOUND` reverts `InvalidReceivePolicyType`). Runs on `transfer`, `transferFrom`, `systemTransferFrom`,
  `mint`; not on approvals, permits, burns, fees, rewards.
- A blocked transfer **still succeeds**; funds go to the guard, which emits `TransferBlocked` (reason
  `TOKEN_FILTER` or `RECEIVE_POLICY`). Recovery authority calls `claim(to, receipt)` (once; else `InvalidReceipt`,
  wrong caller `UnauthorizedClaimer`). viem: `client.receivePolicy.{set,get,validate,claim,burn,getBlockedBalance}`.

### 3.7 Scheduled payments (docs/concepts/transactions/scheduled-execution)
- "Tempo has no scheduler." Owner signs once with `validAfter`/`validBefore`; app stores the bytes and submits
  shortly before `validAfter`. Node rejects `validAfter` **more than 120 seconds** ahead ("'valid_after' … is too
  far in the future"). Estimate gas without the window. Use a nonce lane (another key-0 tx would cancel it; nonce 0
  on that lane cancels it). Use cases named: "Delayed payouts, vesting releases, expiring quotes, and payment deadlines".

### 3.8 Streaming / metered: payment channels (TIP-1034, reserve `0x4D50500000000000000000000000000000000000`)
- `open(payee, operator, token, deposit, salt, authorizedSigner?)` pulls the deposit (no `approve`); voucher =
  EIP-712 `Voucher(bytes32 channelId, uint96 cumulativeAmount)`; payee `settle`s any time, `close`s with a capture;
  payer `requestClose` → **15-minute** grace → `withdraw`. Channels don't expire.
- "An access key signs only when its own address is the `authorizedSigner`." Accounts SDK's default scopes for a
  limited key include `open` and `topUp` on the channel reserve; the reserve is a precompile that pulls the deposit, and "Tokens a
  [precompile] pulls" count toward a key's limit (spending-limits page), so the key's limit caps the deposit.
- Gas: `open` new **298,825** ($0.00018), `open` with storage credit **60,225**, `topUp` **47,005**, `close`
  **80,913**. viem: `client.channel.{open,topUp,settle,close,requestClose,withdraw,signVoucher,getStates}`;
  2.58.x adds `getOpenSalt`, `verifyVoucher`.
- MPP `session` (docs/agents/machine-payments/sessions): "recommended payment type for repeat callers and metered
  streams"; `tempo.session({ amount, unitType: 'request'|'token', suggestedDeposit })`; templates
  `npx gitpick wevm/mppx/examples/session` (`top-up`, `sse`, `multi-fetch`, `ws`).
- T15 (TIP-1166): configurable accounts sign vouchers with owners; open with the config commitment as salt.

### 3.9 Subscriptions (docs/agents/machine-payments/subscriptions)
- An MPP subscription **is an access key** the server holds, with a periodic limit:
  `tempo.subscription({ account, amount: '5.00', currencies: [OUSD], periodCount: '1', periodUnit: 'week'|'day'|'dev_second',
  feePayer: true, requireCredential: true, resolve, store, subscriptionExpires })`; renew with
  `tempo.renewSubscription({ store, subscriptionId })`; cancel via `Subscription.fromStore(store)` (`canceledAt`).
  Stores `Store.postgres()` / `Store.durableObject()`.

### 3.10 Agent spend controls (docs/agents/machine-payments/spend-controls)
`Mppx.create({ methods: [tempo({ account: accessKey, allowedChainIds, currencies, decimals: 6, expectedRecipients,
feeToken, maxAmount: '0.50', maxDeposit: '2' })], polyfill: false })` — client-side caps on top of the chain's key limit.

---

## 4. Tempo's wallet stack

Sources: docs/quickstart/wallet-developers, docs/guide/payments/send-a-payment, docs/cli/wallet,
docs/agents/wallet/{set-up,recipes}, docs/concepts/fees/fee-sponsorship, docs/guide/payments/sponsor-user-fees,
docs/console/api-keys, docs/partners/{wallets,smart-accounts}, GitHub tempoxyz/accounts (README, src/Accounts.ts,
CHANGELOG), tempoxyz/tempo-apps (README + app READMEs), `gh api orgs/tempoxyz/repos`.

### 4.1 The pieces
| Piece | What it is | Where |
|---|---|---|
| **Tempo ID** | Tempo's OAuth/OIDC sign-in, identity and compliance service. Holds users' Tempo Accounts (email code or passkey), realms, app access tokens, access-key grants, a connections page to revoke keys. Repo `tempoxyz/id` is private. | id.tempo.xyz |
| **Tempo Wallet** | Passkey web wallet on Tempo Accounts. CHANGELOG: "Tempo Wallet no longer offers fiat or card onramps; use `mach` for MACH checkout." | wallet.tempo.xyz |
| **Accounts SDK** (`accounts`) | "Accounts SDK for Apps and Wallets building on Tempo." Sign in with Tempo, access keys, pay sheet, relay, server handlers. | accounts.tempo.com |
| **Tempo Wallet CLI** (`tempo wallet`, v1.0.5, 2026-12-14) | Terminal wallet + MPP HTTP client for agents; login through Tempo ID creates a limited access key. | tempoxyz/wallet-cli |
| **Fee payer service** | Cloudflare Worker sponsoring fees (tempo-apps `apps/fee-payer`); public testnet relay needs no key. | sponsor.moderato.tempo.xyz (README says sponsor.testnet.tempo.xyz) |
| **Fee Payer API** | Hosted JSON-RPC relay, API key. | `https://api.tempo.xyz/rpc/sponsor` |
| **Key Manager** | "WebAuthn key management service using `Handler.webAuthn` from `accounts/server`": `/register/options`, `/register`, `/login/options`, `/login`; challenges single-use via Durable Objects, held ≤60 s. | keys.tempo.xyz |
| **mpp-identity** | Issues MPP identity attestations (email OTP → EdDSA JWS, header `Identity-Attestation`, 8-digit codes, 10-min expiry, TTL 86400 s). | identity.mpp.tempo.xyz |
| Others in tempo-apps | explorer (explore.tempo.xyz), tokenlist (tokenlist.tempo.xyz), contract-verification (contracts.tempo.xyz), og, mcp-docs-indexer (mcp.tempo.xyz), snapshot viewers. | tempoxyz/tempo-apps (214 stars) |
| Tempo MCP | `https://tempo.com/mcp`: `auth_device_start`, `api_keys_create`, `demos_open`, `search`, `read`, `routes_quote`. | |

Other Tempo repos pushed this month (signals of focus): `tidx` (indexer, Postgres + ClickHouse), `machine-fetch`
("Fetch with automatic machine-payment funding for MPP and x402 clients"), `link-cli` ("Let your agents spend on
your behalf… You approve every purchase."), `openclaw-mpp` / `hermes-mpp` ("capped Tempo Wallet access keys"),
`tip.bot` ("Chat-native stablecoin micropayments"), `bridgerton` (Bridge.xyz CLI/MCP), `tempo-propamm`,
`signatures`/`rust-pq` (SLH-DSA, ML-DSA with Lean 4 proofs), `pathusd-reserves`, `plugins` (official agent plugins).

### 4.2 Accounts SDK (latest `1.39.20261216091555`, 2026-12-16; versioning `<breaking>.<minor>.<commit time>`)
- Exports: `.`, `./react`, `./wagmi`, `./plugins`, `./mpp`, `./expo`, `./lite`, `./hint`, `./test`,
  `./test/playwright`, `./internal`, `./cloudflare`, `*.native`. Peers: `viem ^2.58.8`, `mppx >=0.19.0`,
  `@wagmi/core ^3.6.7`, `react >=18`, `expo-web-browser`/`expo-secure-store >=14`.
- Browser sign-in (docs): `Accounts.create({ accessKey: () => ({ expiry: '1d', limits: [{ limit: '100', token: 'OUSD' }] }),
  chain: 'testnet', plugins: [viem()] })` → `await accounts.dialog.signIn()` (from a click) →
  `session.accessKey?.account` → `accounts.viem.token.transferSync(...)`. `accounts.pay({ amount, to, token })`
  opens Tempo ID's pay page in a frame.
- Permissions: `{ expiry?: '30m'|'1d'|…|number|false, limits?: [{ token, limit, period?, spenders? }], scopes?: … | 'any' }`.
  Default key: transfer up to **5 OUSD**, expires **1 day**. With limits and no scopes: `transfer` +
  `transferWithMemo` on each limited token, `approve` to `spenders`, `open`/`topUp` on the channel reserve.
  Unbounded keys (expiry false / no limits / `'any'`) refused unless a headless first-party app with
  `tempo-id:sign`. Keys above the "headless ceiling" fail `expiry_exceeds_maximum` / `limit_exceeds_maximum`.
- Plugins: `dialog`, `redirect`, `device` (RFC 8628 device grant, for CLIs/agents), `passkey`, `email`, `siwe`
  (EIP-4361), `local` (secp256k1 owner in store, no Tempo ID), `relay` (`apiKey` → Tempo `/rpc/sponsor/<chainId>`,
  or your own Viem relay; `authorize` callback; verifies the session token), `backend`, `tokens` (server verify of
  Tempo ID tokens), `dpop` (RFC 9449), `funding`, `viem`. Stores: Memory, File, Postgres, Redis, WorkersKv,
  DurableObject.
- Instance: `account.upgrade` (wallet.tempo passkey account → configurable when sign-in returns
  `upgradeAvailable: true`), `authorize`/`reauthorize` (headless renewal for first-party apps), `connection`
  (`remaining` live keys), `guest` (`Accounts.create({ guest: true })`), `handler` (routes `POST /access-keys`,
  `GET /client.json`, `/auth/login`, `/auth/callback`, `POST /auth/logout`, `GET /auth/session`, `POST /relay`),
  `pay`, `session`, `signOut({ everywhere })`, `switchChain`. Server: `POST /v1/access-keys/connect`.
- Revoke from an app: `Actions.account.revokeAccessKey({ redirect: true })` → Tempo ID `/access-keys/revoke` page
  where an owner passkey signs. Errors: `AccessKeyRequiredError`, `SignedOutError`, `SupersededError`,
  `RequestError` (`reason`: `foreign_account`, `rejected`, `webauthn_required`, `sso_required`, `limit_exceeds_maximum`, …).
- Recent: 1.38 `AccessKey.verifyAuthorization` (`accounts/internal`), `Actions.account.claim`; 1.37 `sso_required`;
  1.36 store-lock fix for concurrent charges, `accounts/expo` `secureStore()`. Pre-1.0 (0.21.x: `tempoWallet()`
  adapter, `Handler.webAuthn`, `accounts/mobileWebAuth`) is a different, removed API.
- Wagmi: `tempoId` connector from `accounts/wagmi`; wagmi itself ships `wagmi/tempo` and
  `wagmi/connectors/tempoWallet` (wagmi 3.7.12). `tempo.ts` is **deprecated**: "Use accounts … for fee payer and
  server handlers, and viem for chain support."

### 4.3 Fee sponsorship
- Protocol: sender signs domain `0x76` (all fields except fee token + sponsorship marker); fee payer signs `0x78`
  (all fields, fee token, sender address). Only **secp256k1** can be fee payer; P256/WebAuthn/configurable accounts
  can be sponsored. Errors `InvalidFeePayerSignature`, `SelfSponsoredFeePayer`, `RootKeyRetired`,
  `InsufficientFeeTokenBalance`. Fee payer picks the token (tx `feeToken`, else its `setUserToken` default, else
  pathUSD then OUSD). "A sponsored fee doesn't count against the sender's access key spending limits." Reverted
  tx: fee payer still pays.
- Hosted: `transport: http('https://api.tempo.xyz/rpc/sponsor', { fetchOptions: { headers: { 'tempo-api-key': … } } })`,
  client sends `feePayer: true`. Testnet keys sponsor at once; mainnet answers **`billing_required`** until the org
  has a payment method. Public testnet: `https://sponsor.moderato.tempo.xyz` (no key).
- Own relay: `Relay.create({ client, plugins: [Relay.feePayer({ account, feeToken, validate })] })`, clients use
  `withRelay(http(rpc), http(relayUrl))`. T14: relays can sponsor configurable accounts and coordinate owner
  approvals (`account_*` methods; viem ≥2.58.7 over any transport; `account_getPendingOperations` in 2.58.13).

### 4.4 Tempo API keys (docs/console/api-keys)
- Production `tempo:sk:…`, sandbox `tempo_sandbox:sk:…`; header `tempo-api-key` (or `Authorization: Bearer`).
  IP allowlist `allowedIps` (≤100 entries; else `403 api_key_ip_forbidden`). MCP-created keys expire after 30 days.
- Scopes (self-serve unless noted): `data:read`, `indexer:query`, `management:read`, `management:write`,
  `mpp:write`, `propamm:write`, `rewards:read` (on request), `rewards:write` (on request), `routes:read`,
  `routes:write` (on request), `rpc-relay:read` ("Fill and submit transactions"), `rpc-relay:sponsor` ("Pay network
  fees for transactions"), `webhooks:read`/`webhooks:write` (on request), `zone-deposit-allowlist:write` (on
  request), `zone:read`, `zone:write`. List: `GET https://api.tempo.xyz/v1/scopes`.

### 4.5 Wallet partners (docs/partners/wallets, smart-accounts)
Blockradar, Crossmint, Dynamic, Para, Privy (`sponsor: true`, CAIP-2 `eip155:4217`), Turnkey (`with-tempo`), Bridge
Wallets, BitGo (memoId), Coinbase (Prime + retail), Cubist, DFNS (`TempoModerato`), Fireblocks, Utila, Bitget, Mt
Pelerin, Gem, OKX, Rabby, Safe, Zerion; agentic: Enact, Sponge. Smart accounts: Pimlico, Safe, ZeroDev.

---

## 5. SDKs and versions (checked 2026-12-17)

Sources: docs/sdk, docs/sdk/{typescript,rust,go,python,foundry}, npm, GitHub releases, crates.io.

| SDK | Latest | Ren has | Notes |
|---|---|---|---|
| viem (`viem/tempo`) | **2.58.13** | 2.57.19 | Main TS SDK. |
| accounts | **1.39.20261216091555** | 1.3.20261123214053 (apps/web) | npm `alpha` tag is stale (`1.20261120072640.0-85c223d3`) though docs still say `accounts@alpha`. |
| mppx | **0.23.5** | 0.21.4 | MPP client/server. |
| tapimo | 0.25.1 | — | Typed Tempo API client. |
| wagmi / @wagmi/core | 3.7.12 / 3.6.10 | 2.19.5 / 2.22.1 (store only) | `wagmi/tempo`, `wagmi/connectors/tempoWallet`. |
| ox | 0.14.67 | 0.14.65 | 0.14.67: linear-time WebAuthn signature parsing. |
| prool | 0.3.0 | — | `Instance.tempo()` local node (Docker). |
| tempo.ts | 0.14.2 | — | **Deprecated/archived.** |
| tempo-alloy (Rust) | 1.17.0 (2026-12-16) | — | Needs Rust 1.100+. |
| tempo-go | v0.8.1 (2026-12-10) | — | Docs page pins v0.5.0 (packages `client`, `signer`, `transaction`, `keychain`). |
| pytempo | v0.7.0 (2026-10-31) | — | web3.py extension. |
| tempo-std (Foundry) | v0.1.6 | — | `StdPrecompiles.sol`; Foundry ≥1.10 for Tempo guides (`cast keychain`, …). |
| tempo node | v1.19.4 (2026-12-15) | — | T14 shipped in v1.19.0. |
| Tempo Wallet CLI | v1.0.5 | — | `curl -fsSL https://tempo.com/install \| bash`. |

**viem 2.57.19 → 2.58.13 (what Ren is missing):** actions `accounts.getPendingOperations` (+ relay
`account_getPendingOperations`), `channel.getOpenSalt`, `channel.verifyVoucher`, `zone.canRead`,
`zone.deriveDepositAddresses`, `zone.getOrg`, `zone.getOrgAdmin`, `zone.setReader[Sync]`; `SlhDsaShake128s` export and
`Account.fromSlhDsa128` (TIP-1190); `t15` Hardfork; TIP-1166 channel support; `kind: 'upgraded'` replaces the upgrade
form of `Account.fromConfig` (needs ≥2.58.13); default `validBefore` **55 min** on sponsored configurable-account
txs; hash-only approvals of stored configurable txs; `account_*` coordination over any transport (≥2.58.7);
Zone-authenticated `webSocket` transport (`webSocket` no longer re-exported as a value from `viem/tempo`).

**Hardforks:** T14 live (testnet Nov 24, mainnet **Dec 8 2026 15:00 UTC**). T15 targets testnet **Jan 7 2027**,
mainnet **Jan 12 2027**: SLH-DSA-SHAKE-128s owners (`0x06`, 7,889-byte sigs, recommended) and ML-DSA-65 (`0x0a`,
5,262 bytes); configurable-account voucher signers (TIP-1166); Zone organizations; in-zone transfers; zone deposit
addresses (TIP-1094); 32 trailing bytes on payment calls.

---

## 6. Gap list: Tempo features Ren doesn't use yet

What Ren uses today (grep of /Users/cyber/kova-tempo, read-only): `accessKey.authorizeSync`, `updateLimitSync`
(freeze = limit 0), `revokeSync`, `getRemainingLimit`, `getMetadata`; `Scopes.tip20(token).transfer/transferWithMemo({ recipients })`
(packages/tempo/src/keys.ts: daily/weekly periods, max $1,000/period, max 90 days); `Account.fromConfig`,
`accounts.upgrade`, `updateConfig`, `getConfigCommitment` (backup + shared wallets, own proposal/approval tables);
own `Relay.create` + `Relay.feePayer` with a sponsorship policy, `withRelay`; zone actions; `mppx` `tempo.charge`
(client + server); Accounts SDK 1.3 Sign in with Tempo (key $50/day, 30d). Watcher indexes only `Transfer` and
`TransferWithMemo`. Not found: witnesses, `verifyHash`, `setAllowedCalls`, keychain events, channels/sessions,
subscriptions, virtual addresses, receive policies, scheduled `validAfter`, `fee.setUserToken`, Tempo API/webhooks/tapimo.

Ranked by how much each strengthens a wallet whose moat is **limited spending keys**:

0. **Upgrade the stack first** (viem 2.58.13, accounts 1.39.x, mppx 0.23.5). Unlocks most items below
   (`getPendingOperations`, `verifyVoucher`, `kind: 'upgraded'`, SLH-DSA, accounts' concurrent-charge store-lock
   fix). Ren's docs/tempo/01-network-sdks-funding.md still shows the removed pre-1.0 Accounts API (`Provider`,
   `accounts/mobileWebAuth`, `tempoWallet` adapter).
1. **Keys that stream-pay: channels + MPP sessions.** A key whose address is the channel's `authorizedSigner`, with
   `open`/`topUp` scoped on `0x4D50…` and the deposit counted against its limit. Agents pay per request/token with
   zero fees per call and refunds on close. Biggest new thing a Ren key can do; Tempo calls sessions its
   "recommended payment type". (`channel.*`, `tempo.session`, `verifyVoucher`.)
2. **Subscriptions as keys, both sides.** MPP subscription = a merchant-held key with a periodic limit. Ren users
   see each subscription as a key they can cap or cancel (revoke); Ren shops sell subscriptions
   (`tempo.subscription`, `renewSubscription`). Turns the key layer into recurring billing.
3. **Live key activity from the chain.** Index Account Keychain events `AccessKeySpend`, `KeyAuthorized`,
   `KeyRevoked`, `SpendingLimitUpdated`, `KeyAuthorizationWitness(Burned)`: per-key spend feed, alerts, and keys made
   outside Ren (Tempo Wallet, Tempo ID, CLI) shown and revocable. Use `getRemainingLimitWithPeriod` for "resets in".
4. **Edit a live key instead of re-issuing.** `setAllowedCalls` / `removeAllowedCalls` change payees/scopes on the
   same key ID (expiry can't be extended; see 2.6). Ren today can only change the limit or revoke.
5. **Witnesses (TIP-1053).** Bind a grant to a sign-in challenge, or pre-sign a key grant (agent pairing link, card
   provisioning) that the owner can cancel with `burnWitness` before it lands. Safer key hand-off.
6. **Team keys: a configurable account as an access key (TIP-1111).** E.g. a 2-of-3 team key with its own budget
   on the treasury; a parent co-approves a teen's key. Extends shared wallets into budgets.
7. **Relay-coordinated approvals.** Move shared-wallet proposals to `account_*` / `getPendingOperations`
   (interoperable with Tempo Wallet), with sponsored owner approvals and `ConfigurableAccountConfigUpdated` alerts.
8. **Key-signed auth: `accessKey.verifyHash` / signature verifier `0x5165…`.** Agents and devices log in to Ren or
   to merchants with their key, proving it's live and in limits; also verify MPP/agent requests server-side.
   (`AccessKey.verifyAuthorization` in accounts 1.38.)
9. **Device-grant pairing (RFC 8628) via Accounts SDK `device` plugin.** "Connect your agent/CLI to Ren" with a code,
   minting a capped key; matches `tempo wallet login` and `openclaw-mpp`/`hermes-mpp` patterns.
10. **Scheduled payments (`validAfter`/`validBefore` on a nonce lane).** Sign-once future payouts; fits an
    allowance's first payment or salary day. Needs Ren to hold and submit bytes (no Tempo scheduler; 120 s rule).
11. **Post-quantum backup owner (T15, Jan 12 2027).** Add an SLH-DSA owner to backup wallets; strong story, low effort
    once viem 2.58.13 is in.
12. **Virtual addresses** for per-customer/per-shop deposit addresses that forward to one wallet (277,100 gas once,
    +~3,800 gas per transfer). Useful for shops/funding; not key-related.
13. **Receive policies** (only chosen dollars/senders; hold and claim the rest). Good for Ren Business compliance.
14. **Tempo API + webhooks/tapimo** to back up the watcher (`token:transfer`), and the hosted Fee Payer API as a
    fallback relay (`rpc-relay:sponsor`; mainnet needs billing). Ops, not moat.
15. **`fee.setUserTokenSync`** on Ren's fee payer so its fee token is explicit, not the pathUSD→OUSD fallback.

Caveats: Zones don't enforce key scopes/limits yet (card keys in Zones aren't enforced). Fees paid by a key count
against its limit unless sponsored. An `approve`-scoped key can create allowances that escape the limit window.
