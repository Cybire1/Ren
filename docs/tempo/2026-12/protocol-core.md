# Tempo protocol core and node: research notes

Compiled 2026-12-17 from the saved Tempo docs pages (tempo.com/docs, one file per page in
`scratchpad/tempo/pages/`) plus the `tempoxyz/tempo` GitHub repo. Every section cites its source
page(s) by docs URL path. Quoted addresses, selectors and numbers are copied verbatim.

Contents
0. Upgrade timeline at a glance (what is live today)
1. Architecture: execution client, consensus, finality, validators, DKG, payment lanes, throughput
2. The Tempo Transaction (type 0x76)
3. Account Keychain and access keys
4. TIP-20 tokens, virtual addresses, TIP-403 policies, receive policies
5. Fees, the Fee AMM, gas numbers
6. The enshrined Stablecoin DEX
7. EVM differences that bite app developers
8. Addresses, chain IDs, RPCs, explorers, faucet
Appendix A. Every precompile function with selector and activation upgrade

---

## 0. Upgrade timeline at a glance

Source: `/docs/protocol` (TIP index grouped by network upgrade).

Protocol changes ship as TIPs (Tempo Improvement Proposals, https://tips.sh) bundled into named
hardforks T0, T1, T2... Each activates on testnet before mainnet. As of 2026-12-17 mainnet is on
**T14** (activated Dec 8, 2026); **T15** is upcoming (testnet target Jan 7, 2027; mainnet target
Jan 12, 2027).

| Upgrade | Testnet | Mainnet | TIPs (what ships) |
|---|---|---|---|
| T0 | Feb 5, 2026 15:00 UTC | **Jan 16, 2026** (mainnet launch, node v1.0.0) | TIP-0001 Tempo Transaction |
| T1 | Feb 5, 2026 15:00 UTC | Feb 12, 2026 15:00 UTC | TIP-1000 State Creation Cost Increase; TIP-1009 Expiring Nonces; TIP-1010 Mainnet Gas Parameters |
| T1A / T1B / T1C | Feb 23 / Feb 23 / Mar 9, 2026 | Feb 12 / Feb 23 / Mar 12, 2026 | T1A: per-tx gas cap 16.7M → 30M. T1B: key authorizations charged as intrinsic gas, expiring-nonce replay hardening. T1C: only Keychain V2 (`0x04`) signatures; `chain_id = 0` wildcard key auth removed; precompiles Prague → Osaka |
| T2 | Mar 26, 2026 15:00 UTC | Mar 31, 2026 14:00 UTC | TIP-1004 Permit for TIP-20; TIP-1015 Compound Transfer Policies; TIP-1017 Validator Config V2 precompile; TIP-1036 T2 meta |
| T3 | Apr 21, 2026 | Apr 27, 2026 | TIP-1011 Enhanced Access Key Permissions (periodic limits, call scopes); TIP-1020 Signature Verification Precompile; TIP-1022 Virtual Addresses; TIP-1038 meta |
| T4 | May 14, 2026 | May 18, 2026 | TIP-1031 Embed consensus context in the block Header; TIP-1046 meta |
| T5 | Jun 3, 2026 | Jun 9, 2026 | TIP-1026 Token Logo URI; TIP-1030 same-tick flip orders; TIP-1033 Two-Hop FeeAMM Routing; TIP-1034 TIP-20 Channel Reserve Precompile; TIP-1035 Implicit Approval List; TIP-1045 Payment Transaction Classification; TIP-1053 Witnesses in Key Authorizations; TIP-1056 keep order ID when flip orders flip; TIP-1057 meta |
| T6 | Jun 18, 2026 | Jun 23, 2026 | TIP-1028 Address-Level Receive Policies; TIP-1049 Admin Access Keys |
| T7 | Jul 2, 2026 | Jul 9, 2026 | TIP-1060 Storage Credits; TIP-1064 DEX Order Storage Credits; TIP-1066 TIP-20 Channel Storage Credits; TIP-1067 Dynamic Base Fee; TIP-1075 Deprecate TIP-20 Rewards (T7+T8) |
| T8 | Jul 27, 2026 | Jul 30, 2026 | TIP-1042 FeeAMM TIP-403 Policy Exemptions; TIP-1062 Versioned DEX order storage; TIP-1070 Current Committee State; TIP-1075; TIP-1087 V2 DEX order storage with book indexes |
| T9 | Aug 5, 2026 | Aug 6, 2026 | TIP-1092 TIP-20 Policy IDs in TIP-403 |
| T10 | Aug 20, 2026 | Aug 21, 2026 | TIP-1091 Enshrined ZoneFactory |
| T11 | Sep 9, 2026 | Sep 10, 2026 | TIP-1093 Expiring Nonce Window to Five Minutes; TIP-1100 Increase Precompile Input Gas Cost; TIP-1105 pricing hardening meta |
| T12 | Oct 8, 2026 | Oct 13, 2026 | TIP-1006 Burn At for TIP-20; TIP-1088 Unify quote/swap fill logic; TIP-1095 Policy-Aware Channel Reserve Transfers; TIP-1106 Expiring Nonce Discriminators; TIP-1116 meta |
| T13 | Oct 29, 2026 | Nov 3, 2026 | TIP-1096 Multi-block Tempo Imports for Zones; TIP-1098 Nitro-Backed Zone Batch Verification; TIP-1115 Ordered Fallback Fee Tokens; TIP-1119 Explicit block system calls; TIP-1146 meta |
| T14 | Nov 24, 2026 15:00 UTC | **Dec 8, 2026 15:00 UTC** | TIP-1107 Configurable Accounts; TIP-1111 Configurable Account Access Keys; TIP-1113 Account Migration and Original-Key Retirement; TIP-1137 Remove Admin Access Keys; TIP-1152 meta; TIP-1154 Configurable Accounts on Zones |
| T15 (upcoming) | target Jan 7, 2027 | target Jan 12, 2027 | TIP-1094 Zone Virtual Deposit Addresses; TIP-1150 Zone Outflow Limits; TIP-1158 meta; TIP-1160 Zone TIP-20 Transfers, L1 Pause Mirroring, Predeploy Removal; TIP-1166 Configurable Account Voucher Signers for the Channel Reserve; TIP-1171 Unbounded Deposit Queues for Zones; TIP-1180 Zone Identity; **TIP-1190 SLH-DSA-SHAKE-128s key type; TIP-1193 ML-DSA-65 (post-quantum signatures)**; TIP-1196 Encrypted Zone Deposits |

T15 detail (from the network-upgrade notes, via the helper): post-quantum signature types
`0x06` SLH-DSA-SHAKE-128s (7,889-byte signatures) and `0x0a` ML-DSA-65 (5,262 bytes);
Enterprise Zones features. Node release expected ~Jan 4, 2027. **T16** targeted mid-January
2027, "Scope and dates are not final." Mainnet activation blocks known up to T2: T1 `4,494,230`,
T1B `6,253,936`, T1C `8,967,991`, T2 `12,286,033`. T12 also added an EIP-2200 2,300-gas check on
native contracts (raise hard-coded gas limits); T14 also enforces the proposer's registered fee
recipient and charges batch calls cold access only for new targets.

Not scheduled (Draft/Backlog): TIP-1001 place-only mode for next quote token, TIP-1003 client
order IDs, TIP-1005 ask swap rounding fix, TIP-1007 Fee Token Introspection, TIP-1016 exempt
storage creation from gas limits, TIP-1047 revert code creation at TIP-20-prefix addresses,
TIP-1122 SWAPN/DUPN/EXCHANGE, TIP-1124 increase calldata floor cost. Withdrawn: TIP-1059
Discounted Pure Payment Transfers, TIP-1065. Cancelled: TIP-1002, TIP-1099.

Implications for a wallet built today (Dec 2026): admin access keys are gone (T14), configurable
(multi-owner, threshold) accounts are live (T14), access keys have periodic limits + call scopes +
recipient allowlists (T3) and witnesses (T5), expiring nonces have a 300 s window (T11), virtual
addresses (T3), receive policies (T6), storage credits (T7), dynamic base fee (T7), ordered
fallback fee tokens (T13), burnAt (T12). Post-quantum key types arrive with T15.

---

## 1. Architecture: execution, consensus, finality, validators, DKG, lanes, throughput

Sources: `/docs/concepts/blockspace`, `/docs/concepts/blockspace/finality`,
`/docs/concepts/blockspace/payment-lanes`, `/docs/protocol/blockspace/payment-lane-specification`,
`/docs/guide/node*` pages, `/docs/protocol/upgrades/node-releases`, and the `tempoxyz/tempo` repo
(README, `Cargo.toml`, `crates/*`, read via `gh api` on 2026-12-17). Items marked **LIVE** came from
read-only RPC calls made by the research helper on 2026-12-17.

### 1.1 Execution client

- **Built on the Reth SDK** (README: "Built on the Reth SDK", "Fully compatible with the EVM,
  targeting the Osaka hardfork"). `reth-*` crates pinned to git rev
  `94cda3c9c353696cee0f924874681818088a494b` (Cargo.lock: `reth-ethereum` 2.12.1). Alloy 2.5–2.9,
  `alloy-primitives` 1.8.1.
- The EVM is now the `evm2 = 1.0.0` crate (no `revm` in the lockfile any more), with an optional
  LLVM JIT (`evm2-jit`, `jit` feature in `crates/evm`). Earlier releases used revm (v1.0.2: Reth
  v1.10.1 / revm v34.0.0; v1.13.0: revm 42.0.1 / Reth 2.4.0).
- Every Tempo hardfork maps to `SpecId::OSAKA` (`crates/hardfork/src/lib.rs`); T1C moved the
  precompile set from Prague to Osaka.
- Workspace version `1.19.4`, Rust edition 2024, `rust-version = "1.100.0"`, MIT/Apache-2.0.
- Protocol features are native Rust precompiles (`crates/precompiles`), not Solidity. Nonces live
  in a precompile because "Reth currently has no clean way to extend account state".

Crates (`crates/`): `consensus` (Simplex/DKG/epoch/executor/follow/gossip/peer manager/
finalization verifier), `consensus-config`, `dkg-onchain-artifacts` ("Items that are written to
chain"), `validator-config` (ed25519 signatures for ValidatorConfigV2 add/rotate), `node`,
`node-launcher`, `payload/builder`, `payload/types`, `transaction-pool`, `chainspec` (genesis for
presto/moderato/dev, bootnodes, network identity, zone verifier policy), `hardfork`,
`precompiles`, `evm`, `primitives`, `alloy` ("Tempo extensions of Alloy"), `contracts`
(bindings), `faucet`, `nitro-attestation` (AWS Nitro, for Zone proving), `state-bloat`, `corpus`,
`telemetry-util`, `ext`, `zones/*` (sequencer, prover, spf, l1, checker ExEx, exithatch, p2p,
rpc…). Binaries: `bin/tempo`, `bin/tempo-zone`, `bin/prover`.

### 1.2 Consensus

- **Commonware threshold Simplex BFT**: `crates/consensus/src/lib.rs` "A Tempo node using
  commonware's threshold simplex as consensus". Commonware crates at `2026.11.0`. Scheme
  `commonware_consensus::simplex::scheme::bls12381_threshold::vrf::Scheme`, BLS `MinSig` variant.
- Validator identities and p2p use **ed25519**; each certificate is **one BLS12-381 threshold
  signature** (not one per validator). The committee public key is the **network identity**, a
  96-byte BLS threshold public key.
- Leader selection: a VRF over the committee's threshold signature (random leaders).
- Fault model: safe while fewer than 1/3 of validators are Byzantine (3f+1). If more than 1/3 go
  offline the network **halts rather than fork**.
- Since T4 (TIP-1031) each header carries consensus context (epoch, view, parent view, proposer),
  enabling deferred verification (optimistic notarization, async background verification); on
  `main` the node always uses deferred verification.
- Consensus defaults (`crates/consensus/src/args.rs`): wait-for-proposal 1200 ms,
  wait-for-notarizations 2 s, rebroadcast-nullify 10 s, leader-skip inactivity 11,200 ms, views
  tracked 256, synchrony bound 5 s, consensus P2P on port 8000, metrics 8001.

### 1.3 Block time and finality

- Target **550 ms per block** (`DEFAULT_TARGET_BLOCK_TIME`, with a 50 ms network budget). Docs:
  "about every 0.5 seconds"; "In November 2026, mainnet averaged 537 ms per block over 10,000
  blocks". **LIVE**: last 10,000 mainnet blocks to height 54,230,394 averaged 536 ms.
- **Deterministic single-slot finality**: "A Tempo block is final in under a second, and Tempo
  never reverts a finalized block." Public RPC nodes serve only finalized blocks, so `latest`,
  `safe` and `finalized` are the same block. Measured send-to-receipt 417–884 ms.
- Blocks use millisecond timestamps (`timestampMillis`, `timestampMillisPart` header fields).

### 1.4 Validators

- **Permissioned**: "The active validator set is currently permissioned. To become a validator,
  contact the Tempo team." Only the ValidatorConfigV2 owner can `addValidator`. Rotation, IP
  updates, fee recipient, ownership transfer and deactivation are self-service.
- The docs name **no operators and no set size**. **LIVE**: `CurrentCommittee.getCommitteeMembers()`
  returned **19 ed25519 keys (mainnet, epoch 2510)** and **22 (testnet, epoch 2285)**. Partners
  advertising validator infrastructure: SenseiNode, Validation Cloud, Luganodes.
- Registry: ValidatorConfig V2 `0xCCCCCCCC00000000000000000000000000000001` (TIP-1017, T2;
  ed25519 proof-of-possession, append-only history, stable indices). V1 at `…0000`.
- Keys: ed25519 signing key (consensus identity, encrypted at rest with `age`); operator Ethereum
  address (controls the on-chain entry; Ledger/Trezor/AWS/GCP signers supported); fee recipient
  address (since T14 a block must pay the proposer's registered fee recipient; zero address burns
  fees); BLS12-381 signing share (re-dealt each DKG). Fee token via `tempo consensus set-validator-token`.
- Lifecycle: registered in epoch E → DKG player in E+1 → dealer and active in E+2 ("most
  validators enter the active set within 6 hours"). Never run one signing key on two hosts;
  failover = rotate to a pre-generated key (3–6 h offline).
- Topology: validators talk to each other only over consensus P2P; transaction intake and
  execution P2P go through ≥2 trusted follower RPC nodes (`--follow ws://<validator>:8546`);
  validator runs `--disable-discovery --trusted-only`.
- Hardware: validator 8 cores min / 16+ rec., 16/32 GB RAM, 100 GB/1 TB NVMe, 1 Gbps; RPC node
  16/32+ cores, 32/64 GB, 1/2 TB NVMe, 1/10 Gbps. Local NVMe required (no EBS/PD/NAS); chrony or
  ntpd (systemd-timesyncd "is not enough"); BBR + fq. Ports: 30303 TCP/UDP execution P2P, 8000 TCP
  consensus P2P (validators only), 8545 HTTP, 8546 WS, 9000 metrics.
- `tempo consensus` subcommands: `generate-signing-key`, `encrypt-signing-key`,
  `show-verification-key`, `create-add-validator-signature`, `create-rotate-validator-signature`,
  `rotate-validator`, `set-validator-ip-address`, `set-validator-fee-recipient`,
  `set-validator-token`, `transfer-validator-ownership`, `deactivate-validator`, `validator`,
  `info`, `claim-fees`.

### 1.5 DKG and epochs

- Commonware `bls12381::dkg::feldman_desmedt`. A ceremony runs **every epoch**: current members
  deal shares to next-epoch members, so no party holds the full key. A routine **reshare** keeps
  the network identity; a **full DKG** replaces it (scheduled via
  `setNetworkIdentityRotationEpoch` on ValidatorConfigV2).
- **Epoch = 21,600 blocks (~3.2 hours)** on mainnet and testnet (`epochLength: 21600` in
  `presto.json`/`moderato.json`). Validator-set changes in epoch E join the DKG in E+1 and take
  effect in E+2.
- The ceremony outcome (`OnchainDkgOutcome`: epoch, public polynomial and players, next players,
  next-is-full-DKG flag) is written into the **epoch boundary block header's `extra_data`**. Since
  T8 (TIP-1070) the CurrentCommittee precompile `0xC077E00000000000000000000000000000000000` stores
  the effective committee via an epoch-boundary system call (after the last tx of the epoch's last
  block, since T13 / TIP-1119).
- Network identity rotations happened on mainnet from epoch 2042 (v1.16.1, Oct 14 2026) and on
  testnet from epoch 1747 (v1.15.1). Identity keys are compiled into the node
  (`crates/chainspec/src/network_identity.rs`); old releases fail to verify after a rotation.

### 1.6 Node modes, payload building, mempool

- **Validator** (full consensus) and **follower** (`--follow`): a lightweight engine that verifies
  consensus finalization certificates before executing blocks fetched from an upstream over WS
  (certified follow is the default since T7, `--follow.nocertify` disables it).
- Payload builder: 100 ms interval, adaptive "proposal budget estimator" paced to the 550 ms
  target, prewarming and execution-cache sharing; speculative parallel building default-off.
- Tx pool: protocol nonces plus **2D-nonce pool** (`AA2dPool`, max 64 txs per authority, 1,024 per
  lane); a **delayed pool** for txs whose `valid_after` is in the future (4,096 txs / 8 MiB); fee
  token and Fee AMM liquidity checked at admission; `--txpool.filter` local blocklist. Since
  v1.19.0 all txs go in the 2D nonce pool with a per-authority limit, subpools 200 MB.
- **Subblocks**: the design reserved a "shared gas" region for validator subblocks (nonce keys with
  top byte `0x5b`). Shared gas limit was `block_gas_limit / 10` before T4 and is **0 since T4**;
  `--consensus.enable-subblocks` was removed in v1.6.0 ("will be reintroduced in a later release").

### 1.7 Payment lanes / blockspace reservation

- Block gas limit **500,000,000** (`0x1dcd6500`); **general (non-payment) lane 30,000,000**
  (`mainBlockGeneralGasLimit` `0x1c9c380`); payment lane gets everything else, **at least
  470,000,000 (~94%)**. Header must set `general_gas_limit = 30,000,000`, `shared_gas_limit = 0`.
  Per-tx cap 30,000,000 (16,777,216 before T1A). Max 65,536 txs per block.
- Classification is **stateless** (payload only). Since T5 (TIP-1045, `is_payment_v2`) a tx is a
  payment iff every call is on the allow-list with exact ABI calldata, the access list is empty,
  the EIP-7702 and Tempo authorization lists are empty, and any `key_authorization` is ≤ 1,024
  bytes RLP. Allow-list (15 calls): TIP-20 (prefix `0x20c000000000000000000000`) `transfer`,
  `transferWithMemo`, `transferFrom`, `transferFromWithMemo`, `approve`, `mint`, `mintWithMemo`,
  `burn`, `burnWithMemo`; channel reserve `0x4D50…` `open`, `topUp`, `settle`, `close`,
  `requestClose`, `withdraw` (settle/close over 2,048 bytes are general). Contract creation is
  general. Signature type, fee payer and validity window don't change classification. Before T5
  (`is_payment_v1`) any call to a TIP-20 prefix counted. T15 (`is_payment_v3`) allows up to 32
  trailing bytes (attribution tag) and configurable-account voucher signatures.
- Ordering: payments and general txs intermix freely; a full general lane makes the builder skip
  further general txs (`ExceedsNonPaymentLimit`), payments keep filling. Lanes reserve space;
  they do not fix fees or order (both lanes pay the same base fee).

### 1.8 Throughput claims

- Docs arithmetic: a transfer between existing holders uses 31,142 gas, so 470M gas fits 15,092
  transfers per block, "about 30,000 transfers per second" at ~0.5 s blocks. Transfers to new
  addresses (~289,000 gas) fit 1,624 per block.
- Node release v1.8.0 (T5): "performance improvements that combined push throughput to 18K TPS,
  with an average block time of 500ms" (benchmark link to a GitHub Actions run).
- TIP-1000 rationale: raising state creation cost 12.5× makes a state-bloat attack cost
  "~$50M to create 1TB of state".

### 1.9 Running a node (quick reference)

- Install: `curl -L https://tempo.com/install | bash` then `tempoup` (installs to `~/.tempo/bin`;
  tempoup ≥ 0.0.18); source `cargo install --git https://github.com/tempoxyz/tempo.git tempo --root /usr/local`;
  Docker `ghcr.io/tempoxyz/tempo:<version>` (also `docker.io/tempoxyz/tempo`); local dev
  `ghcr.io/tempoxyz/tempo-localnet:latest` or `tempo node --dev` (chain id 1337).
- Verify: GPG `EE3C 5D41 EA96 3E89 6F31 0EC3 CBBF A54B 20D3 3446`, SHA256, SLSA provenance via
  `gh attestation verify`. Release tags `tempo/vX.Y.Z` since v1.17.0.
- Snapshots: `tempo download --chain mainnet|moderato --minimal|--full|--archive`;
  https://snapshots.tempo.xyz/. Validators use `--minimal`, RPC providers/indexers `--archive`.
  Mainnet minimal ~10 GB, Moderato ~100 GB (after v1.7.1 migration).
- RPC node: `tempo node --follow --http --http.port 8545 --http.api eth,net,web3,txpool,trace [--minimal]`
  (archive by default; add `consensus` to serve `consensus_*`). Default upstreams
  `wss://rpc.mainnet.tempo.xyz` / `wss://rpc.moderato.tempo.xyz`.
- Validator: `tempo node --datadir … --chain mainnet --consensus.signing-key … --consensus.secret … --telemetry-url …`.
- Bootnode lists: `https://peers.tempo.xyz` (mainnet), `https://testnet-peers.tempo.xyz/`.
- Health: `eth_syncing` false when synced; watch `net_peerCount`. Key metrics:
  `consensus_engine_dkg_manager_ceremony_successes_total` (critical if flat 12 h),
  `consensus_engine_marshal_finalized_height`, `consensus_engine_peer_manager_peers`.
- Upgrade cadence: a hardfork every two to four weeks; testnet activation announced ≥3 days ahead,
  mainnet ≥7 days (typically one week after testnet). Release priorities: Required, Recommended,
  RPC only.
- Versions: docs stop at **v1.19.3** (Dec 8, 2026, high-priority dependency security fix); GitHub
  has **`tempo/v1.19.4` (2026-12-15)** (reth bump, smaller `eth_getMultiProof` responses, breaking
  for proof clients). SDK crates `tempo-alloy`, `-primitives`, `-contracts`, `-chainspec`,
  `-hardfork` at 1.17.0 (2026-12-15). Repo: 1,060 stars, 391 forks, created 2025-06-02, 78 TIPs in
  `tips/`. `TempoHardfork` enum: Genesis, T0, T1, T1A, T1B, T1C, T2 … T14, T15, T16 (T15/T16 no
  timestamps yet). **LIVE** `tempo_forkSchedule` → `"active":"T14"`.

### 1.10 Notable tempoxyz repos

tempo (node), tempo-apps (214★, app monorepo), tidx (112★, indexer, PostgreSQL + ClickHouse),
mpp-specs / mpp / mpp-rs / pympp / mpp-go (Machine Payments Protocol), tempo-go, tempo-std
(Solidity), accounts ("Accounts SDK for Apps and Wallets"), pytempo, tempolang, wallet-cli,
bridgerton (Bridge.xyz CLI/MCP), machine-fetch, tempo-propamm, rust-pq (post-quantum). Archived:
tempo-ts, tempo-foundry (Foundry is now upstream), wallet-rs, ledger-app-tempo, zones (moved into
the main repo).

---

## 2. The Tempo Transaction (EIP-2718 type `0x76`)

Source: `/docs/protocol/transactions/spec-tempo-transaction` (TIP-0001, active since T0).

### 2.1 Fields

```rust
pub struct TempoTransaction {
    // Standard EIP-1559 fields
    chain_id: ChainId,
    max_priority_fee_per_gas: u128,
    max_fee_per_gas: u128,
    gas_limit: u64,
    calls: Vec<Call>,                 // Batch of calls executed atomically
    access_list: AccessList,          // EIP-2930
    // nonce-related
    nonce_key: U256,                  // 0 = protocol nonce; uint256.max = expiring nonce; other keys = sequences
    nonce: u64,
    // optional
    fee_token: Option<Address>,
    fee_payer_signature: Option<Signature>,   // sponsorship, secp256k1 only
    valid_before: Option<NonZeroU64>,         // expiry, unix seconds
    valid_after: Option<NonZeroU64>,          // earliest inclusion, unix seconds
    key_authorization: Option<SignedKeyAuthorization>,
    aa_authorization_list: Vec<TempoSignedAuthorization>, // EIP-7702-style, any AA sig type
}
pub struct Call { to: TxKind /* Address or Create */, value: U256, input: Bytes }
```

Key rules:
- **`calls`**: at least one call (empty list invalid). Every call MUST have `value = 0`
  (native value transfers are invalid; there is no native token to send). At most one call may be
  `Create`, and it MUST be the first call. Create is invalid when `aa_authorization_list` is
  non-empty or when an access key signs the tx. Calls execute atomically (all or nothing).
- **`valid_before` / `valid_after`**: optional, MUST be nonzero when present (nodes reject an
  explicit zero at JSON-RPC deserialization). Included only if `timestamp < valid_before` and
  `timestamp >= valid_after`.
- **`fee_token`**: optional fee-token preference; when `Some`, it overrides the fee payer's
  account-level preference (not the validator's). Must be a valid TIP-20 with enough
  balance/liquidity, otherwise the tx is rejected before execution.
- **`aa_authorization_list`**: EIP-7702 delegation where the authority may sign with secp256k1,
  P256 or WebAuthn (not just secp256k1). Follows 7702 semantics.

### 2.2 Nonces (2D nonces, nonce keys, expiring nonces)

- `nonce_key = 0`: the protocol nonce, stored in account state like Ethereum; incremented for
  regular txs, 7702 authorization or CREATE.
- `nonce_key` nonzero and not `uint256.max`: an independent sequential nonce lane ("2D nonce"),
  so one account can have many parallel in-flight txs. Keys whose most significant byte is `0x5b`
  are reserved for protocol-managed validator sequencing.
- `nonce_key = uint256.max`: **expiring nonce** (TIP-1009, T1). `valid_before` MUST be present and
  satisfy `block.timestamp < valid_before <= block.timestamp + 300` seconds (window widened to
  five minutes by TIP-1093 in T11). `nonce` is an arbitrary `uint64` discriminator (TIP-1106, T12),
  including `uint64.max`. Replay protection: `keccak256(encode_for_signing(transaction) || sender)`
  is stored in a replay set with its expiry (bounded ring buffer evicts expired entries). Changing
  only the fee-payer signature does not bypass replay protection. The replay record persists even
  if execution reverts.
- Nonces live in the **Nonce precompile `0x4E4F4E4345000000000000000000000000000000`** (ASCII
  "NONCE") because "Reth currently has no clean way to extend account state". Storage key:
  `keccak256(abi.encode(nonce_key, keccak256(abi.encode(account_address, 0))))`. Interface:
  `getNonce(address account, uint256 nonceKey) returns (uint64)` (selector `0x89535803`); errors
  `ProtocolNonceNotSupported`, `InvalidNonceKey`, `NonceOverflow`; event
  `NonceIncremented(address indexed account, uint256 indexed nonceKey, uint64 newNonce)`.
  Storage: slot 0 nonces, slot 1 `expiringNonceSeen` (replay hash => expiry), slot 2
  `expiringNonceRing`, slot 3 `expiringNonceRingPtr`.
- Gas: a new nonce stream creates storage (pre-T1B constant was 22,100 gas; do not use it, call
  `eth_estimateGas`). Expiring nonces avoid creating a permanent nonce stream.

### 2.3 Signature types (detected by length / type prefix)

| Type | Wire format | Length | Verification | Base gas |
|---|---|---|---|---|
| secp256k1 | `r‖s‖v`, no prefix | exactly 65 bytes | ecrecover | 21,000 |
| P256 | `0x01` + r, s, pub_key_x, pub_key_y, pre_hash(1 byte) | 130 bytes | P256 verify with given pubkey; if `pre_hash` then `digest = sha256(digest)` (for WebCrypto) | 26,000 (21,000 + 5,000) |
| WebAuthn | `0x02` + `authenticatorData‖clientDataJSON` + r, s, pub_key_x, pub_key_y (last 128 bytes) | 129 to 2049 bytes (max 2 KB) | parse clientDataJSON, check `type == "webauthn.get"` and unpadded Base64URL challenge, P256 verify over `sha256(authenticatorData ‖ sha256(clientDataJSON))` | 26,000 + calldata gas of webauthn_data (16/non-zero byte, 4/zero byte) |
| Keychain V2 | `0x04` + user_address (20 bytes) + inner sig (secp256k1/P256/WebAuthn) | variable | inner signature signs `keccak256(0x04 ‖ transaction_signature_hash ‖ user_address)`; then the AccountKeychain checks the key | inner cost + 3,000 (2,100 SLOAD + 900) |
| (T14) Configurable account | `0x05` signature type for configurable (multi-owner) accounts | variable | owner signatures must reach threshold | per fork |
| (T15, planned) Post-quantum | `0x06` SLH-DSA-SHAKE-128s, `0x0a` ML-DSA-65 | 7,889 / 5,262-byte signatures | TIP-1190 / TIP-1193 | per fork |

Legacy keychain prefix `0x03` is rejected from T1C onward. The P256 extra cost rationale: EIP-7951
P256 verify = 6,900 gas + 1,100 for 65 extra bytes = 8,000, minus the 3,000 ecrecover already in
21k = +5,000.

WebAuthn specifics: authenticatorData must be exactly 37 bytes (rpIdHash 32, flags 1, signCount
4); UP or UV must be set; AT and ED flags must be clear (no attested credential data or
extensions). Tempo **skips** origin verification, RP ID hash validation, the signature counter and
backup flags. The WebAuthn challenge is the sender signing hash (or the Keychain V2 hash, the
`key_authorization_digest`, or the 7702 authorization hash), never the tx hash. Follows the Daimo
P256 verifier approach. Canonical verifier: `crates/primitives/src/transaction/tt_signature.rs`.

Address derivation: secp256k1 as Ethereum. P256/WebAuthn:
`address(uint160(uint256(keccak256(abi.encodePacked(pubKeyX, pubKeyY)))))` (last 20 bytes of
keccak of the raw x‖y). A passkey therefore is an account address directly, no smart contract.

### 2.4 RLP encoding (signed envelope)

```
0x76 || rlp([
  chain_id, max_priority_fee_per_gas, max_fee_per_gas, gas_limit,
  calls,                 // list of rlp([to, value, input])
  access_list, nonce_key, nonce,
  valid_before,          // 0x80 if None
  valid_after,           // 0x80 if None
  fee_token,             // 0x80 if None
  fee_payer_signature,   // 0x80 if None, RLP list [v, r, s] if Some
  aa_authorization_list,
  key_authorization?,    // only encoded if present (no bytes when None)
  sender_signature       // TempoSignature bytes
])
```

### 2.5 Fee sponsorship byte by byte

Two signing domains: the sender signs with type byte **`0x76`**, the fee payer signs with magic
byte **`0x78`**.

Sender hash when a fee payer will sign:
```
keccak256(0x76 || rlp([chain_id, max_priority_fee_per_gas, max_fee_per_gas, gas_limit, calls,
  access_list, nonce_key, nonce, valid_before, valid_after,
  0x80,   // fee_token encoded EMPTY (skipped) so the sponsor can choose it
  0x00,   // single-byte placeholder for fee_payer_signature
  aa_authorization_list, key_authorization?]))
```
Sender hash when self-paying: same list but with `fee_token` included and `0x80` for
`fee_payer_signature`.

Fee payer hash:
```
keccak256(0x78 || rlp([chain_id, max_priority_fee_per_gas, max_fee_per_gas, gas_limit, calls,
  access_list, nonce_key, nonce, valid_before, valid_after,
  fee_token,        // ALWAYS included (20 bytes or 0x80)
  sender_address,   // 20-byte sender address: sponsor commits to this sender
  aa_authorization_list, key_authorization?]))
```

Properties: the sender's signature does not commit to the fee token, so the sponsor picks it;
the sponsor commits to fee token and sender. Neither hash includes the other signature, so both
can sign in parallel once fields are final. Fee payer signatures are **secp256k1 only**; the
recovered payer MUST differ from the sender (else invalid). Without a fee payer signature the fee
payer is the sender. Fee payer balance must cover `gas_limit * max_fee_per_gas` in the fee token.
All fee accounting (pre-charge and refund) goes through the TIP Fee Manager precompile.

Flow: user sets `fee_payer_signature = Some(Signature::default())` placeholder, signs the sender
hash, sends to sponsor; sponsor verifies, signs the 0x78 hash, replaces the placeholder,
broadcasts.

### 2.6 Validation and mempool notes

- Mempool checks: signature (P256 near ecrecover cost; WebAuthn capped at 2 KB), 2D nonce lookup
  (one extra cold SLOAD, ~2,100 gas of free work), fee payer balance (one extra account read).
- Gas: call `eth_estimateGas` on the full tx (including `key_authorization`, using the intended
  signature type). Canonical intrinsic gas: `crates/evm/src/handler.rs` and
  `crates/hardfork/src/gas_params.rs`. Pre-T1B constants (22,100 per new nonce stream, 30,000 per
  key authorization) are historical.

### 2.7 Comparisons (EIP-4337 / EIP-7702 pages)

Sources: `/docs/protocol/transactions/eip-4337`, `/docs/protocol/transactions/eip-7702`.
- vs **EIP-7702**: Tempo supports 7702 delegation via `aa_authorization_list`, but the authority
  may sign with secp256k1, P256 or WebAuthn (Ethereum: secp256k1 only), so passkey accounts can
  delegate. Sponsorship, batching, validity windows and concurrent nonces are native fields rather
  than delegated-code features.
- vs **ERC-4337**: no EntryPoint, bundler or paymaster needed. Submission is a standard RPC call
  (plus a sponsor signer if sponsored). Fees paid in any eligible USD TIP-20. "For an existing
  EIP-4337 integration, verify your provider's Tempo-compatible EntryPoint, account
  implementation, bundler, and fee handling. Prefer native Tempo Transactions."
- Browser wallets (MetaMask etc.) sign standard Ethereum txs (types 0/1/2/4 accepted, fee token
  picked by Tempo); they cannot batch, sponsor, or set fee token per tx. Access keys for a
  browser-wallet account are authorized with an explicit `authorizeKey` call to the keychain.

### 2.8 Batching, scheduling, errors (concept pages)

Sources: `/docs/concepts/transactions`, `/docs/concepts/transactions/batch-calls`,
`/docs/concepts/transactions/scheduled-execution`, `/docs/concepts/transactions/nonces`.

- Transaction types: `0x00`, `0x01`, `0x02`, `0x04` accepted (Tempo picks the fee token); `0x03`
  blob **rejected**; `0x76` Tempo Transaction. Nonzero value fails: `ValueTransferNotAllowed`,
  or `ValueTransferNotAllowedInAATx` for `0x76`. Sponsor resolving to sender: `SelfSponsoredFeePayer`.
- **Batch limits: 1 to 32 calls, each call at most 128 KiB calldata**; larger batch rejected by
  RPC with `TooManyCalls`. Calls run in order with sender as `msg.sender`; all-or-nothing; fee
  still charged and nonce still advances on revert. One exception survives rollback: an access
  key authorized by the same transaction stays authorized. Access-key call scopes are checked for
  every call before call 0 runs.
- One receipt per batch; logs in call order, then the fee `Transfer(feePayer, 0xfeec…0000, fee)`
  last. A reverted batch has `status: reverted` and only the fee log, without naming the failing
  call (use `debug_traceTransaction` or per-call `eth_call`).
- Batch gas: base + secp256k1 signature once 21,000; later call to a new target 2,600; later call
  to an already-touched target **100 (from T14)**; contract creation in call 0 500,000 + initcode.
- Validity window: `validAfter <= block.timestamp < validBefore`; zero bounds invalid;
  `validBefore > validAfter`. A node rejects a `validAfter` **more than 120 seconds ahead** of its
  clock (`'valid_after' … is too far in the future`); it holds the tx in the pool until
  `validAfter` and drops it at `validBefore`. Errors: `transaction not valid yet`,
  `transaction expired`. Tempo has no scheduler: sign now, store bytes, submit shortly before
  `validAfter`. Gas estimation with a future `validAfter` fails; estimate without the window.
  An access key must not expire at or before `validAfter` (`AccessKeyExpired`); spending limits
  are checked at inclusion. Cancellation: use the same nonce lane/nonce for another tx.
- Nonce gas (intrinsic, current): first tx of an account (key 0, nonce 0) **250,000**; later
  key-0 txs 0; new lane (nonce 0) **250,000**; existing lane **5,200**; expiring nonce **13,000**.
  Example from docs: 1,000 payouts with random lanes = 250,000,000 gas (0.15 USD); four reused
  lanes = 6,179,200 gas (0.0037 USD); expiring nonces = 13,000,000 gas (0.0078 USD).
- Expiring-nonce replay ring buffer holds **3,000,000 entries**; replay error
  `ExpiringNonceReplay`. Before T11 the window was 30 seconds; now 300. From T12 the `nonce`
  field is a free discriminator, so two otherwise identical payouts differ by nonce and still stay
  in the payment lane (no access-list trick needed). "Check the first hash before signing again,
  since a new nonce makes a second payment."
- Every contract creation increments the protocol nonce (key 0) even when sent on another key.
- Nonce keys with most significant byte `0x5b` belong to validator **subblocks** and are rejected
  for users.

---

## 3. Account Keychain and access keys

Sources: `/docs/protocol/transactions/AccountKeychain`, `/docs/protocol/transactions/spec-tempo-transaction`
(Access Keys section), `/docs/protocol/precompiles` (Account Keychain table), concept pages under
`/docs/concepts/accounts/access-keys*`.

**Precompile address: `0xAAAAAAAA00000000000000000000000000000000`** (Viem ABI `Abis.accountKeychain`).

### 3.1 Model

Three roles:
1. **Root key** (`keyId = address(0)` in tx context): the key whose public key determines the
   account address. Can call every function, no limits.
2. **Admin access keys** (T6, TIP-1049): could manage keys, no limits/scopes/expiry. **T14
   (TIP-1137) removed them**: Tempo rejects new admin keys and `authorizeAdminKey` reverts on
   mainnet and testnet for every signature type. Existing admin keys can no longer manage keys but
   keep spending without limits; revoke any you don't need.
3. **Limited access keys**: secondary keys, can have expiry, per-TIP-20 spending limits
   (one-time or recurring), call scopes; cannot call any keychain mutator (`UnauthorizedCaller`),
   cannot include a transaction-level `Create` call (factory `CREATE`/`CREATE2` inside an allowed
   call still works; scopes do not sandbox factory internals).

Key types (`SignatureType` enum): `0` Secp256k1, `1` P256, `2` WebAuthn, and since T14 `3`
configurable account. `4+` reverts with empty data. The signing key's type must equal the stored
type (P256 and WebAuthn are distinct) else `SignatureTypeMismatch(expected, actual)`.

### 3.2 KeyAuthorization (provision a key inside any Tempo tx)

```
KeyAuthorization {
  chain_id: u64,             // MUST equal executing chain; 0 is NOT a wildcard
  key_type: 0|1|2,           // Secp256k1 | P256 | WebAuthn
  key_id: Address,           // address derived from the access key's public key
  expiry: Option<NonZeroU64>,        // None = never expires (protocol stores u64::MAX)
  limits: Option<Vec<TokenLimit>>,   // None = unlimited spending
  allowed_calls: Option<Vec<CallScope>>, // None = unrestricted; Some([]) = scoped deny-all
  witness: Option<B256>,     // T5 (TIP-1053) app-defined digest, replay control
  is_admin: Option<bool>,    // T6; rejected from T14
  account: Option<Address>,  // required when an admin key signed (T6)
}
TokenLimit { token: Address, limit: U256, period: u64 }   // period 0 = one-time, else seconds
CallScope { target: Address, selector_rules: Vec<SelectorRule> } // empty rules = any selector
SelectorRule { selector: [u8;4], recipients: Vec<Address> }      // empty = any recipient
```

- Digest: `key_authorization_digest = keccak256(rlp([chain_id, key_type, key_id, expiry?, limits?, allowed_calls?, witness?, is_admin?, account?]))`.
- Signed form: `rlp([[chain_id, key_type, key_id, expiry?, ...], signature])` (two-item list,
  nested; not spliced). Signature is a primitive signature (secp256k1/P256/WebAuthn).
- Trailing-optional RLP semantics: omit fields that are None. **Never hand-encode `expiry = 0`**;
  omission is the non-expiring encoding. A literal `0x00` is invalid RLP for expiry; a final
  empty expiry is rejected.
- "Authorize and use": when the root key signs the authorization, the newly provisioned access
  key may sign the same transaction that carries it (one passkey prompt, then silent signing).
- Intrinsic gas charges for the signature, the key record, two storage slots per token limit,
  call-scope storage and witness events (TIP-1011 slot counting). Estimate with `eth_estimateGas`.

Access-key-signed tx: signature = Keychain V2 `0x04 ‖ user_address ‖ inner_sig`, where the inner
signature is over `keccak256(0x04 ‖ txSigHash ‖ account)`.

### 3.3 Spending limits

- Per TIP-20 token. `remaining`, `max`, `period`, `periodEnd` per (account, key, token):
  `spendingLimits[keccak256(account || keyId)][token]`.
- Recurring (`period > 0`): when `current_timestamp >= periodEnd`, `remaining` resets to `max`
  and `periodEnd` advances by the smallest whole number of periods past now.
- What counts: direct TIP-20 `transfer`, `transferWithMemo` (full amount), `approve` (only the
  **increase** over the previous allowance), fees paid by the account, token pulls by approved
  protocol precompiles (DEX, Fee AMM, Channel Reserve implicit approvals), and from T12 `burnAt`
  of the tx origin's tokens.
- Direct-call enforcement applies when `msg.sender == tx.origin`; `transferFrom()` is NOT limited
  (approvals indirectly bound it). NFTs and non-TIP-20 assets are not limited.
- Over limit: revert `SpendingLimitExceeded`. Event per spend:
  `AccessKeySpend(account, publicKey, token, amount, remainingLimit)`.
- `updateSpendingLimit(keyId, token, newLimit)` sets both `remaining` and `max` to `newLimit`,
  keeps `period` and `periodEnd`; enables limits if the key had none; `newLimit` must fit u128.

### 3.4 Call scopes (T3, TIP-1011)

- Key is either unrestricted (`allowAnyCalls = true`) or limited to `(target, selector,
  recipients)` tuples. `allowAnyCalls = false` + empty list = scoped deny-all.
- Checked on top-level calls the access key signs. Mismatch: `CallNotAllowed`.
- Recipient allowlists apply to recipient-bound TIP-20 selectors `transfer`, `approve`,
  `transferWithMemo`.
- Invalid shapes (zero target, duplicates, malformed recipient rules) revert `InvalidCallScope`.
- `setAllowedCalls(keyId, scopes)` creates/replaces target scopes; `removeAllowedCalls(keyId, target)`.

### 3.5 Expiry, revocation, witnesses

- Expired when `current_timestamp >= expiry`; `KeyExpired`. New expiry must be in the future
  (`ExpiryInPast`). Direct precompile callers pass `u64::MAX` for non-expiring.
- `revokeKey(keyId)`: sets `isRevoked = true`, `expiry = 0`. A revoked keyId can **never** be
  re-authorized for that account (`KeyAlreadyRevoked`).
- Witness (T5, TIP-1053): optional `bytes32` in the key authorization, emitted as
  `KeyAuthorizationWitness`. `burnKeyAuthorizationWitness(witness)` permanently invalidates future
  authorizations carrying it (requires `msg.sender == tx.origin`); does not revoke keys already
  authorized with it. Lets an app bind one authorization signature to an off-chain challenge and
  cancel an unused signed authorization.

### 3.6 Storage layout

- `keys[account][keyId]` packed slot: byte 0 signature_type, bytes 1-8 expiry (u64 LE), byte 9
  enforce_limits, byte 10 is_revoked, byte 11 is_admin.
- `keyScopes[keccak256(account || keyId)]` tree of allowlists.
- Transient: `transactionKey` (slot 4), `txOrigin` (slot 5).

### 3.7 Interface (current)

```solidity
interface IAccountKeychain {
  enum SignatureType { Secp256k1, P256, WebAuthn }
  struct TokenLimit { address token; uint256 amount; uint64 period; }
  struct SelectorRule { bytes4 selector; address[] recipients; }
  struct CallScope { address target; SelectorRule[] selectorRules; }
  struct KeyRestrictions { uint64 expiry; bool enforceLimits; TokenLimit[] limits; bool allowAnyCalls; CallScope[] allowedCalls; }
  struct KeyInfo { SignatureType signatureType; address keyId; uint64 expiry; bool enforceLimits; bool isRevoked; }
  event KeyAuthorized(address indexed account, address indexed publicKey, uint8 signatureType, uint64 expiry);
  event AdminKeyAuthorized(address indexed account, address indexed publicKey);
  event KeyAuthorizationWitness(address indexed account, bytes32 indexed witness);
  event KeyAuthorizationWitnessBurned(address indexed account, bytes32 indexed witness);
  event KeyRevoked(address indexed account, address indexed publicKey);
  event SpendingLimitUpdated(address indexed account, address indexed publicKey, address indexed token, uint256 newLimit);
  event AccessKeySpend(address indexed account, address indexed publicKey, address indexed token, uint256 amount, uint256 remainingLimit);
  // errors: UnauthorizedCaller, KeyAlreadyExists, KeyNotFound, KeyExpired, SpendingLimitExceeded,
  // InvalidSpendingLimit, InvalidSignatureType, ZeroPublicKey, ExpiryInPast, KeyAlreadyRevoked,
  // SignatureTypeMismatch(uint8 expected, uint8 actual), CallNotAllowed, InvalidCallScope,
  // InvalidKeyId, KeyAuthorizationWitnessAlreadyBurned, LegacyAuthorizeKeySelectorChanged(bytes4)
  function authorizeKey(address keyId, SignatureType signatureType, KeyRestrictions calldata config) external;                 // 0x980a6025 (T3)
  function authorizeKey(address keyId, SignatureType signatureType, KeyRestrictions calldata config, bytes32 witness) external; // 0xe3c154d2 (T5)
  function burnKeyAuthorizationWitness(bytes32 witness) external;                       // 0xcff31c46 (T5)
  function isKeyAuthorizationWitnessBurned(address account, bytes32 witness) external view returns (bool); // 0x8e6c7e11
  function revokeKey(address keyId) external;                                            // 0x5ae7ab32
  function authorizeAdminKey(address keyId, SignatureType signatureType, bytes32 witness) external; // 0x9a424307 (T6, removed T14)
  function updateSpendingLimit(address keyId, address token, uint256 newLimit) external; // 0xcbbb4480
  function setAllowedCalls(address keyId, CallScope[] calldata scopes) external;        // 0xf5456703 (T3)
  function removeAllowedCalls(address keyId, address target) external;                  // 0xf3941811 (T3)
  function getKey(address account, address keyId) external view returns (KeyInfo memory); // 0xbc298553
  function getRemainingLimitWithPeriod(address account, address keyId, address token) external view returns (uint256 remaining, uint64 periodEnd); // 0xa7f72cab (T3)
  function getAllowedCalls(address account, address keyId) external view returns (bool isScoped, CallScope[] memory scopes); // 0x0163e7ec
  function isAdminKey(address account, address keyId) external view returns (bool);    // 0x9009a18d (T6)
  function getTransactionKey() external view returns (address);                         // 0xb07fbc1a; 0x0 = root key
}
```
Removed: legacy `authorizeKey(address,uint8,uint64,bool,LegacyTokenLimit[])` `0x54063a55` and
`getRemainingLimit` `0x63b4290d` (both removed in T3).

Views: `getAllowedCalls` returns `isScoped=false` for unrestricted, `(true, [])` for deny-all and
for missing/revoked/expired keys. Missing/revoked/expired keys return zeroed limits.
`getTransactionKey()` is callable by contracts to see which key signed the current tx.

Security guidance from the spec: one access key per device+app combination; generate
non-extractable keys (WebCrypto `extractable: false`, IndexedDB), never store private keys in
plaintext. Mutators require `msg.sender == tx.origin` (no confused-deputy via contracts).

### 3.8 Practical rules from the concept pages

Sources: `/docs/concepts/accounts/access-keys`, `.../spending-limits`, `.../call-scopes`,
`.../key-authorization`, `.../expiry-and-revocation`, `.../witnesses`, `/docs/concepts/fees/fee-sponsorship`.

- An access key can be a secp256k1, P-256 or WebAuthn key, or (T14) **another configurable
  account**. A "device key" is a P-256 access key created in the device key store, never exported.
- With a configurable account (T14), the authorization is signed by owners whose weights reach
  the threshold; an access key never signs an authorization and never counts toward the
  threshold, so a stolen access key can't add another key.
- An authorization carried in a tx's `key_authorization` **persists even if the tx's calls
  revert**; a direct `authorizeKey` call rolls back on revert.
- Limits: once limits are set, **any unlisted token has limit zero, including fees paid in that
  token**; an empty list spends no TIP-20. Limits don't add across tokens (100 on four
  stablecoins = 400 total). Recurring period starts at authorization (not calendar boundaries), no
  carry-over. Testnet example: limit 100 OUSD/86,400 s, pays 25 OUSD + 0.000029 OUSD fee ⇒ remaining
  74.999971. A **sponsored fee does not count** against the sender's access-key limit.
- Scopes: `recipients` works only for `transfer`, `transferWithMemo` (recipient) and `approve`
  (spender). A `transfer` scope doesn't allow `transferWithMemo` (needs its own selector). Scopes
  check no other arguments (e.g. a swap's tokens). Selector may be given as a signature string in
  SDKs.
- Expiry: compared with block timestamp; no call extends an expiry (renewal = new key).
- T14: admin keys' management calls (including witness burns) revert `UnauthorizedCaller`; owners
  can restrict them with `updateSpendingLimit`/`setAllowedCalls` or revoke. "A second device that
  manages keys becomes an owner instead" (configurable account owners, up to 48 signers per
  account per the wallet guide).
- Signature Verifier precompile `0x5165300000000000000000000000000000000000` (T3, TIP-1020):
  `recover(hash, signature)`, `verify(signer, hash, signature)` for secp256k1/P256/WebAuthn;
  `verifyKeychain(account, hash, signature)` and `verifyKeychainAdmin` (T6);
  `verifyConfigurableAccount` (T14). Use it in contracts to verify passkey/access-key signatures
  (e.g. ERC-1271 style checks). Configurable accounts expose ERC-1271 `isValidSignature` at the
  account address (shim code).

---

## 4. TIP-20 tokens, virtual addresses, TIP-403 policies, receive policies

Sources: `/docs/protocol/tip20/spec`, `/docs/protocol/tip20/virtual-addresses`,
`/docs/concepts/payments/virtual-addresses`, `/docs/protocol/tip403/spec`,
`/docs/concepts/smart-contracts/system-contracts`, `/docs/protocol/precompiles`.

### 4.1 What TIP-20 is

TIP-20 tokens are not deployed bytecode: every address with the 12-byte prefix
`0x20c000000000000000000000` routes to one native TIP-20 precompile, each address keeping its own
balances and metadata. Anyone can create one permissionlessly through the **TIP20Factory
`0x20Fc000000000000000000000000000000000000`**. Standardized behavior across all tokens, native
speed, and deep protocol integration (fees, payment lane, DEX, spending limits).

- `decimals()` always **6**.
- Supply is bounded by `supplyCap` (default `type(uint128).max`); `newLimit`s and amounts are u128.
- Deterministic address = `0x20C000000000000000000000 || first 8 bytes of keccak256(abi.encode(sender, salt))`.
  IDs `< 1024` reserved for protocol tokens (pathUSD is ID 0); `createToken` reverts
  `AddressReserved`. Example from docs: sender `0x1111…1111`, salt `1` ⇒ `0x20c0000000000000000000008eec1c9afb183a84`.
  A call to a prefix address with no token reverts `Uninitialized`.
- Factory: `createToken(name, symbol, currency, quoteToken, admin, salt)` and a 7-arg overload
  with `logoURI`; `isTIP20(token)`; `getTokenAddress(sender, salt)`; event `TokenCreated`; errors
  `AddressReserved`, `InvalidQuoteToken`, `TokenAlreadyExists(address)`. Defaults at creation:
  `transferPolicyId = 1` (always-allow), `supplyCap = type(uint128).max`, `paused = false`,
  `totalSupply = 0`; `admin` gets `DEFAULT_ADMIN_ROLE`.

### 4.2 Beyond ERC-20 (full surface)

- **Memos**: `transferWithMemo(to, amount, bytes32 memo)`, `transferFromWithMemo(from, to, amount, memo)`,
  `mintWithMemo`, `burnWithMemo`. Memo is always a fixed 32 bytes (pack short IDs, else hash /
  external reference). Event `TransferWithMemo(address indexed from, address indexed to, uint256 amount, bytes32 indexed memo)`
  (memo is an indexed topic, so you can filter logs by memo). Not emitted when a receive policy
  redirects the transfer to the guard (memo goes into the receipt).
- **Roles** (`TIP20Roles`): `DEFAULT_ADMIN_ROLE`, `ISSUER_ROLE` (mint/burn), `PAUSE_ROLE`,
  `UNPAUSE_ROLE`, `BURN_BLOCKED_ROLE` (burn balances of addresses failing the TIP-403 sender
  check), `BURN_AT_ROLE` (T12, TIP-1006: burn from any unprotected account, ignoring policy;
  emits `Transfer(from, 0, amount)` + `BurnAt(burner, from, amount)`). `grantRole`, `revokeRole`,
  `renounceRole`, `setRoleAdmin`, `hasRole(account, role)`, `getRoleAdmin`. Event `RoleMembershipUpdated`.
  Protected addresses that `burnBlocked`/`burnAt` reject (`ProtectedAddress`): FeeManager, DEX,
  TIP20ChannelReserve, ReceivePolicyGuard, the token itself, any Zone portal prefix
  `0x5ad000000000000000000000`. `burnAt` on `tx.origin`'s tokens consumes the access key's limit.
- **Pause**: `pause()`/`unpause()`/`paused()`; paused tokens halt transfers (admin functions
  still work). `transferFeePostTx` (fee refund) runs even when paused so a pausing tx can finish.
- **Supply cap**: `supplyCap()`, `setSupplyCap(newSupplyCap)` (cannot go below current supply;
  `InvalidSupplyCap`, `SupplyCapExceeded`), event `SupplyCapUpdate`.
- **Currency**: `currency()` string (ISO 4217 code), set at creation and **immutable**. **Only
  `currency == "USD"` tokens can pay fees**, trade on the DEX, and USD tokens must use a USD quote token.
- **Quote token**: `quoteToken()`, `nextQuoteToken()`, two-phase change
  `setNextQuoteToken(newQuoteToken)` then `completeQuoteTokenUpdate()` (no cycles allowed).
  Events `NextQuoteTokenSet`, `QuoteTokenUpdate`.
- **Transfer policy**: `transferPolicyId()` (uint64, TIP-403), `changeTransferPolicyId(newPolicyId)`
  (DEFAULT_ADMIN_ROLE). Transfers check `isAuthorizedSender(from)` and
  `isAuthorizedRecipient(resolvedTo)`; mints check `isAuthorizedMintRecipient`. Failure: `PolicyForbids`.
- **Permit** (T2, TIP-1004): EIP-2612 `permit(owner, spender, value, deadline, v, r, s)`,
  `nonces(owner)`, `DOMAIN_SEPARATOR()` computed dynamically from `block.chainid`. Only `v = 27`
  or `28` accepted (0/1 not normalized). secp256k1 only.
- **Logo URI** (T5, TIP-1026): `logoURI()`, `setLogoURI(string)` max 256 bytes, scheme allowlist
  `https`, `http`, `ipfs`, `data` (case-insensitive). Recommended: square PNG/WebP. Errors
  `LogoURITooLong`, `InvalidLogoURI`. Event `LogoURIUpdated`.
- **Invalid recipient protection**: transfers to the zero address or any TIP-20-prefix address
  revert `InvalidRecipient`. Direct transfers/mints to the ReceivePolicyGuard revert `AddressReserved`.
- **Rewards**: legacy opt-in rewards (`distributeReward`, `setRewardRecipient`, `claimRewards`,
  `optedInSupply`, `globalRewardPerToken`, `userRewardInfo`, `getPendingRewards`) **deprecated by
  TIP-1075 (T7/T8)**: `distributeReward` and `setRewardRecipient` are successful no-ops;
  `claimRewards` only pays previously settled balances.
- **Implicit approvals** (T5, TIP-1035): StablecoinDEX, FeeAMM and TIP20ChannelReserve pull
  tokens via an internal system transfer with no prior `approve` (still enforces balance,
  TIP-403, access-key spending limits; emits standard `Transfer`). `isImplicitlyApproved(addr)`
  on the Address Registry.
- **System hooks** (not in the public ABI): `system_transfer_from`, `transfer_fee_pre_tx`,
  `transfer_fee_post_tx`.
- **Errors**: `ContractPaused`, `PermitExpired`, `InvalidSignature`, `InsufficientAllowance`,
  `InsufficientBalance(currentBalance, expectedBalance, token)`, `InvalidAmount`,
  `InvalidCurrency`, `InvalidQuoteToken`, `InvalidRecipient`, `InvalidTransferPolicyId`,
  `InvalidSupplyCap`, `PolicyForbids`, `SupplyCapExceeded`, `Unauthorized`, `ProtectedAddress`,
  `LogoURITooLong`, `InvalidLogoURI`.
- Invariants: `totalSupply == Σ balances`; `totalSupply <= supplyCap`; system transfers never
  change supply. "Use the ABI, not storage slots."

### 4.3 Payment-channel reserve (TIP20ChannelReserve, T5, TIP-1034)

Enshrined precompile at **`0x4D50500000000000000000000000000000000000`** (ASCII `MPP`, the Machine
Payments Protocol). Functions: `open(payee, operator, token, uint96 deposit, salt, authorizedSigner)`,
`topUp`, `settle(descriptor, uint96 cumulativeAmount, signature)` (EIP-712 voucher
`Voucher(bytes32 channelId,uint96 cumulativeAmount)`), `close`, `requestClose`, `withdraw` (after
`CLOSE_GRACE_PERIOD`), `computeChannelId`, `getChannel`, `getChannelState(sBatch)`,
`getVoucherDigest`, `storageCredits(payer)` (T7), `verifyVoucher` (T15, planned). Policy rules
(TIP-1095, T12): open/topUp authorize logical payer and payee; settle/close recheck payer→payee
issuer policy; refunds go only to the payer. T15 (TIP-1166) lets configurable accounts sign
vouchers via an opening commitment in `salt` (errors `SaltNotSignerCommitment`,
`SignerConfigChanged`, `RootKeyRetired`); close channels before migrating an account to a
configurable account. Channel calls are in the payment-lane allow-list.

### 4.4 Virtual addresses (T3, TIP-1022)

- Format (20 bytes): `masterId (4 bytes) | VIRTUAL_MAGIC 0xfdfdfdfdfdfdfdfdfdfd (10 bytes) | userTag (6 bytes)`.
  Example `0x2fb5b208fdfdfdfdfdfdfdfdfdfd000000000001`.
- Registry: **Address Registry `0xFDC0000000000000000000000000000000000000`**.
  `registerVirtualMaster(bytes32 salt) returns (bytes4 masterId)`: keccak of caller address +
  salt must start with **4 zero bytes (32-bit proof of work, ~4.3 billion hashes on average)**;
  bytes 4-7 of the hash become the masterId (`ProofOfWorkFailed`, `MasterIdCollision`). Other
  functions: `getMaster(bytes4)`, `isVirtualAddress`, `decodeVirtualAddress`,
  `resolveVirtualAddress`, `resolveRecipient(to)`, `isImplicitlyApproved` (T5).
- TIP-20 `transfer`, `transferFrom`, `transferWithMemo`, `transferFromWithMemo`, `mint`,
  `mintWithMemo` resolve the virtual address to the master **inside the same precompile call**:
  no sweep transaction, no balance at the virtual address (`balanceOf(virtual) == 0`).
  Emits two `Transfer`s: sender→virtual, virtual→master (indexers must collapse into one deposit;
  memo/mint variants add `TransferWithMemo`/`Mint` in between). Decode `userTag` (last 6 bytes)
  for attribution.
- Policies and receive policies apply to the master. Non-TIP-20 tokens sent to a virtual address
  do not forward (stranded); protocols that mint LP shares/receipts to a literal virtual address
  can strand positions. TIP-403 membership functions reject virtual addresses.
- Testnet example: master `0xBcd4042DE499D14e55001CcbB24a551F3b954096`, masterId `0x2fb5b208`.
- T15 extends virtual deposit addresses to Zones (TIP-1094).

### 4.5 TIP-403 Policy Registry (compliance)

**Registry `0x403c000000000000000000000000000000000000`** (Viem `Abis.tip403Registry`).

- Built-in policy IDs: **`0` = always-reject**, **`1` = always-allow**. Custom IDs start at `2`
  (`policyIdCounter` starts at 2). Policy IDs are `uint64`.
- Types: `WHITELIST` (only members may transfer), `BLACKLIST` (members blocked), `COMPOUND`
  (T2, TIP-1015: `createCompoundPolicy(senderPolicyId, recipientPolicyId, mintRecipientPolicyId)`,
  immutable references; underlying simple policies remain editable).
- Functions: `createPolicy(admin, policyType)`, `createPolicyWithAccounts(admin, policyType, accounts[])`,
  `setPolicyAdmin`, `modifyPolicyWhitelist(policyId, account, allowed)`,
  `modifyPolicyBlacklist(policyId, account, restricted)`, `isAuthorized`, `isAuthorizedSender`,
  `isAuthorizedRecipient`, `isAuthorizedMintRecipient` (T2), `policyExists`, `policyData`,
  `compoundPolicyData`, `tokenTransferPolicyId(token)` and `migrateTransferPolicyIds(tokens[])`
  (T9, TIP-1092: token→policy binding lives in the registry). Events `PolicyCreated`,
  `PolicyAdminUpdated`, `WhitelistUpdated`, `BlacklistUpdated`. Errors `Unauthorized`,
  `IncompatiblePolicyType`, `PolicyNotFound`.
- Policies are shared: many tokens can point at the same policy for consistent KYC/AML.
- The DEX itself must be authorized by both pair tokens' policies, so an issuer can stop DEX
  trading of its token; makers must be authorized too (`cancelStaleOrder` lets anyone remove
  orders whose maker lost authorization).
- Fee path (TIP-1042, T8): fee payer must pass sender authorization on the fee token; FeeManager
  needs no recipient authorization for fee deposits; refunds skip recipient/receive checks.

### 4.6 Receive policies (T6, TIP-1028) and ReceivePolicyGuard

- An **account** (receiver) sets `setReceivePolicy(senderPolicyId, tokenFilterId, recoveryAuthority)`
  on the TIP-403 registry; read with `receivePolicy(account)`; enforced by
  `validateReceivePolicy(token, sender, receiver)`. Both IDs must be simple or built-in (no
  compound). Order: token filter first (`TOKEN_FILTER = 1`), then sender policy against the
  originator (`RECEIVE_POLICY = 2`), else `NONE = 0`.
- Rejection does **not revert**: the token credits the **ReceivePolicyGuard
  `0xB10C000000000000000000000000000000000000`** and records a receipt; guard emits
  `TransferBlocked(token, receiver, blockedNonce, amount, receiptVersion, receipt)`. Receipts are
  not enumerable on chain; indexers must subscribe to `TransferBlocked`. Wallets must check for
  held receipts before showing "received".
- `recoveryAuthority`: `address(0)` = original sender/minter controls recovery; the receiver
  itself; or a third party. Guard functions: `claim(address to, bytes receipt)`,
  `balanceOf(bytes receipt)`, `burnBlockedReceipt(bytes receipt)` (needs `BURN_BLOCKED_ROLE`).
  Claim to the resolved receiver resumes delivery; any other destination is a reroute with full
  policy revalidation.
- Applies to `transfer`, `transferFrom`, memo variants, `systemTransferFrom`, `mint`,
  `mintWithMemo`, DEX `withdraw` and swap outputs, fee distribution. Not to `approve`, `permit`,
  `burn`, fee deposits/refunds. Channel operations revert instead of holding.

### 4.7 Tokens on mainnet (from `/docs/concepts/stablecoins/ousd-and-pathusd`)

| Token | Address | Issuer | Quote token | Role |
|---|---|---|---|---|
| OUSD (Open USD) | `0x20c0000000000000000000006a37da5c996874be` | Open Standard (founding partners Coinbase, Mastercard, Shopify, Stripe, Visa); native, no bridge; 1:1 mint/redeem, no fee | pathUSD | Recommended for balances, payments, fees |
| pathUSD | `0x20c0000000000000000000000000000000000000` | Bridge (Stripe), 1:1 USD reserves; USDC.e deposit mints pathUSD | none (zero address, immutable) | Root quote token, default validator fee token, hardcoded constant |
| USDC.e | (see token list) | Stargate (bridged USDC) | OUSD | Bridged USDC |
| USDT0 | (see token list) | USDT0 | OUSD | Bridged USDT |

Testnet uses the same OUSD/pathUSD addresses (no value). Verified token list:
`https://api.tempo.xyz/v1/tokenlist?chainId=4217` (Uniswap Token Lists format; older host
`tokenlist.tempo.xyz` forwards). Endpoints `GET /v1/verified-tokens/{address}`,
`GET /v1/tokens/{symbol}`, `GET /v1/tokens/{token}/logo`. Verification requested in Tempo Console.

---

## 5. Fees

Sources: `/docs/protocol/fees/spec-fee`, `/docs/protocol/fees/spec-fee-amm`,
`/docs/concepts/fees/base-fee`, `/docs/evm-differences`, `/docs/concepts/stablecoins/ousd-and-pathusd`.

### 5.1 Units and formula

- **No native token.** Gas prices (`max_fee_per_gas`, `max_priority_fee_per_gas`,
  `base_fee_per_gas`) are in **attodollars (10^-18 USD) per gas**. One TIP-20 base unit = 1
  microdollar = 10^12 attodollars.
- Fee in token base units = **`ceil(effective_gas_price * gas_used / 10^12)`**. Example: 31,142
  gas × 600,000,001 = 18,685,200,031,142 attodollars = 18.69 base units → charged 19 (0.000019 OUSD).
- Tools built for Ethereum show 600,000,000 attodollars/gas as "0.6 gwei".

### 5.2 Dynamic base fee (T7, TIP-1067)

- EIP-1559 integer update with **fixed gas target 10,000,000 gas** (not half the block limit) and
  max change denominator 8, computed from the parent's total `gas_used` across both lanes; clamped to
  **floor 6 × 10^8 (600,000,000) and cap 1.2 × 10^10 (12,000,000,000) attodollars per gas**.
  Before T7 the base fee was a fixed 2 × 10^10; the cap is 40% below it.
- Normal usage sits at the floor. From cap to floor: ~23 empty blocks (~12 s). Floor back to cap
  with 30M-gas blocks: ~7 s. Below target lowers at most 12.5% per block.
- Priority fee: charged `min(maxFeePerGas, baseFee + maxPriorityFeePerGas)`. **Mainnet suggests
  priority fee 0, testnet 1 attodollar/gas.** The validator receives the whole fee (base fee
  included; nothing is burned). Errors: `FeeCapLessThanBaseFee` (maxFeePerGas < 600,000,000),
  `PriorityFeeGreaterThanMaxFee`. Recommended `maxFeePerGas` ≈ 1.2× current base fee.
- Costs: TIP-20 transfer to existing holder ~50,000 gas = **$0.00003 at floor, $0.0006 at cap**
  (measured testnet transfer: 31,142 gas ≈ $0.0000187); transfer to a new address ~300,000 gas
  ($0.00018 / $0.0036); 1 KB contract deploy 1,800,000 gas ($0.0011 / $0.0216); 24,576-byte
  deploy 25,900,000 gas ($0.0155 / $0.3108).

### 5.3 Gas parameters (mainnet) and state creation (TIP-1000, TIP-1010)

| Parameter | Value |
|---|---|
| Base fee cap / floor | 1.2 × 10^10 / 6 × 10^8 attodollars per gas |
| Total block gas limit | 500M gas at genesis (`0x1dcd6500`); consensus fixes no value, change < 1/1024 of parent per block |
| General (non-payment) gas limit | 30M gas/block (`mainBlockGeneralGasLimit` `0x1c9c380`) |
| Per-transaction gas cap | 30,000,000 (Ethereum 16,777,216) |
| New storage slot (SSTORE 0→non-0) | 250,000 (Ethereum 20,000) |
| First transaction from an account | +250,000 |
| Contract creation | 500,000 (Ethereum 32,000) |
| Contract code per byte | 1,000 (Ethereum 200) |
| Precompile input | `30 × ceil(calldata_length / 32)` gas (TIP-1100, T11) |
| Duplicate validation | 20 gas per value processed (TIP-1105) |
| Signature base gas | secp256k1 21,000; P256 26,000; WebAuthn 26,000 + data; keychain inner + 3,000 |

- **Storage credits (T7, TIP-1060)**: clearing a slot earns a credit toward the next new slot.
  Precompile `0x1060000000000000000000000000000000000000`: `balanceOf(account)`, `budgetOf`,
  `modeOf`, `setBudget(uint64 credits)`, `setMode(Mode)`. DEX orders and channels have their own
  credit accounting (`storageCredits(user)`).
- Precompile calldata must be canonical ABI (no gaps/overlaps/nonzero padding; trailing bytes
  allowed from T12). DELEGATECALL/CALLCODE to a Tempo precompile reverts `DelegateCallNotAllowed()`.

### 5.4 Fee payment lifecycle

Pre-execution: determine fee payer (sender, or recovered sponsor); determine fee token (5.5);
`max_fee = ceil(gas_limit * gas_price / 10^12)`; deduct from fee payer; check the Fee AMM can
convert it (pool must hold at least `floor(max_fee * 0.9970)` of the validator token; reserved for
the tx). Any failure ⇒ **tx invalid, cannot be included** (unlike an included tx whose call
reverts, which still pays). Post-execution: actual fee = `ceil(gas_used * gas_price / 10^12)`;
refund the rest; emit one `Transfer(feePayer → FeeManager)` for the net fee; swap into the
validator's token at 0.9970 per hop; accumulate in FeeManager for the block's fee recipient
(inferred from `block.coinbase`); anyone calls `distributeFees(validator, token)` to pay out. Fee
hooks cost no gas from the user's perspective. Fee payments also count against an access key's
spending limit.

### 5.5 Fee token selection (precedence)

1. Transaction `fee_token` field (Tempo tx only).
2. Fee payer's account default: `FeeManager.setUserToken(token)` (`userTokens(user)` to read).
   Non-Tempo tx whose top-level call is `setUserToken(token)` pays with that token.
3. TIP-20 contract: top-level `transfer`/`transferWithMemo` on a USD TIP-20 ⇒ that token (for a
   Tempo tx, only if all calls are such calls on the same token and `fee_payer == tx.origin`).
4. Stablecoin DEX: single top-level `swapExactAmountIn`/`swapExactAmountOut` with USD `tokenIn` ⇒ `tokenIn`.
5. Fallback: pathUSD; **from T13 (TIP-1115) pathUSD then OUSD**, choosing the first whose balance
   covers `ceil(gasLimit * maxFeePerGas / 10^12)`; neither ⇒ invalid; zero fee ⇒ pathUSD.
   An explicit pathUSD fee token never falls back.

At the first level that names a token, checks are: USD TIP-20, enough balance, enough Fee AMM
liquidity; failure makes the tx invalid without trying further levels. Docs recommend setting an
explicit fee token (OUSD for most accounts).

### 5.6 Validator preference and the Fee AMM

- **FeeManager / Fee AMM precompile `0xfeec000000000000000000000000000000000000`** (one singleton
  implements both `IFeeManager` and `ITIPFeeAMM`).
- Validators call `setValidatorToken(token)` (USD TIP-20; reverts during a block built by that
  validator; `setValidatorToken(address(0))` reverts). Without a preference, validators receive
  **pathUSD**. Query `validatorTokens(recipient)`, not a network-wide assumption.
- Fee AMM = directional one-way pools per (userToken, validatorToken). Constants:
  `M = 9970`, `N = 9985`, `SCALE = 10000`, `MIN_LIQUIDITY = 1000`.
  - **Fee swaps** (protocol only): `amountOut = amountIn * 9970 / 10000` (0.3% to LPs).
  - **Rebalancing swaps** (anyone, arbitrage): `rebalanceSwap(userToken, validatorToken, amountOut, to)`
    buys the collected user token with validator token: `amountIn = floor(amountOut * N / SCALE) + 1`
    validator-token units per `amountOut` user-token units, i.e. **0.9985 validator token per user
    token, plus 1 base unit** (the spec also phrases this as a price of ~1.0015 user token per
    validator token). Example: taking 100 OUSD costs 99.850001 USDC.e. A full cycle (fees at 0.9970,
    rebalance at 0.9985) leaves LPs 0.15%. Two-hop fee route ≈ 0.9940.
  - **Two-hop routing** (T5, TIP-1033): if the direct pool is short, route through
    `userToken.quoteToken()`; validator gets `floor(floor(x × 9970/10000) × 9970/10000)`.
  - Liquidity: `mint(userToken, validatorToken, amountValidatorToken, to)` deposits validator
    token only; first LP gets `floor(amount/2) - MIN_LIQUIDITY` shares; LP shares tracked in
    `liquidityBalances(poolId, account)` (no ERC-20). `burn(...)` pro-rata. `getPool`, `getPoolId`,
    `pools`, `totalSupply`.
  - Events: `RebalanceSwap`, `Mint`, `Burn`, `UserTokenSet`, `ValidatorTokenSet`. Fee swaps emit no event.
- Example: user pays 1.0 USDG max, uses 0.8, refund 0.2, AMM swaps 0.8 USDG → 0.7976 USDT for a
  USDT-preferring validator.

### 5.7 Sponsorship summary

`fee_payer_signature` (secp256k1 only, magic byte `0x78`, commits to fee token + sender; see 2.5).
Sponsor must differ from sender (`SelfSponsoredFeePayer`). Sponsor's account-level fee token
applies when the tx doesn't name one. No paymaster/bundler. Tempo hosts a Fee Payer API
(`https://api.tempo.xyz/rpc/sponsor`, API key, mainnet and testnet) and a public testnet sponsor
`https://sponsor.moderato.tempo.xyz` (section 8.4); or self-host a Viem Relay with the fee-payer plugin.

---

## 6. The enshrined Stablecoin DEX

Sources: `/docs/protocol/exchange/spec`, `/docs/concepts/exchange*`, `/docs/protocol/precompiles`.

**Singleton precompile `0xdec0000000000000000000000000000000000000`** (Viem `Abis.stablecoinDex`).

- Central limit order book, price-time priority (FIFO within a tick), immediate execution
  against the book, **no trading fee** (makers earn the spread). USD TIP-20s only.
- **Pairs only between a token and its `quoteToken()`**; quote relations cannot be circular, so
  liquidity forms a **tree rooted at pathUSD** and there is exactly one route between any two
  stablecoins. Multi-hop swaps/quotes follow that path automatically. Current tree: OUSD→pathUSD;
  USDC.e and USDT0 → OUSD (their admins moved quote token from pathUSD to OUSD).
- Prices: `PRICE_SCALE = 100_000`, `price = 100_000 + tick` (tick = 0.1 bp = 0.001%);
  `TICK_SPACING = 10` (1 bp grid); `MIN_TICK/MAX_TICK = ±2000` (±2% from peg);
  `priceToTick` valid for prices `[98_000, 102_000]`. Errors `InvalidTick`, `TickOutOfBounds(int16)`.
- **`MIN_ORDER_AMOUNT = 100_000_000` base units (100 tokens)**.
- **Internal balances** per user per token (`balanceOf(user, token)`, `withdraw(token, amount)`);
  order placement locks from internal balance and pulls any shortfall (implicit approval, no
  `approve` needed since T5). Fills credit makers internally.
- Orders: `place(token, uint128 amount, bool isBid, int16 tick) returns (uint128 orderId)` (bids
  lock quote, asks lock base); `cancel(orderId)` refunds to internal balance;
  `cancelStaleOrder(orderId)` anyone can call when the maker lost TIP-403 authorization;
  `getOrder`, `getTickLevel(base, tick, isBid)`, `books(pairKey)`, `nextOrderId`.
- **Flip orders**: `placeFlip(token, amount, isBid, tick, flipTick)`; when fully filled the order is
  rewritten in place on the opposite side at `flipTick` under the **same orderId** (TIP-1056, T5),
  emitting `OrderFlipped`; `flipTick >= tick` for bids, `<= tick` for asks; same-tick flips
  allowed (TIP-1030). The flip draws only from the maker's internal DEX balance; if short, or the
  maker is no longer authorized, emits `FlipFailed`. Crossed books are permitted (for flip orders).
  Flip orders = passive auto-replenishing market making around the peg.
- Swaps: `swapExactAmountIn(tokenIn, tokenOut, uint128 amountIn, uint128 minAmountOut)`,
  `swapExactAmountOut(tokenIn, tokenOut, amountOut, maxAmountIn)`, quotes
  `quoteSwapExactAmountIn/Out` (view; same fill + rounding logic as swaps since T12, TIP-1088).
  Swap output goes directly to the caller (receive policy may hold it in the guard).
- Pairs: `createPair(base)` (pair with its quote token; both USD), `pairKey(tokenA, tokenB)`
  order-sensitive (base first). T8 added book indexes (`bookIndexForKey`, `bookKeyForIndex`,
  `setBookIndex`) and versioned V2 order storage (TIP-1062, TIP-1087); T7 order storage credits.
- Pausing any token on the route makes swaps revert `ContractPaused`.
- Events: `PairCreated`, `OrderPlaced(orderId, maker, token, amount, isBid, tick, isFlipOrder, flipTick)`,
  `OrderFlipped`, `OrderCancelled`, `FlipFailed(orderId, maker, bytes4 reason)`,
  `OrderFilled(orderId, maker, taker, amountFilled, partialFill)`.
- Errors: `PairAlreadyExists`, `PairDoesNotExist`, `IdenticalTokens`, `InvalidToken`,
  `InvalidBaseToken`, `InvalidFlipTick`, `InsufficientLiquidity`, `MaxInputExceeded`,
  `InsufficientOutput`, `BelowMinimumOrderSize(uint128)`, `OrderDoesNotExist`, `Unauthorized`,
  `OrderNotStale`, `InsufficientBalance`.
- A DEX swap is a general-lane (non-payment) transaction. A single-call swap uses `tokenIn` as
  the fee token by default.
- Each direction of a pair fills only against its side; e.g. OUSD→pathUSD reverts
  `InsufficientLiquidity` when there are no bids even if the other direction fills.

- Exchange balances: new orders and swaps spend the exchange balance before the wallet; swap
  output goes to the wallet, so a swap-only account holds no exchange balance. Withdrawing more
  than the exchange balance reverts `InsufficientBalance`. Batch a trade with `withdraw` when
  proceeds must reach the wallet in the same tx.
- Swap-and-pay pattern for a wallet: quote with `quoteSwapExactAmountIn/Out`, then
  `swapExactAmountIn(tokenIn, tokenOut, amountIn, minAmountOut)` (guide example: 100 OUSD→pathUSD
  with `minAmountOut` 95_000_000, or exact-out with `maxAmountIn` 105_000_000).
- Orders guide example: `place(OUSD, 100_000_000, true, -1000)` = bid for 100 OUSD at 0.99;
  `placeFlip(OUSD, 100_000_000, true, -1000, 1000)` = bid at 0.99 that flips to an ask at 1.01.

---

## 7. EVM differences that bite app developers

Sources: `/docs/evm-differences`, `/docs/concepts/smart-contracts`,
`/docs/concepts/smart-contracts/system-contracts`, `/docs/concepts/blockspace`,
`/docs/quickstart/wallet-developers`, `/docs/concepts/stablecoins/permit`, guides under
`/docs/guide/transactions`, `/docs/guide/smart-contracts`.

EVM version: **Osaka** hard fork, every Osaka opcode supported. Code size limit 24,576 bytes,
initcode 49,152 bytes.

1. **No native token.** `BALANCE`/`SELFBALANCE` return 0. `eth_getBalance` returns the same
   placeholder for every address, ≈4.24 × 10^75 =
   `0x9612084f0316e0ebd5182f398e5195a51b5ca47667d4c9b26c9b26c9b26c9b2`, so legacy "insufficient
   balance" checks don't fire. Show TIP-20 balances (6 decimals) and use `USD` as the native
   currency symbol (Tempo supports the proposed ERC for chains without a native token, ethereum/ERCs PR 1220).
2. **Zero value everywhere.** Any tx with nonzero `value` is rejected (`ValueTransferNotAllowed`,
   `ValueTransferNotAllowedInAATx`); a value-bearing `CALL` fails; `CALLVALUE` is 0; `payable`
   functions never receive funds. Take payments with TIP-20 `transferFrom` after `approve`
   (batch them in one Tempo tx).
3. **Fees in stablecoins, chosen by a cascade** (section 5.5). A tx that can't fund its max fee in
   one token, or lacks Fee AMM liquidity, is invalid and never included (costs nothing).
   Gotchas: an `approve`+swap batch falls through to the pathUSD/OUSD fallback; an explicit
   pathUSD fee token never falls back; a paused fee token makes txs invalid and nodes drop pending
   ones. Calling a non-TIP-20 contract needs pathUSD/OUSD or a default fee token. Error names:
   `FeeTokenNotTip20`, `FeeTokenNotUsdCurrency`, `FeeTokenPaused`, `InsufficientFeeTokenBalance`,
   `InsufficientAmmLiquidity`.
4. **A TIP-20 transfer sends its full amount**; the fee is charged separately (possibly in the
   same token). Fee shows up as a final `Transfer(feePayer → 0xfeec…0000)` log in the receipt.
5. **Finality**: permissioned validators run Simplex BFT; a block is final once included, about
   every 0.5 s. No reorgs to handle; no confirmation counting.
6. **Gas caps**: per-transaction 30,000,000 (Ethereum 16,777,216); non-payment txs share a 30M
   general lane per block, so a big deploy or swap can be deferred (`ExceedsNonPaymentLimit`
   skip in the builder, tx stays in pool). A factory deploying several contracts in one tx can hit
   the cap; split them.
7. **State creation is expensive** (TIP-1000): new slot 250,000; first tx from a new account
   +250,000; contract creation 500,000 + 1,000/byte; a transfer to a fresh address ~300,000 gas;
   deployments cost 5-10× Ethereum gas. Ethereum-based estimates run low: always `eth_estimateGas`
   against Tempo. Storage credits (T7) refund part of the cost when slots are cleared.
8. **Gas prices are in attodollars**, not wei. Divide by 10^12 to get token base units.
   600,000,000 attodollars/gas shows as "0.6 gwei" in Ethereum tools. Validator gets the whole fee
   (no burn).
9. **Opcodes/tx types**: `PREVRANDAO` returns 0 (use an oracle); EIP-4844 type-3 blob txs
   rejected; Tempo Transactions are type `0x76`; types 0, 1, 2, 4 still work.
10. **Precompile semantics**: precompile accounts hold code `0xef`, `EXTCODESIZE` = 1;
   `DELEGATECALL`/`CALLCODE` revert `DelegateCallNotAllowed`; unknown selector reverts
   `UnknownFunctionSelector(bytes4)` (selector `0xaa4bc69a`), no fallback; state change in
   `STATICCALL` halts; precompile input costs 30 gas per 32-byte word; calldata must be canonical
   ABI. `eth_getStorageAt` works on precompile state, but use the ABI, not slots.
11. **TIP-20 address range**: every `0x20c000000000000000000000…` address routes to the TIP-20
   precompile; no contract can live there; transfers to a TIP-20 address revert
   `InvalidRecipient`; calls to an uncreated prefix address revert `Uninitialized`. Payment-lane
   classification, fee-token checks and DEX pairing all key off this prefix. A Solidity ERC-20
   transfer is always a general-lane (non-payment) tx.
12. **Inbound transfers can be held**: a receiver's receive policy (T6) redirects funds to the
   ReceivePolicyGuard without reverting. Credit a payment only when the confirmed `Transfer`
   event names the receiver (watch `TransferBlocked`).
13. **Virtual addresses** (T3) emit two `Transfer` events per deposit and hold no balance.
14. **Permit only for secp256k1 EOAs**: TIP-20 `permit` uses `ecrecover`, `v` must be 27/28.
   Passkey (P-256/WebAuthn), access-key and configurable accounts get `InvalidSignature`; an
   account upgraded to a configurable account gets `RootKeyRetired`. **TIP-20 has no EIP-3009
   `transferWithAuthorization`**; a signed pull payment is `permit` + `transferFrom`. For passkey
   accounts use a batch of `approve` + call, or fee sponsorship.
15. **Nonces**: every contract creation bumps the protocol nonce (key 0) even when sent on another
   nonce key, so parallel deploys get addresses in landing order; use CREATE2 (Arachnid factory
   `0x4e59b44847b379578588920ca78fbf26c0b4956c` or CreateX) for predictable addresses.
16. **Access keys can't deploy** at top level (factory calls allowed).
17. **Blocks**: millisecond timestamps (`timestampMillis` must exceed parent's); max 65,536 txs per
   block; no system transactions in the tx list since T4 (EIP-2935 parent-hash write to
   `0x0000F90827F1C53a10cb7A02335B175320002935` happens before the first tx; `setCommitteeMembers`
   on `0xC077E00000000000000000000000000000000000` after an epoch's last block). Headers carry
   consensus context (epoch, view, parent view, proposer) since T4 (TIP-1031).
18. **Tooling**: Foundry **1.10+** supports Tempo upstream (reads chain ID from RPC and applies
   Tempo tx rules automatically). `forge init -n tempo <name>` template; `cast tip20 create`,
   `cast batch-send`, `cast rpc tempo_fundAddress`; Tempo tx flags `--tempo.fee-token`,
   `--tempo.nonce-key`, `--tempo.valid-before`, `--tempo.valid-after`, `--tempo.expires`,
   `--tempo.sponsor`, `--tempo.sponsor-signer`, `--tempo.access-key`, `--tempo.root-account`.
   `tempo-std` (github.com/tempoxyz/tempo-std) ships Solidity interfaces + `StdPrecompiles`
   constants. TS: `viem/tempo` (`createClient`, actions like `token.*`, `dex.*`, `fee.*`,
   `faucet.fundSync`, `Abis.*`), chains `tempo`/`tempoTestnet` from `viem/chains`. Rust:
   `tempo_alloy::TempoNetwork` with Alloy. SDKs also for Go and Python. Contract verification:
   **contracts.tempo.xyz** (Sourcify-compatible) for 4217 and 42431.
19. **Browser wallets** sign standard Ethereum txs: no batching, no sponsorship, no per-tx fee
   token; a single-key account loses funds with its key. Upgrading to a configurable account
   (T14) keeps the address but must be signed as a Tempo Transaction by the original key.

---

## 8. Addresses, chain IDs, RPCs, explorers, faucet

Sources: `/docs/get-started/connect-to-tempo`, `/docs/quickstart/faucet`,
`/docs/quickstart/tokenlist`, `/docs/protocol/precompiles`,
`/docs/concepts/smart-contracts/system-contracts`, `/docs/concepts/blockspace`.

### 8.1 Networks

| | Tempo Mainnet | Tempo Testnet ("Moderato") |
|---|---|---|
| Chain ID | `4217` | `42431` |
| HTTP RPC | `https://rpc.tempo.xyz` | `https://rpc.moderato.tempo.xyz` |
| WebSocket RPC | `wss://rpc.tempo.xyz` | `wss://rpc.moderato.tempo.xyz` |
| Explorer | https://explore.tempo.xyz | https://explore.testnet.tempo.xyz |
| Currency symbol | `USD` | `USD` |
| Viem chain | `tempo` | `tempoTestnet` |

- Explorer paths: `/tx/<hash>`, `/address/<address>`, `/block/<number>`.
- Public RPCs rate-limit per IP and per connection (shared serverless IPs hit limits first); use
  the Tempo API (`api.tempo.xyz`, API key) or a hosted RPC provider in production.
- **Faucet (testnet only)**: `tempo_fundAddress` JSON-RPC method on the testnet RPC (params:
  `[address]`, returns funding tx hashes); Viem `client.faucet.fundSync({ account })`;
  `cast rpc tempo_fundAddress "$ADDRESS"`. Each call mints **1,000,000 OUSD and 1,000,000 pathUSD**
  in one Tempo Transaction. Faucet does not run on mainnet.
- Token list: `https://api.tempo.xyz/v1/tokenlist?chainId=4217` (mainnet) / `?chainId=42431`.
- Contract verification: `https://contracts.tempo.xyz` (Sourcify-compatible).
- Testnet suggests priority fee 1 attodollar/gas; mainnet 0.
- `eth_getBlockByNumber` returns `gasLimit` `0x1dcd6500` (500M) and `mainBlockGeneralGasLimit`
  `0x1c9c380` (30M) on both networks.

### 8.2 System precompiles (same address on mainnet and testnet)

| Precompile | Address | Since | What it does |
|---|---|---|---|
| TIP-20 tokens | `0x20c000000000000000000000` + 8-byte ID | Genesis | Every stablecoin (balances, transfers, roles, supply, memos, policies) |
| pathUSD | `0x20c0000000000000000000000000000000000000` | Genesis | Root quote token, default validator fee token (TIP-20 ID 0) |
| OUSD | `0x20c0000000000000000000006a37da5c996874be` | — | Recommended stablecoin (Open Standard) |
| TIP-20 Factory | `0x20fc000000000000000000000000000000000000` | Genesis | `createToken`, `isTIP20`, `getTokenAddress` |
| FeeManager + Fee AMM | `0xfeec000000000000000000000000000000000000` | Genesis | Fee token prefs, fee collection/refund, fee pools, `distributeFees` |
| Stablecoin DEX | `0xdec0000000000000000000000000000000000000` | Genesis | Enshrined order book, swaps, flip orders, exchange balances |
| TIP-403 Registry | `0x403c000000000000000000000000000000000000` | Genesis | Transfer policies, compound policies, receive policies |
| Account Keychain | `0xaaaaaaaa00000000000000000000000000000000` | Genesis | Access keys, spending limits, call scopes, expiry, revoke |
| Nonce | `0x4e4f4e4345000000000000000000000000000000` | Genesis | 2D nonce lanes and expiring-nonce replay set (ASCII "NONCE") |
| ValidatorConfig (V1) | `0xcccccccc00000000000000000000000000000000` | Genesis (functions removed in T15, planned) | Original validator registry, migrated to V2 |
| ValidatorConfig V2 | `0xcccccccc00000000000000000000000000000001` | T2 | Validator registry consensus reads (add/rotate/deactivate, IPs, fee recipient, DKG rotation epoch) |
| Address Registry | `0xfdc0000000000000000000000000000000000000` | T3 | Virtual address masters, resolution, implicit-approval list |
| Signature Verifier | `0x5165300000000000000000000000000000000000` | T3 | Verify/recover secp256k1, P256, WebAuthn, keychain, configurable-account signatures |
| TIP20ChannelReserve | `0x4d50500000000000000000000000000000000000` | T5 | Payment channels for MPP (ASCII "MPP") |
| ReceivePolicyGuard | `0xb10c000000000000000000000000000000000000` | T6 | Holds transfers blocked by receive policies; `claim`, `burnBlockedReceipt` |
| Storage Credits | `0x1060000000000000000000000000000000000000` | T7 | Storage-credit balance and mode |
| Current Committee | `0xc077e00000000000000000000000000000000000` | T8 | Current epoch's validator committee (`getCommitteeMembers`, system-set `setCommitteeMembers`) |
| ZoneFactory | `0x5af2000000000000000000000000000000000000` | T10 | Creates Zones and their portals |
| Zone Verifier | `0x5a56000000000000000000000000000000000000` | T13 | Checks Zone batches |
| Configurable Account | `0xaacc000000000000000000000000000000000000` | T14 | Owners/weights/threshold of configurable accounts (`deriveAccount`, `updateConfig`, `upgradeAccount`, `getConfigCommitment`) |
| Configurable Account Code (shim) | each configurable account | T14 | ERC-1271 `isValidSignature`, `onERC721Received` |

Reserved prefixes: Zone Portal prefix `0x5ad000000000000000000000` (12 bytes).

### 8.3 Predeployed EVM contracts (same addresses as other EVM chains)

| Contract | Address |
|---|---|
| ZonePortal implementation | `0x5ad1000000000000000000000000000000000000` |
| ZoneMessenger | `0x5a4d000000000000000000000000000000000000` |
| Multicall3 | `0xca11bde05977b3631167028862be2a173976ca11` |
| CreateX | `0xba5ed099633d3b313e4d5f7bdc1305d3c28ba5ed` |
| Permit2 | `0x000000000022d473030f116ddee9f6b43ac78ba3` |
| Arachnid Create2 Factory | `0x4e59b44847b379578588920ca78fbf26c0b4956c` |
| Safe Singleton Factory | `0x914d7fec6aac8cd542e72bca78b30650d45643d7` |
| ERC-8004 Identity Registry | `0x8004a169fb4a3325136eb29fa0ceb6d2e539a432` |
| ERC-8004 Reputation Registry | `0x8004baa17c55a88189ae136b182e5fda19de9b63` |
| EIP-2935 block-hash history | `0x0000F90827F1C53a10cb7A02335B175320002935` |

### 8.4 More endpoints and network facts

- Codenames: mainnet "**Presto**", testnet "**Moderato**" (an older testnet, Andantino, was
  removed in v1.1.0). Chain IDs in hex: 4217 = `0x1079`, 42431 = `0xa5bf`. Dev chain 1337.
- Source default mainnet RPC hostname is `rpc.mainnet.tempo.xyz` (v1.18.3: "`rpc.mainnet.tempo.xyz`
  is the default mainnet RPC"); docs use `rpc.tempo.xyz`. The repo README lists
  `explore.tempo.xyz` for testnet; docs say `explore.testnet.tempo.xyz`.
- Tempo API JSON-RPC: `https://api.tempo.xyz/rpc` (mainnet), `https://api.tempo.xyz/rpc/testnet`;
  anonymous limit "20 requests per second, per client IP", 64 KiB request limit anonymous
  (16 MiB with key), batches of 100, 60 s deadline. Pay-per-request with MPP credentials or API keys.
- Fee sponsorship services: Tempo Fee Payer API `https://api.tempo.xyz/rpc/sponsor` (API key,
  mainnet and testnet); public testnet sponsor `https://sponsor.moderato.tempo.xyz`
  (`cast … --sponsor-url`). Self-hosted: a Viem Relay sidecar with the fee-payer plugin.
- Zones: Tempo Enterprise Zone chain id `421700002`, portal `0x5AD0000000000000000000000000000000000002`;
  testnet Zone `1424310003`, portal `…0003`; RPC `https://api.tempo.xyz/rpc/<zoneChainId>` with an
  API key; chain id = `421700000 + zoneId` (mainnet), `1424310000 + zoneId` (testnet).
- Indexer: `GET https://api.tempo.xyz/v1/indexer/query` (tidx), scope `indexer:query`; without a
  key returns 402 with MPP pricing $0.0001 per request.
- RPC providers listed in the docs: Alchemy, Blockdaemon, Chainstack, Conduit, dRPC, Dwellir,
  Luganodes, Quicknode, SenseiNode, Validation Cloud; Tenderly for debugging.
- **LIVE** mainnet header extra fields: `consensusContext {epoch, view, parentView, proposer}`,
  `mainBlockGeneralGasLimit`, `sharedGasLimit` (`0x0`), `timestampMillis`, `timestampMillisPart`;
  `baseFeePerGas` `0x23c34600` (600,000,000 = the floor).

### 8.5 Tempo-specific JSON-RPC

Custom modules: `consensus`, `operator`, `tempo`, `token`. Documented (`/docs/network/json-rpc`):
- `tempo_forkSchedule` → `{schedule:[{name, activationTime, active, forkId}], active}`.
- `tempo_fundAddress(address)` (faucet testnet only) → tx hashes.
- `consensus_getFinalization("latest" | {"height":N})` → `{epoch, view, digest, certificate, block}`;
  `consensus_getLatest`; `consensus_subscribe`/`consensus_unsubscribe` (WS, `finalized` events).
- `admin_validatorKey` (self-hosted).
- `eth_getBalance` returns the constant placeholder; `eth_estimateGas` estimates against the fee
  payer's fee-token balance; `eth_sendRawTransaction` accepts `0x76` and rejects reserved
  subblock nonce keys.

In source, not on the docs page: `tempo_simulateV1` (`eth_simulateV1` + `tokenMetadata`),
`eth_getTransactions` (paginated), `token_getRoleHistory`, `token_getTokens`,
`token_getTokensByAddress`, `operator_peers`, `eth_config`, **`eth_sendRawTransactionSync`**
(returns the full receipt; used by `tempo-alloy`), `eth_signRawTransaction` (fee-payer sign-only
method used by the sponsorship transport), `eth_fillTransaction`, `eth_getMultiProof`.

---

## Appendix A. Every precompile function (selector, activation)

Source: `/docs/protocol/precompiles` (generated from `crates/contracts/src/precompiles` `sol!`
blocks; "Active Since" from `#[schedule]` attributes). Format: `| function | inputs | selector | since | description |`.

### A. TIP-20 Token

Interface `ITIP20` at each TIP-20 token. Viem ABI: `Abis.tip20`. [TIP-20 Specification · TIP20](https://tempo.com/docs/protocol/tip20/spec.md#tip20)

| allowance | `address owner`, `address spender` | `0xdd62ed3e` | Genesis | Returns the remaining allowance for a spender |
| approve | `address spender`, `uint256 amount` | `0x095ea7b3` | Genesis | Approves a spender to spend tokens on behalf of caller |
| balanceOf | `address account` | `0x70a08231` | Genesis | Returns the token balance of an account |
| burn | `uint256 amount` | `0x42966c68` | Genesis | Burns tokens from caller's balance (requires ISSUER_ROLE) |
| BURN_AT_ROLE | None | `0xc6990381` | T12 | Returns the role identifier for burning from any unprotected account (T12+). |
| BURN_BLOCKED_ROLE | None | `0x32ad9be8` | Genesis | Returns the role identifier for burning tokens from blocked accounts |
| burnAt | `address from`, `uint256 amount` | `0x9803f216` | T12 | Burns from any unprotected account (requires BURN_AT_ROLE, T12+). |
| burnBlocked | `address from`, `uint256 amount` | `0xec0cf3dc` | Genesis | Burns tokens from a blocked address (requires BURN_BLOCKED_ROLE) |
| burnWithMemo | `uint256 amount`, `bytes32 memo` | `0x38f23b0b` | Genesis | Burns tokens from caller's balance with a memo (requires ISSUER_ROLE) |
| changeTransferPolicyId | `uint64 newPolicyId` | `0xfd5e9420` | Genesis | Changes the transfer policy ID (requires DEFAULT_ADMIN_ROLE) |
| claimRewards | None | `0x372500ab` | Genesis | Pays the caller's settled reward balance, capped at the token's own balance. Reverts while paused |
| completeQuoteTokenUpdate | None | `0x638bc4a3` | Genesis | Completes the quote token update process (requires DEFAULT_ADMIN_ROLE) |
| currency | None | `0xe5a6b10f` | Genesis | Returns the currency identifier for this token |
| decimals | None | `0x313ce567` | Genesis | Returns the number of decimals for the token |
| distributeReward | `uint256 amount` | `0x940a4e45` | Genesis | Deprecated. A successful no-op |
| DOMAIN_SEPARATOR | None | `0x3644e515` | T2 | Returns the EIP-712 domain separator for this token |
| getPendingRewards | `address account` | `0xf6ed2017` | Genesis | Returns the account's settled, unclaimed reward balance |
| globalRewardPerToken | None | `0x726ce324` | Genesis | |
| ISSUER_ROLE | None | `0x82aefa24` | Genesis | Returns the role identifier for issuing tokens |
| logoURI | None | `0x6bb38b28` | T5 | Returns the on-chain logo URI for this token (empty if unset) |
| mint | `address to`, `uint256 amount` | `0x40c10f19` | Genesis | Mints new tokens to an address (requires ISSUER_ROLE) |
| mintWithMemo | `address to`, `uint256 amount`, `bytes32 memo` | `0xe44f0b12` | Genesis | Mints new tokens to an address with a memo (requires ISSUER_ROLE) |
| name | None | `0x06fdde03` | Genesis | Returns the name of the token |
| nextQuoteToken | None | `0x7d0819b7` | Genesis | Returns the next quote token staged for update |
| nonces | `address owner` | `0x7ecebe00` | T2 | Returns the current nonce for an owner (incremented on each permit) |
| optedInSupply | None | `0x8ef39dce` | Genesis | |
| pause | None | `0x8456cb59` | Genesis | Pauses the contract, blocking transfers (requires PAUSE_ROLE) |
| PAUSE_ROLE | None | `0x389ed267` | Genesis | Returns the role identifier for pausing the contract |
| paused | None | `0x5c975abb` | Genesis | Returns whether the token is currently paused |
| permit | `address owner`, `address spender`, `uint256 value`, `uint256 deadline`, `uint8 v`, `bytes32 r`, `bytes32 s` | `0xd505accf` | T2 | Approves a spender via an off-chain signature (EIP-2612) |
| quoteToken | None | `0x217a4b70` | Genesis | Returns the quote token used for DEX pairing |
| setLogoURI | `string newLogoURI` | `0xc30ff6df` | T5 | Updates the logo URI (requires DEFAULT_ADMIN_ROLE) |
| setNextQuoteToken | `address newQuoteToken` | `0x4593223f` | Genesis | Stages a new quote token for update (requires DEFAULT_ADMIN_ROLE) |
| setRewardRecipient | `address recipient` | `0xe521136f` | Genesis | Deprecated. A successful no-op |
| setSupplyCap | `uint256 newSupplyCap` | `0xb6a3f59a` | Genesis | Sets the maximum supply cap (requires DEFAULT_ADMIN_ROLE) |
| supplyCap | None | `0x8f770ad0` | Genesis | Returns the maximum supply cap for the token |
| symbol | None | `0x95d89b41` | Genesis | Returns the symbol of the token |
| totalSupply | None | `0x18160ddd` | Genesis | Returns the total amount of tokens in circulation |
| transfer | `address to`, `uint256 amount` | `0xa9059cbb` | Genesis | Transfers tokens from caller to recipient |
| transferFrom | `address from`, `address to`, `uint256 amount` | `0x23b872dd` | Genesis | Transfers tokens from one address to another using allowance |
| transferFromWithMemo | `address from`, `address to`, `uint256 amount`, `bytes32 memo` | `0x929c2539` | Genesis | Transfers tokens from one address to another with a memo using allowance |
| transferPolicyId | None | `0x9c4bad29` | Genesis | Returns the current transfer policy ID from TIP-403 registry |
| transferWithMemo | `address to`, `uint256 amount`, `bytes32 memo` | `0x95777d59` | Genesis | Transfers tokens from caller to recipient with a memo |
| unpause | None | `0x3f4ba83a` | Genesis | Unpauses the contract, allowing transfers (requires UNPAUSE_ROLE) |
| UNPAUSE_ROLE | None | `0x309756fb` | Genesis | Returns the role identifier for unpausing the contract |
| userRewardInfo | `address account` | `0x360b8ed9` | Genesis | |

### A. TIP-20 Roles

Interface `IRolesAuth` at each TIP-20 token. Viem ABI: `Abis.tip20`.

| getRoleAdmin | `bytes32 role` | `0x248a9ca3` | Genesis | |
| grantRole | `bytes32 role`, `address account` | `0x2f2ff15d` | Genesis | |
| hasRole | `address account`, `bytes32 role` | `0xac4ab3fb` | Genesis | |
| renounceRole | `bytes32 role` | `0x8bb9c5bf` | Genesis | |
| revokeRole | `bytes32 role`, `address account` | `0xd547741f` | Genesis | |
| setRoleAdmin | `bytes32 role`, `bytes32 adminRole` | `0x1e4e0091` | Genesis | |

### A. TIP-20 Factory

Interface `ITIP20Factory` at `0x20fc000000000000000000000000000000000000`. Viem ABI: `Abis.tip20Factory`. [TIP-20 Specification · TIP20Factory](https://tempo.com/docs/protocol/tip20/spec.md#tip20factory)

| createToken | `string name`, `string symbol`, `string currency`, `address quoteToken`, `address admin`, `bytes32 salt` | `0x68130445` | Genesis | Creates and deploys a new TIP-20 token |
| createToken | `string name`, `string symbol`, `string currency`, `address quoteToken`, `address admin`, `bytes32 salt`, `string logoURI` | `0x5323d222` | T5 | Creates a token and sets its logoURI atomically (TIP-1026). |
| getTokenAddress | `address sender`, `bytes32 salt` | `0x9ed7cd64` | Genesis | Computes the deterministic TIP-20 address for a given sender and salt |
| isTIP20 | `address token` | `0x35ec42c9` | Genesis | Returns true if `token` is a valid TIP-20 address |

### A. Fee Manager

Interface `IFeeManager` at `0xfeec000000000000000000000000000000000000`. Viem ABI: `Abis.feeManager`. [Fee Specification · Setting Validator Preference](https://tempo.com/docs/protocol/fees/spec-fee.md#setting-validator-preference)

| collectedFees | `address validator`, `address token` | `0x4c97f766` | Genesis | |
| distributeFees | `address validator`, `address token` | `0xa6c07924` | Genesis | |
| setUserToken | `address token` | `0xe7897444` | Genesis | |
| setValidatorToken | `address token` | `0xb60d2ddb` | Genesis | |
| userTokens | `address user` | `0xed498fa8` | Genesis | |
| validatorTokens | `address validator` | `0x6dc54a7a` | Genesis | |

### A. Fee AMM

Interface `ITIPFeeAMM` at `0xfeec000000000000000000000000000000000000`. Viem ABI: `Abis.feeAmm`. [Fee AMM Specification · Pool Structure](https://tempo.com/docs/protocol/fees/spec-fee-amm.md#pool-structure)

| burn | `address userToken`, `address validatorToken`, `uint256 liquidity`, `address to` | `0xfa291e53` | Genesis | |
| getPool | `address userToken`, `address validatorToken` | `0x531aa03e` | Genesis | |
| getPoolId | `address userToken`, `address validatorToken` | `0x2ef61c21` | Genesis | |
| liquidityBalances | `bytes32 poolId`, `address user` | `0x4fb5bf7f` | Genesis | |
| M | None | `0x693f917e` | Genesis | |
| MIN_LIQUIDITY | None | `0x21b77d63` | Genesis | |
| mint | `address userToken`, `address validatorToken`, `uint256 amountValidatorToken`, `address to` | `0xf1aa8cb8` | Genesis | |
| N | None | `0xc9e525df` | Genesis | |
| pools | `bytes32 poolId` | `0xb5217bb4` | Genesis | |
| rebalanceSwap | `address userToken`, `address validatorToken`, `uint256 amountOut`, `address to` | `0x1bd94ac7` | Genesis | |
| SCALE | None | `0xeced5526` | Genesis | |
| totalSupply | `bytes32 poolId` | `0xb524abcf` | Genesis | |

### A. Stablecoin DEX

Interface `IStablecoinDEX` at `0xdec0000000000000000000000000000000000000`. Viem ABI: `Abis.stablecoinDex`. [DEX Specification · Constants and Pricing](https://tempo.com/docs/protocol/exchange/spec.md#constants-and-pricing)

| balanceOf | `address user`, `address token` | `0xf7888aec` | Genesis | |
| bookIndexForKey | `bytes32 bookKey` | `0x61285475` | T8 | |
| bookKeyForIndex | `uint32 index` | `0x3c047a7a` | T8 | |
| books | `bytes32 pairKey` | `0x0c0dee70` | Genesis | |
| cancel | `uint128 orderId` | `0x81649d06` | Genesis | |
| cancelStaleOrder | `uint128 orderId` | `0x928b0e7f` | Genesis | |
| createPair | `address base` | `0x9ccb0744` | Genesis | |
| getOrder | `uint128 orderId` | `0x117d4128` | Genesis | |
| getTickLevel | `address base`, `int16 tick`, `bool isBid` | `0x949bc662` | Genesis | |
| MAX_PRICE | None | `0x01c11d96` | Genesis | |
| MAX_TICK | None | `0x6882a888` | Genesis | |
| MIN_ORDER_AMOUNT | None | `0x40bf2aa4` | Genesis | |
| MIN_PRICE | None | `0xad9f20a6` | Genesis | |
| MIN_TICK | None | `0xa1634b14` | Genesis | |
| nextOrderId | None | `0x2a58b330` | Genesis | |
| pairKey | `address tokenA`, `address tokenB` | `0xcd27ca82` | Genesis | |
| place | `address token`, `uint128 amount`, `bool isBid`, `int16 tick` | `0x63813125` | Genesis | |
| placeFlip | `address token`, `uint128 amount`, `bool isBid`, `int16 tick`, `int16 flipTick` | `0x922828f1` | Genesis | |
| PRICE_SCALE | None | `0xc33f59d3` | Genesis | |
| priceToTick | `uint32 price` | `0x87b4e352` | Genesis | |
| quoteSwapExactAmountIn | `address tokenIn`, `address tokenOut`, `uint128 amountIn` | `0xe7c98f1a` | Genesis | |
| quoteSwapExactAmountOut | `address tokenIn`, `address tokenOut`, `uint128 amountOut` | `0x1576fa0e` | Genesis | |
| setBookIndex | `uint32 index` | `0xaecbd005` | T8 | |
| storageCredits | `address user` | `0x4d65338b` | T7 | |
| swapExactAmountIn | `address tokenIn`, `address tokenOut`, `uint128 amountIn`, `uint128 minAmountOut` | `0xf8856c0f` | Genesis | |
| swapExactAmountOut | `address tokenIn`, `address tokenOut`, `uint128 amountOut`, `uint128 maxAmountIn` | `0xf0122b75` | Genesis | |
| TICK_SPACING | None | `0x46ca626b` | Genesis | |
| tickToPrice | `int16 tick` | `0x269a311d` | Genesis | |
| withdraw | `address token`, `uint128 amount` | `0x08fab167` | Genesis | |

### A. TIP-403 Registry

Interface `ITIP403Registry` at `0x403c000000000000000000000000000000000000`. Viem ABI: `Abis.tip403Registry`. [TIP-403 Specification · Interface Definition](https://tempo.com/docs/protocol/tip403/spec.md#interface-definition)

| compoundPolicyData | `uint64 policyId` | `0xb6266019` | T2 | Returns the constituent policy IDs for a compound policy |
| createCompoundPolicy | `uint64 senderPolicyId`, `uint64 recipientPolicyId`, `uint64 mintRecipientPolicyId` | `0x5da414ee` | T2 | Creates a new compound policy (structurally immutable — references cannot be changed after creation) |
| createPolicy | `address admin`, `PolicyType policyType` | `0xca5d55f6` | Genesis | Creates a new policy with the specified admin and type |
| createPolicyWithAccounts | `address admin`, `PolicyType policyType`, `address[] accounts` | `0xa2d3044f` | Genesis | Creates a policy and immediately adds the provided accounts to the policy set |
| isAuthorized | `uint64 policyId`, `address user` | `0x55a1179e` | Genesis | Returns whether the provided user is allowed to transfer tokens under the provided policy ID |
| isAuthorizedMintRecipient | `uint64 policyId`, `address user` | `0xb389e305` | T2 | Checks if a user is authorized as a mint recipient under the given policy |
| isAuthorizedRecipient | `uint64 policyId`, `address user` | `0x6fbc13d6` | T2 | Checks if a user is authorized as a recipient under the given policy |
| isAuthorizedSender | `uint64 policyId`, `address user` | `0x14abd81d` | T2 | Checks if a user is authorized as a sender under the given policy |
| migrateTransferPolicyIds | `address[] tokens` | `0xa783dc99` | T9 | |
| modifyPolicyBlacklist | `uint64 policyId`, `address account`, `bool restricted` | `0xc62b27d4` | Genesis | Adds or removes addresses from a blacklist policy |
| modifyPolicyWhitelist | `uint64 policyId`, `address account`, `bool allowed` | `0x71ec67a3` | Genesis | Adds or removes addresses from a whitelist policy |
| policyData | `uint64 policyId` | `0x50214329` | Genesis | Returns the policy type and admin address of the policy associated with the provided policy ID |
| policyExists | `uint64 policyId` | `0x330f5637` | Genesis | Returns whether a policy exists |
| policyIdCounter | None | `0x3cc32f9c` | Genesis | Returns the next policy ID that will be assigned to a newly created policy |
| receivePolicy | `address account` | `0xe111e611` | T6 | |
| setPolicyAdmin | `uint64 policyId`, `address admin` | `0x25f7d376` | Genesis | Transfers admin rights to another address |
| setReceivePolicy | `uint64 senderPolicyId`, `uint64 tokenFilterId`, `address recoveryAuthority` | `0xdda03d86` | T6 | |
| tokenTransferPolicyId | `address token` | `0x23143aff` | T9 | |
| validateReceivePolicy | `address token`, `address sender`, `address receiver` | `0xb72b0c59` | T6 | |

### A. Account Keychain

Interface `IAccountKeychain` at `0xaaaaaaaa00000000000000000000000000000000`. Viem ABI: `Abis.accountKeychain`. [Keychain Specification · Interface](https://tempo.com/docs/protocol/transactions/AccountKeychain.md#interface)

| authorizeAdminKey | `address keyId`, `SignatureType signatureType`, `bytes32 witness` | `0x9a424307` | T6, removed in T14 | Authorize a new admin key for the caller's account. |
| authorizeKey | `address keyId`, `SignatureType signatureType`, `KeyRestrictions config` | `0x980a6025` | T3 | Authorize a new key for the caller's account with T3 extensions. |
| authorizeKey | `address keyId`, `SignatureType signatureType`, `KeyRestrictions config`, `bytes32 witness` | `0xe3c154d2` | T5 | Authorize a new key with a TIP-1053 witness. |
| authorizeKey | `address keyId`, `SignatureType signatureType`, `uint64 expiry`, `bool enforceLimits`, `LegacyTokenLimit[] limits` | `0x54063a55` | Genesis, removed in T3 | Legacy authorize-key entrypoint used before T3. |
| burnKeyAuthorizationWitness | `bytes32 witness` | `0xcff31c46` | T5 | Burn a TIP-1053 key-authorization witness without authorizing a key. |
| getAllowedCalls | `address account`, `address keyId` | `0x0163e7ec` | T3 | Returns whether an account key is call-scoped and, if so, the configured call scopes. |
| getKey | `address account`, `address keyId` | `0xbc298553` | Genesis | Get key information |
| getRemainingLimit | `address account`, `address keyId`, `address token` | `0x63b4290d` | Genesis, removed in T3 | Get remaining spending limit using the legacy pre-T3 return shape. |
| getRemainingLimitWithPeriod | `address account`, `address keyId`, `address token` | `0xa7f72cab` | T3 | Get remaining spending limit together with the active period end. |
| getTransactionKey | None | `0xb07fbc1a` | Genesis | Get the key used in the current transaction |
| isAdminKey | `address account`, `address keyId` | `0x9009a18d` | T6 | Returns true if `keyId` is the root key or an active admin key for `account`. |
| isKeyAuthorizationWitnessBurned | `address account`, `bytes32 witness` | `0x8e6c7e11` | T5 | Returns whether a TIP-1053 key-authorization witness has been manually burned. |
| removeAllowedCalls | `address keyId`, `address target` | `0xf3941811` | T3 | Remove any configured call scope for a key+target pair. |
| revokeKey | `address keyId` | `0x5ae7ab32` | Genesis | Revoke an authorized key |
| setAllowedCalls | `address keyId`, `CallScope[] scopes` | `0xf5456703` | T3 | Set or replace allowed calls for one or more key+target pairs. |
| updateSpendingLimit | `address keyId`, `address token`, `uint256 newLimit` | `0xcbbb4480` | Genesis | Update spending limit for a key-token pair |

### A. Nonce

Interface `INonce` at `0x4e4f4e4345000000000000000000000000000000`. Viem ABI: `Abis.nonce`. [Transaction Specification · Nonce Precompile](https://tempo.com/docs/protocol/transactions/spec-tempo-transaction.md#nonce-precompile)

| getNonce | `address account`, `uint256 nonceKey` | `0x89535803` | Genesis | Get the current nonce for a specific account and nonce key |

### A. Validator Config

Interface `IValidatorConfig` at `0xcccccccc00000000000000000000000000000000`. Viem ABI: `Abis.validatorConfig`.

| addValidator | `address newValidatorAddress`, `bytes32 publicKey`, `bool active`, `string inboundAddress`, `string outboundAddress` | `0xffb4822e` | Genesis, removed in T15 (planned) | Add a new validator (owner only) |
| changeOwner | `address newOwner` | `0xa6f9dae1` | Genesis, removed in T15 (planned) | Change owner |
| changeValidatorStatus | `address validator`, `bool active` | `0xa1b3f4a9` | Genesis, removed in T15 (planned) | Change validator active status (owner only) |
| changeValidatorStatusByIndex | `uint64 index`, `bool active` | `0x5aa3d0e1` | T1, removed in T15 (planned) | Change validator active status by index (owner only) - T1+ |
| getNextFullDkgCeremony | None | `0x281a69ec` | Genesis, removed in T15 (planned) | Get the epoch at which a fresh DKG ceremony will be triggered |
| getValidators | None | `0xb7ab4db5` | Genesis, removed in T15 (planned) | Get the complete set of validators |
| owner | None | `0x8da5cb5b` | Genesis, removed in T15 (planned) | Get the owner of the precompile |
| setNextFullDkgCeremony | `uint64 epoch` | `0xc3576d46` | Genesis, removed in T15 (planned) | Set the epoch at which a fresh DKG ceremony will be triggered (owner only) |
| updateValidator | `address newValidatorAddress`, `bytes32 publicKey`, `string inboundAddress`, `string outboundAddress` | `0x09970c76` | Genesis, removed in T15 (planned) | Update validator information (only validator) |
| validatorCount | None | `0x0f43a677` | Genesis, removed in T15 (planned) | Get the total number of validators |
| validators | `address validator` | `0xfa52c7d8` | Genesis, removed in T15 (planned) | Get validator information by address |
| validatorsArray | `uint256 index` | `0x031fadbd` | Genesis, removed in T15 (planned) | Get validator address at a specific index in the validators array |

### A. Validator Config V2

Interface `IValidatorConfigV2` at `0xcccccccc00000000000000000000000000000001`. Viem ABI: `Abis.validatorConfigV2`. [TIP-1017 · Interface](https://github.com/tempoxyz/tempo/blob/6a2118ba423940bba76e9e91e9580cb86e9f71c7/tips/tip-1017.md?plain=1#L79)

| addValidator | `address validatorAddress`, `bytes32 publicKey`, `string ingress`, `string egress`, `address feeRecipient`, `bytes signature` | `0x6dcf616a` | T2 | Add a new validator (owner only) |
| deactivateValidator | `uint64 idx` | `0x8f289544` | T2 | Deactivate a validator (owner or validator) |
| getActiveValidators | None | `0x9de70258` | T2 | Get only active validators (deactivatedAtHeight == 0) |
| getInitializedAtHeight | None | `0xf926b083` | T2 | Get the block height at which the contract was initialized |
| getNextNetworkIdentityRotationEpoch | None | `0x42739f79` | T2 | Get the epoch for next network identity rotation (full DKG ceremony) |
| initializeIfMigrated | None | `0x2f88bb4f` | T2, removed in T15 (planned) | Initialize V2 after migration (owner only) |
| isInitialized | None | `0x392e53cd` | T2 | Check if V2 has been initialized |
| migrateValidator | `uint64 idx` | `0xc8e73200` | T2, removed in T15 (planned) | Migrate a single validator from V1 (owner only) |
| owner | None | `0x8da5cb5b` | T2 | Get the contract owner |
| rotateValidator | `uint64 idx`, `bytes32 publicKey`, `string ingress`, `string egress`, `bytes signature` | `0x82f20dbe` | T2 | Rotate a validator to new identity (owner or validator) |
| setFeeRecipient | `uint64 idx`, `address feeRecipient` | `0x572e4068` | T2 | Update fee recipient. |
| setIpAddresses | `uint64 idx`, `string ingress`, `string egress` | `0x55f25dc6` | T2 | Update IP addresses (owner or validator) |
| setNetworkIdentityRotationEpoch | `uint64 epoch` | `0xcb8425d2` | T2 | Set the epoch for next network identity rotation via full DKG ceremony (owner only) |
| transferOwnership | `address newOwner` | `0xf2fde38b` | T2 | Transfer contract ownership (owner only) |
| transferValidatorOwnership | `uint64 idx`, `address newAddress` | `0x9e38a5f1` | T2 | Transfer validator ownership to new address (owner or validator) |
| validatorByAddress | `address validatorAddress` | `0x1a6dda94` | T2 | Get validator by address |
| validatorByIndex | `uint64 index` | `0xecb14a34` | T2 | Get validator by index |
| validatorByPublicKey | `bytes32 publicKey` | `0x1b425d5e` | T2 | Get validator by public key |
| validatorCount | None | `0x0f43a677` | T2 | Get total count of validators ever added (including deactivated) |

### A. Address Registry

Interface `IAddressRegistry` at `0xfdc0000000000000000000000000000000000000`. Viem ABI: `Abis.addressRegistry`. [TIP-1022 · Interface](https://github.com/tempoxyz/tempo/blob/6a2118ba423940bba76e9e91e9580cb86e9f71c7/tips/tip-1022.md?plain=1#L180)

| decodeVirtualAddress | `address addr` | `0xb35d6fb9` | T3 | Decodes a virtual address into its components. |
| getMaster | `bytes4 masterId` | `0xd84ab166` | T3 | Returns the registered master address for a given masterId, or address(0) if unregistered. |
| isImplicitlyApproved | `address addr` | `0xa8da6aa7` | T5 | |
| isVirtualAddress | `address addr` | `0xd501235a` | T3 | Returns true if the address matches the virtual-address format. |
| registerVirtualMaster | `bytes32 salt` | `0x5c559d20` | T3 | Registers msg.sender as a virtual address master. |
| resolveRecipient | `address to` | `0xfbea9d67` | T3 | Resolves a transfer recipient using TIP-1022 execution semantics. For non-virtual addresses, returns `to` unchanged. For virtual addresses, returns the registered master or reverts with VirtualAddressUnregistered. |
| resolveVirtualAddress | `address virtualAddr` | `0xe2fc56ef` | T3 | Resolves a virtual address to its registered master. Returns address(0) if the address does not match the virtual-address format. Returns address(0) if the masterId is not registered. |

### A. Signature Verifier

Interface `ISignatureVerifier` at `0x5165300000000000000000000000000000000000`. Viem ABI: `Abis.signatureVerifier`. [TIP-1020 · Interface](https://github.com/tempoxyz/tempo/blob/6a2118ba423940bba76e9e91e9580cb86e9f71c7/tips/tip-1020.md?plain=1#L36)

| recover | `bytes32 hash`, `bytes signature` | `0x19045a25` | T3 | Recovers the signer of a Tempo signature (secp256k1, P256, WebAuthn). |
| verify | `address signer`, `bytes32 hash`, `bytes signature` | `0x1a86b550` | T3 | Verifies a signer against a Tempo signature (secp256k1, P256, WebAuthn). |
| verifyConfigurableAccount | `address account`, `bytes32 hash`, `bytes signature` | `0x8a4c1645` | T14 | Verifies a configurable account signature against current account state. |
| verifyKeychain | `address account`, `bytes32 hash`, `bytes signature` | `0x6c0c731e` | T6 | Verifies whether a keychain signature was produced by an active key. |
| verifyKeychainAdmin | `address account`, `bytes32 hash`, `bytes signature` | `0x5f6fc5b7` | T6 | Verifies whether a keychain signature was produced by a root or active admin key. |

### A. TIP-20 Channel Reserve

Interface `ITIP20ChannelReserve` at `0x4d50500000000000000000000000000000000000`. Viem ABI: `Abis.tip20ChannelReserve`.

| close | `ChannelDescriptor descriptor`, `uint96 cumulativeAmount`, `uint96 captureAmount`, `bytes signature` | `0x73b57f74` | T5 | Closes the channel from the payee/operator side and refunds uncaptured deposit. |
| CLOSE_GRACE_PERIOD | None | `0x956c8327` | T5 | Delay between payer `requestClose` and `withdraw`. |
| computeChannelId | `address payer`, `address payee`, `address operator`, `address token`, `bytes32 salt`, `address authorizedSigner`, `bytes32 expiringNonceHash` | `0x185eeeac` | T5 | Computes the canonical channel id for a descriptor. |
| domainSeparator | None | `0xf698da25` | T5 | Returns the EIP-712 domain separator for the current chain. |
| getChannel | `ChannelDescriptor descriptor` | `0xeef95313` | T5 | Returns the descriptor and state for a channel. |
| getChannelState | `bytes32 channelId` | `0xd18da8b1` | T5 | Returns the state for `channelId`, or the zero state when absent. |
| getChannelStatesBatch | `bytes32[] channelIds` | `0xd1f4cda2` | T5 | Returns states for `channelIds` in order. |
| getVoucherDigest | `bytes32 channelId`, `uint96 cumulativeAmount` | `0xf3b349e8` | T5 | Computes the EIP-712 digest signed by the payer or authorized signer. |
| open | `address payee`, `address operator`, `address token`, `uint96 deposit`, `bytes32 salt`, `address authorizedSigner` | `0xedc53b00` | T5 | Opens a channel and pulls `deposit` TIP-20 units from `msg.sender`. |
| requestClose | `ChannelDescriptor descriptor` | `0x675402e5` | T5 | Starts the payer withdrawal timer. |
| settle | `ChannelDescriptor descriptor`, `uint96 cumulativeAmount`, `bytes signature` | `0x97fb5104` | T5 | Pays the unsettled delta up to `cumulativeAmount` using a valid voucher. |
| storageCredits | `address payer` | `0x4d65338b` | T7 | Returns the number of reusable channel storage credits owned by `payer`. |
| topUp | `ChannelDescriptor descriptor`, `uint96 additionalDeposit` | `0xdc48471e` | T5 | Adds deposit to a channel and cancels any pending close request. |
| verifyVoucher | `ChannelDescriptor descriptor`, `uint96 cumulativeAmount`, `bytes signature` | `0xcabd6d5a` | T15 (planned) | Returns whether `settle` and `close` would accept `signature` for the channel at `cumulativeAmount` (TIP-1166). Reverts with `ChannelNotFound` if the channel doesn't exist; doesn't check `cumulativeAmount` against the deposit or settled amount. |
| VOUCHER_TYPEHASH | None | `0x94739e87` | T5 | EIP-712 type hash for `Voucher(bytes32 channelId,uint96 cumulativeAmount)`. |
| withdraw | `ChannelDescriptor descriptor` | `0x41e2c664` | T5 | Withdraws the payer refund after the close grace period has elapsed. |

### A. Receive Policy Guard

Interface `IReceivePolicyGuard` at `0xb10c000000000000000000000000000000000000`. Viem ABI: `Abis.receivePolicyGuard`. [TIP-1028 · ReceivePolicyGuard Interface](https://github.com/tempoxyz/tempo/blob/6a2118ba423940bba76e9e91e9580cb86e9f71c7/tips/tip-1028.md?plain=1#L486)

| balanceOf | `bytes receipt` | `0x78415365` | T6 | |
| burnBlockedReceipt | `bytes receipt` | `0x96c1264c` | T6 | |
| claim | `address to`, `bytes receipt` | `0xbb1757cf` | T6 | |

### A. Storage Credits

Interface `IStorageCredits` at `0x1060000000000000000000000000000000000000`. Viem ABI: `Abis.storageCredits`. [TIP-1060 · Interface](https://github.com/tempoxyz/tempo/blob/6a2118ba423940bba76e9e91e9580cb86e9f71c7/tips/tip-1060.md?plain=1#L247)

| balanceOf | `address account` | `0x70a08231` | T7 | Read the storage credit balance for `account`. |
| budgetOf | `address account` | `0x7865e71f` | T7 | Read the remaining transaction-local Direct budget for `account`. |
| modeOf | `address account` | `0x13668995` | T7 | Read the storage creation mode for `account`. |
| setBudget | `uint64 credits` | `0xffe295c3` | T7 | Set the calling account's transaction-local Direct-spend budget. |
| setMode | `Mode newMode` | `0x21175b4a` | T7 | Set the storage creation mode for the calling account. |

### A. Current Committee

Interface `ICurrentCommittee` at `0xc077e00000000000000000000000000000000000`. Viem ABI: `Abis.currentCommittee`.

| getCommitteeMembers | None | `0xb2a275f9` | T8 | |
| setCommitteeMembers | `uint64 epoch`, `bytes32[] publicKeys` | `0x229bdd9c` | T8 | |

### A. Zone Factory

Interface `IZoneFactory` at `0x5af2000000000000000000000000000000000000`. Viem ABI: `Abis.zoneFactory`.

| createZone | `CreateZoneParams params` | `0x89677d9e` | T10 | |
| isZonePortal | `address portal` | `0x01b290d3` | T10 | |
| nextZoneId | None | `0x266db436` | T10 | |
| owner | None | `0x8da5cb5b` | T10 | |
| transferOwnership | `address newOwner` | `0xf2fde38b` | T10 | |
| zones | `uint32 id` | `0x90b7f6fd` | T10 | |

### A. Configurable Account

Interface `IConfigurableAccount` at `0xaacc000000000000000000000000000000000000`. Viem ABI: `Abis.configurableAccount`. [TIP-1107 · Interfaces](https://github.com/tempoxyz/tempo/blob/6a2118ba423940bba76e9e91e9580cb86e9f71c7/tips/tip-1107.md?plain=1#L363)

| deriveAccount | `bytes32 salt`, `uint8 threshold`, `ConfigurableAccountOwner[] owners` | `0xce8e071c` | T14 | Computes a new account's address from its version-0 configuration. |
| getConfigCommitment | `address account` | `0x5bd93359` | T14 | Returns an account's commitment. |
| updateConfig | `ConfigurableAccountConfig current`, `uint8 threshold`, `ConfigurableAccountOwner[] owners` | `0x64203645` | T14 | Replaces msg.sender's owners and threshold. |
| upgradeAccount | `uint8 threshold`, `ConfigurableAccountOwner[] owners` | `0x5f5fdc31` | T14 | Migrates `msg.sender` using `threshold` and sorted `owners`, returning the stored hash. Only a top-level call in a direct primitive-root transaction may invoke it. |

### A. Configurable Account Code

Interface `IConfigurableAccountShim` at each configurable account. Viem ABI: `Abis.configurableAccountShim`. [TIP-1107 · Interfaces](https://github.com/tempoxyz/tempo/blob/6a2118ba423940bba76e9e91e9580cb86e9f71c7/tips/tip-1107.md?plain=1#L434)

| isValidSignature | `bytes32 hash`, `bytes signature` | `0x1626ba7e` | T14 | Returns the ERC-1271 magic value for a valid current-owner witness. |
| onERC721Received | `address operator`, `address from`, `uint256 tokenId`, `bytes data` | `0x150b7a02` | T14 | Accepts ERC-721 safe transfers and safe mints. |

### A. Related

- [Tempo System Contracts](https://tempo.com/docs/concepts/smart-contracts/system-contracts.md): The address of each precompile and predeployed contract, and how precompile calls and gas differ.
- [Keychain Specification](https://tempo.com/docs/protocol/transactions/AccountKeychain.md): Access keys, their spending limits, call scopes, and expiry.

---

