import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

/**
 * Money is stored in TIP-20 base units (6 decimals) as bigint. Postgres bigint tops out at
 * ~9.2e18, i.e. ~9.2 trillion dollars, so it cannot overflow in practice. Never use floats.
 */
const amount = (name: string) => bigint(name, { mode: 'bigint' })
const address = (name: string) => text(name)
const id = () => uuid('id').primaryKey()
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' })

export const network = pgEnum('network', ['mainnet', 'testnet'])
/** Tempo's dollars (OUSD, USDC, pathUSD, USDT0) and, on Monad, AUSD beside Circle's USDC. */
export const currency = pgEnum('currency', ['USDC', 'pathUSD', 'USDT0', 'AUSD', 'OUSD'])

// --- Accounts -------------------------------------------------------------

export const users = pgTable(
  'users',
  {
    id: id(),
    /** Tempo account address, derived from the user's passkey public key. */
    tempoAddress: address('tempo_address').notNull(),
    network: network('network').notNull(),
    passkeyCredentialId: text('passkey_credential_id'),
    passkeyPublicKey: text('passkey_public_key'),
    displayName: text('display_name'),
    phone: text('phone'),
    status: text('status').notNull().default('active'), // active | blocked
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('users_address_network_idx').on(t.tempoAddress, t.network)],
)

export const merchants = pgTable(
  'merchants',
  {
    id: id(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    /** Where payments settle. Kova never custodies: funds land here directly. */
    settlementAddress: address('settlement_address').notNull(),
    network: network('network').notNull(),
    /** Registered virtual-address master id, when the merchant supports per-intent addresses. */
    virtualMasterId: integer('virtual_master_id'),
    ownerUserId: uuid('owner_user_id').references(() => users.id),
    /**
     * The wallet the shop's owner signs in with (lowercase), proven by a signature when the shop
     * was opened. It may differ from where money lands: that can change, and whoever receives the
     * money doesn't get to run the shop because of it.
     */
    ownerAddress: address('owner_address'),
    country: text('country').notNull().default('NG'),
    category: text('category'),
    status: text('status').notNull().default('active'), // active | suspended
    /** Marks demo/test merchants so public metrics can separate real activity. */
    isTest: boolean('is_test').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('merchants_slug_idx').on(t.slug),
    index('merchants_owner_idx').on(t.ownerAddress),
  ],
)

export const terminals = pgTable(
  'terminals',
  {
    id: id(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id),
    name: text('name').notNull(),
    /** Free-form device identity (model, serial) for support and fraud review. */
    device: jsonb('device').$type<Record<string, unknown>>(),
    status: text('status').notNull().default('active'), // active | disabled
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('terminals_merchant_idx').on(t.merchantId)],
)

/**
 * A short-lived code that pairs a phone as a merchant's terminal. The merchant creates it in
 * the dashboard; the phone redeems it once for its own device key. Only the code's hash is
 * stored.
 */
export const terminalPairings = pgTable(
  'terminal_pairings',
  {
    id: id(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id),
    codeHash: text('code_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    terminalId: uuid('terminal_id').references(() => terminals.id),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('terminal_pairings_code_idx').on(t.codeHash)],
)

// --- Payment credentials --------------------------------------------------

export const credentialType = pgEnum('credential_type', ['card', 'phone', 'agent'])

/**
 * A payment credential: a physical card, a phone's secure-element key, or an agent key.
 * All three are the same thing on Tempo — a P-256 access key on the user's account.
 */
export const credentials = pgTable(
  'credentials',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    type: credentialType('type').notNull(),
    label: text('label'),
    /** Tempo access key id: last20(keccak256(X || Y)). */
    keyId: address('key_id').notNull(),
    /** Uncompressed P-256 public key (0x04 || X || Y). The private key never leaves the chip. */
    publicKey: text('public_key').notNull(),
    network: network('network').notNull(),
    /** On-chain expiry of the access key. */
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    /** active | frozen (limit set to 0) | revoked (permanent; key id can never be reused) */
    status: text('status').notNull().default('active'),
    /** Transaction that authorized the key on-chain. */
    authorizedTxHash: text('authorized_tx_hash'),
    /** Last four of the printed card number, for support. Never a key. */
    lastFour: text('last_four'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('credentials_key_network_idx').on(t.keyId, t.network),
    index('credentials_user_idx').on(t.userId),
  ],
)

/** Spending rules Kova enforces off-chain, on top of the access key's on-chain limits. */
export const policies = pgTable(
  'policies',
  {
    id: id(),
    credentialId: uuid('credential_id').references(() => credentials.id),
    userId: uuid('user_id').references(() => users.id),
    /** { perTransaction, perDay, perMonth, approvalThreshold, merchants, categories, hours } */
    rules: jsonb('rules').$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('policies_credential_idx').on(t.credentialId)],
)

// --- Keys -----------------------------------------------------------------

export const keyKind = pgEnum('key_kind', ['agent', 'allowance', 'card', 'card_funding'])

/** What Ren checks before an agent key signs: what the chain can't express. Amounts are base units. */
export interface KeyRules {
  /** The most one payment may be. */
  perPayment: string
  /** Payments above this wait for the owner to approve them. */
  approveAbove: string
  /** Where the agent may pay: anyone, or only these wallets. */
  payees: 'anyone' | string[]
}

/**
 * A key that can spend a wallet's dollars, short of the wallet itself: an AI agent's key Ren holds,
 * a person's allowance on their own phone, or a Ren Card. Each is a Tempo access key on the owner's
 * account, so the chain itself caps what it can spend, renews that cap each period, ends it at its
 * expiry and stops it when frozen. Ren keeps the label, who holds it, and for an agent the key
 * itself (sealed) and the rules it checks before signing.
 */
export const walletKeys = pgTable(
  'wallet_keys',
  {
    id: id(),
    network: network('network').notNull(),
    /** The wallet whose dollars the key spends: the Tempo account it is authorized on. */
    ownerAddress: address('owner_address').notNull(),
    kind: keyKind('kind').notNull(),
    label: text('label').notNull(),
    /** The access key's id on Tempo (its address). Null for an allowance nobody has accepted yet. */
    keyId: address('key_id'),
    /** secp256k1 or p256. */
    keyType: text('key_type').notNull(),
    /** A P-256 key's uncompressed public key. */
    publicKey: text('public_key'),
    /** An allowance's holder: the Ren wallet that sees and spends it. */
    holderAddress: address('holder_address'),
    holderName: text('holder_name'),
    token: address('token').notNull(),
    /** What it may spend each period, in base units. */
    spendLimit: amount('spend_limit').notNull(),
    /** Seconds the limit renews over (86,400 a day, 604,800 a week). */
    period: integer('period').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    rules: jsonb('rules').$type<KeyRules>(),
    /** An agent's private key, sealed under Ren's master key. Ren signs with it once its rules pass. */
    sealedKey: text('sealed_key'),
    /** The start of an agent's token, to find it by; the whole token is only ever stored hashed. */
    tokenPrefix: text('token_prefix'),
    tokenHash: text('token_hash'),
    /** An allowance invite's code, hashed: whoever opens the link first claims it. */
    inviteHash: text('invite_hash'),
    /** pending (not on-chain yet) | active | frozen (limit 0 on-chain) | revoked (for good) */
    status: text('status').notNull().default('pending'),
    authorizedTxHash: text('authorized_tx_hash'),
    revokedTxHash: text('revoked_tx_hash'),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('wallet_keys_owner_idx').on(t.ownerAddress, t.network),
    index('wallet_keys_holder_idx').on(t.holderAddress, t.network),
    uniqueIndex('wallet_keys_key_idx').on(t.keyId, t.network),
    uniqueIndex('wallet_keys_token_idx').on(t.tokenPrefix),
    uniqueIndex('wallet_keys_invite_idx').on(t.inviteHash),
  ],
)

/**
 * A wallet controlled by more than one key (Tempo T14 configurable accounts): a person's wallet
 * with a backup, upgraded in place at the same address, or a shared wallet several people approve.
 * Tempo stores only a hash of the configuration, so Ren keeps the configuration itself (salt,
 * version, threshold, signers), always read from the chain's own event and checked against that
 * hash before it is saved. A wallet with no row here is a single-key wallet.
 */
export const walletAccounts = pgTable(
  'wallet_accounts',
  {
    id: id(),
    network: network('network').notNull(),
    /** Lowercase. The wallet's address, which never changes. */
    address: address('address').notNull(),
    /** personal: one person's wallet with a backup. shared: several people, a threshold. */
    kind: text('kind').notNull().default('personal'),
    /** A shared wallet's name, as its members see it. */
    name: text('name'),
    salt: text('salt').notNull(),
    /** Bumps by one with every change to the signers; 1 right after an in-place upgrade. */
    version: bigint('version', { mode: 'bigint' }).notNull(),
    threshold: integer('threshold').notNull(),
    /** The transaction that set this configuration. */
    txHash: text('tx_hash'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('wallet_accounts_address_idx').on(t.address, t.network)],
)

/**
 * One signer of a configurable wallet: a key that approves for it, with its weight. A passkey keeps
 * its credential id and public key, since WebAuthn gives the public key only once, at creation, and
 * it's needed to sign with the passkey again (and to find the wallet when recovering with it).
 */
export const walletSigners = pgTable(
  'wallet_signers',
  {
    id: id(),
    network: network('network').notNull(),
    /** Lowercase. The wallet this key signs for. */
    account: address('account').notNull(),
    /** Lowercase. The signer's address on Tempo. */
    signer: address('signer').notNull(),
    weight: integer('weight').notNull().default(1),
    /** key: a Ren wallet key (secp256k1, from a passkey). passkey: a WebAuthn passkey itself. */
    kind: text('kind').notNull(),
    label: text('label').notNull(),
    /** A shared wallet's member: the Ren wallet of the person this key belongs to. Lowercase. */
    member: address('member'),
    credentialId: text('credential_id'),
    publicKey: text('public_key'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('wallet_signers_account_signer_idx').on(t.account, t.signer, t.network),
    index('wallet_signers_signer_idx').on(t.signer, t.network),
    index('wallet_signers_credential_idx').on(t.credentialId),
  ],
)

/**
 * A passkey made as a backup, before its wallet's upgrade lands: Ren keeps its public key from the
 * moment WebAuthn hands it over, so a slow or failed upgrade never loses the only copy.
 */
export const pendingPasskeys = pgTable(
  'pending_passkeys',
  {
    id: id(),
    network: network('network').notNull(),
    account: address('account').notNull(),
    signer: address('signer').notNull(),
    credentialId: text('credential_id').notNull(),
    publicKey: text('public_key').notNull(),
    label: text('label').notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('pending_passkeys_credential_idx').on(t.credentialId)],
)

/**
 * A shared wallet in the making (Tempo T14): a name, a threshold (any two of three) and the people
 * in it. Each person joins with their own Ren key; once everyone has, its address is known (Tempo
 * derives it from the signers, threshold and salt) and it becomes a wallet in walletAccounts.
 */
export const sharedWallets = pgTable(
  'shared_wallets',
  {
    id: id(),
    network: network('network').notNull(),
    name: text('name').notNull(),
    threshold: integer('threshold').notNull(),
    salt: text('salt').notNull(),
    /** Lowercase. Who made it. */
    createdBy: address('created_by').notNull(),
    /** Lowercase. Known once everyone has joined. */
    address: address('address'),
    /** inviting, until everyone has joined; then ready. */
    status: text('status').notNull().default('inviting'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('shared_wallets_address_idx').on(t.address, t.network)],
)

/** One person in a shared wallet: invited, then joined with their own Ren key (or declined). */
export const sharedMembers = pgTable(
  'shared_members',
  {
    id: id(),
    sharedId: uuid('shared_id').notNull(),
    network: network('network').notNull(),
    /** Lowercase. Their Ren wallet. */
    member: address('member').notNull(),
    /** Their name, as the person who invited them wrote it. */
    name: text('name').notNull(),
    /** Lowercase. The key they approve with, once they join. */
    signer: address('signer'),
    /** invited, joined or declined. */
    status: text('status').notNull().default('invited'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('shared_members_member_idx').on(t.sharedId, t.member),
    index('shared_members_wallet_idx').on(t.member, t.network),
  ],
)

/**
 * A seat in a shared wallet offered by link, for someone whose Ren address the maker doesn't have.
 * Whoever opens the link in their Ren wallet takes the seat once, joining with their own key; the
 * maker then checks who joined before the wallet is made.
 */
export const sharedInvites = pgTable(
  'shared_invites',
  {
    id: id(),
    sharedId: uuid('shared_id').notNull(),
    network: network('network').notNull(),
    /** Who the maker meant it for, as they wrote it. */
    name: text('name').notNull(),
    /** The link's secret part. */
    code: text('code').notNull(),
    /** Lowercase. The wallet that took the seat. */
    claimedBy: address('claimed_by'),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('shared_invites_code_idx').on(t.code),
    index('shared_invites_shared_idx').on(t.sharedId),
  ],
)

/**
 * A payment someone proposed from a shared wallet: the exact Tempo transaction, prepared once, that
 * each approver signs on their own device. It goes once enough of them have.
 */
export const sharedProposals = pgTable(
  'shared_proposals',
  {
    id: id(),
    network: network('network').notNull(),
    /** Lowercase. The shared wallet. */
    account: address('account').notNull(),
    /** Lowercase. Who proposed it. */
    createdBy: address('created_by').notNull(),
    /** Lowercase. Who it pays. */
    recipient: address('recipient').notNull(),
    amount: amount('amount').notNull(),
    note: text('note'),
    /** The prepared transaction request, with bigints as { $n: "…" }. */
    request: jsonb('request').$type<Record<string, unknown>>().notNull(),
    /** open, sent, declined, expired or failed. */
    status: text('status').notNull().default('open'),
    txHash: text('tx_hash'),
    problem: text('problem'),
    /** The relay's fee signature runs out an hour after it's prepared; approvals have until then. */
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('shared_proposals_account_idx').on(t.account, t.network, t.createdAt)],
)

/** One person's answer to a proposed payment: their approval of the exact transaction, or no. */
export const sharedApprovals = pgTable(
  'shared_approvals',
  {
    id: id(),
    proposalId: uuid('proposal_id').notNull(),
    /** Lowercase. */
    member: address('member').notNull(),
    signer: address('signer').notNull(),
    /** approve or decline. */
    decision: text('decision').notNull(),
    /** The owner approval Tempo checks, for an approve. */
    signature: text('signature'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('shared_approvals_member_idx').on(t.proposalId, t.member)],
)

/**
 * Every payment a key asked Ren to make, paid or not: an agent's audit log. A payment over the
 * key's approval line waits here for its owner, and is paid only once they say yes.
 */
export const keyPayments = pgTable(
  'key_payments',
  {
    id: id(),
    walletKeyId: uuid('wallet_key_id')
      .notNull()
      .references(() => walletKeys.id),
    /** pay (to a wallet) or mpp (a paid request to a URL) */
    kind: text('kind').notNull(),
    /** For a paid request: the site's origin and the URL. */
    origin: text('origin'),
    url: text('url'),
    recipient: address('recipient').notNull(),
    amount: amount('amount').notNull(),
    /** What the agent said it's for, or the site's own description. Shown, never trusted. */
    description: text('description'),
    /** paid | denied | pending_approval | approved | declined | failed | expired */
    status: text('status').notNull(),
    reason: text('reason'),
    txHash: text('tx_hash'),
    /** What to send once approved: the request the agent made. */
    request: jsonb('request').$type<Record<string, unknown>>(),
    /** For a paid request: what came back, so the agent can collect it after an approval. */
    response: jsonb('response').$type<Record<string, unknown>>(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('key_payments_key_idx').on(t.walletKeyId, t.createdAt),
    index('key_payments_status_idx').on(t.status),
  ],
)

// --- Naira ----------------------------------------------------------------

/**
 * Dollars out to a Nigerian bank account, in naira (services/naira.ts). The wallet sends the
 * dollars to Ren's treasury with this cash-out's memo; once Ren sees them on-chain, Paystack pays
 * the naira to the account. The quote holds for fifteen minutes.
 */
export const cashOuts = pgTable(
  'cash_outs',
  {
    id: id(),
    network: network('network').notNull(),
    walletAddress: address('wallet_address').notNull(),
    /** Dollars, base units. */
    amount: amount('amount').notNull(),
    /** Naira the account gets, in kobo, after the bank fee. */
    naira: bigint('naira', { mode: 'bigint' }).notNull(),
    /** Naira per dollar, as quoted. */
    rate: text('rate').notNull(),
    /** The bank transfer's fee, in kobo, taken from the naira. */
    fee: bigint('fee', { mode: 'bigint' }).notNull(),
    bankCode: text('bank_code').notNull(),
    bankName: text('bank_name').notNull(),
    accountNumber: text('account_number').notNull(),
    accountName: text('account_name').notNull(),
    /** Paystack's transfer recipient for the account, made when the naira is sent. */
    recipientCode: text('recipient_code'),
    /** quoted | received | paying | paid | failed | expired */
    status: text('status').notNull().default('quoted'),
    /** The wallet's transfer of the dollars to Ren's treasury. */
    txHash: text('tx_hash'),
    /** Paystack's transfer, by our reference (the cash-out's id) and its code. */
    transferCode: text('transfer_code'),
    failure: text('failure'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('cash_outs_wallet_idx').on(t.walletAddress, t.createdAt),
    uniqueIndex('cash_outs_tx_idx').on(t.txHash),
  ],
)

/**
 * A Ren charge paid in naira by card or bank transfer (Paystack): the customer pays naira, and
 * once Paystack confirms it, Ren's treasury pays the shop the charge in dollars, with the charge's
 * memo, so the till turns to paid like any other payment.
 */
export const nairaPayIns = pgTable(
  'naira_pay_ins',
  {
    id: id(),
    intentId: uuid('intent_id')
      .notNull()
      .references(() => paymentIntents.id),
    /** Paystack's transaction reference. */
    reference: text('reference').notNull(),
    /** What the customer pays, in kobo. */
    naira: bigint('naira', { mode: 'bigint' }).notNull(),
    rate: text('rate').notNull(),
    email: text('email').notNull(),
    /** initialized | paid (Paystack confirmed) | settled (the shop has its dollars) | failed */
    status: text('status').notNull().default('initialized'),
    /** Ren's treasury paying the shop. */
    txHash: text('tx_hash'),
    failure: text('failure'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('naira_pay_ins_reference_idx').on(t.reference),
    index('naira_pay_ins_intent_idx').on(t.intentId),
  ],
)

// --- Payments -------------------------------------------------------------

export const intentStatus = pgEnum('intent_status', [
  'requires_payment',
  'processing',
  'paid',
  'held',
  'failed',
  'canceled',
  'expired',
])

export const paymentIntents = pgTable(
  'payment_intents',
  {
    id: id(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id),
    terminalId: uuid('terminal_id').references(() => terminals.id),
    amount: amount('amount').notNull(),
    currency: currency('currency').notNull(),
    tokenAddress: address('token_address').notNull(),
    network: network('network').notNull(),
    /** Where the payer sends: the merchant address, or a per-intent virtual address. */
    payTo: address('pay_to').notNull(),
    /** The 32-byte Kova memo carried by the settling transfer. */
    memo: text('memo').notNull(),
    status: intentStatus('status').notNull().default('requires_payment'),
    /** Merchant's own order reference. */
    reference: text('reference'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    isTest: boolean('is_test').notNull().default(false),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('intents_merchant_created_idx').on(t.merchantId, t.createdAt),
    index('intents_status_idx').on(t.status),
    uniqueIndex('intents_memo_idx').on(t.memo),
    index('intents_pay_to_idx').on(t.payTo),
  ],
)

export const payments = pgTable(
  'payments',
  {
    id: id(),
    intentId: uuid('intent_id')
      .notNull()
      .references(() => paymentIntents.id),
    txHash: text('tx_hash').notNull(),
    blockNumber: bigint('block_number', { mode: 'bigint' }),
    payerAddress: address('payer_address').notNull(),
    /** Which credential signed, when Kova submitted it. Null for outside wallets. */
    credentialId: uuid('credential_id').references(() => credentials.id),
    amount: amount('amount').notNull(),
    tokenAddress: address('token_address').notNull(),
    /** paid | held | failed | duplicate (a later transfer for a charge already paid, to refund) */
    status: text('status').notNull(),
    gasUsed: bigint('gas_used', { mode: 'bigint' }),
    /** What Kova paid in fees for sponsoring, in base units. */
    feePaid: amount('fee_paid'),
    feePayerAddress: address('fee_payer_address'),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('payments_tx_idx').on(t.txHash), index('payments_intent_idx').on(t.intentId)],
)

export const refunds = pgTable(
  'refunds',
  {
    id: id(),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => payments.id),
    amount: amount('amount').notNull(),
    memo: text('memo').notNull(),
    reason: text('reason'),
    txHash: text('tx_hash'),
    /** pending | sent | confirmed | failed */
    status: text('status').notNull().default('pending'),
    createdAt: createdAt(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  },
  (t) => [index('refunds_payment_idx').on(t.paymentId)],
)

/**
 * Double-entry ledger. Every confirmed movement writes balanced rows, so merchant balances
 * and Kova's fee spend are derived, never edited in place.
 */
export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: id(),
    /** e.g. "merchant:<uuid>", "user:<uuid>", "kova:fees", "external". */
    account: text('account').notNull(),
    direction: text('direction').notNull(), // debit | credit
    amount: amount('amount').notNull(),
    currency: currency('currency').notNull(),
    refType: text('ref_type').notNull(), // payment | refund | fee | payout
    refId: uuid('ref_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('ledger_account_idx').on(t.account, t.createdAt),
    uniqueIndex('ledger_ref_account_dir_idx').on(t.refType, t.refId, t.account, t.direction),
  ],
)

// --- Developer surface ----------------------------------------------------

export const apiKeys = pgTable(
  'api_keys',
  {
    id: id(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id),
    name: text('name').notNull(),
    /** Visible prefix, e.g. "kova_test_a1b2". The secret itself is only stored hashed. */
    prefix: text('prefix').notNull(),
    secretHash: text('secret_hash').notNull(),
    scopes: jsonb('scopes').$type<string[]>().notNull(),
    /** Set on a paired phone's device key: it can take payments, never manage the shop. */
    terminalId: uuid('terminal_id').references(() => terminals.id),
    isTest: boolean('is_test').notNull().default(true),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    /**
     * Set on a signed-in browser's key: it lapses with the session and is revoked on sign-out.
     * The shop's secret keys never expire, and only they are listed as the shop's keys.
     */
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('api_keys_prefix_idx').on(t.prefix)],
)

/** Idempotency records, so a retried POST can never create a second payment. */
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: id(),
    apiKeyId: uuid('api_key_id')
      .notNull()
      .references(() => apiKeys.id),
    key: text('key').notNull(),
    /** Hash of the request body: the same key with a different body is an error. */
    requestHash: text('request_hash').notNull(),
    statusCode: integer('status_code'),
    response: jsonb('response').$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('idempotency_key_idx').on(t.apiKeyId, t.key)],
)

export const webhookEndpoints = pgTable(
  'webhook_endpoints',
  {
    id: id(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id),
    url: text('url').notNull(),
    /** Signing secret (whsec_...). Deliveries are HMAC-SHA256 signed over "timestamp.body". */
    secret: text('secret').notNull(),
    events: jsonb('events').$type<string[]>().notNull(),
    status: text('status').notNull().default('active'), // active | disabled
    createdAt: createdAt(),
  },
  (t) => [index('webhook_endpoints_merchant_idx').on(t.merchantId)],
)

/** Append-only event log. Webhook deliveries are generated from it (outbox pattern). */
export const events = pgTable(
  'events',
  {
    id: id(),
    merchantId: uuid('merchant_id').references(() => merchants.id),
    type: text('type').notNull(), // payment_intent.paid, refund.confirmed, ...
    data: jsonb('data').$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('events_merchant_created_idx').on(t.merchantId, t.createdAt)],
)

export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: id(),
    endpointId: uuid('endpoint_id')
      .notNull()
      .references(() => webhookEndpoints.id),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id),
    status: text('status').notNull().default('pending'), // pending | delivered | failed
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    responseStatus: integer('response_status'),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('deliveries_due_idx').on(t.status, t.nextAttemptAt),
    uniqueIndex('deliveries_endpoint_event_idx').on(t.endpointId, t.eventId),
  ],
)

// --- Operations -----------------------------------------------------------

/** Cursor for the chain watcher, so restarts never miss or double-count logs. */
export const watcherState = pgTable('watcher_state', {
  network: network('network').primaryKey(),
  lastBlock: bigint('last_block', { mode: 'bigint' }).notNull(),
  updatedAt: updatedAt(),
})

/**
 * Every transfer of a token Kova settles in, as the watcher reads it off the chain. Monad's RPCs
 * answer log queries 100 blocks (about 30 seconds) at a time, so a phone that was closed for a
 * day cannot catch up on its own: it asks Kova what arrived, and reads its balance on-chain.
 */
export const transfers = pgTable(
  'transfers',
  {
    id: id(),
    network: network('network').notNull(),
    tokenAddress: address('token_address').notNull(),
    /** Lowercase, so lookups by address need no case folding. */
    fromAddress: address('from_address').notNull(),
    toAddress: address('to_address').notNull(),
    amount: amount('amount').notNull(),
    txHash: text('tx_hash').notNull(),
    logIndex: integer('log_index').notNull(),
    blockNumber: bigint('block_number', { mode: 'bigint' }).notNull(),
    /** The EIP-3009 nonce when the transfer was authorized by signature: a Kova memo for charges and refunds. */
    nonce: text('nonce'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('transfers_tx_log_idx').on(t.txHash, t.logIndex),
    index('transfers_to_block_idx').on(t.toAddress, t.blockNumber),
    index('transfers_from_block_idx').on(t.fromAddress, t.blockNumber),
  ],
)

/**
 * Encrypted backups of what a Kova Pay wallet knows about its owner: their name, their currency,
 * the names they gave people. Sealed on the phone with a key derived from the wallet's passkey
 * (its own PRF salt, separate from the wallet key), so Kova stores ciphertext it cannot read,
 * and the same passkey brings it back on a new phone. The id is the address of a signing key
 * from the same passkey; only that key can replace the vault.
 */
export const walletVaults = pgTable('wallet_vaults', {
  /** Lowercase address of the vault's signing key. */
  id: text('id').primaryKey(),
  ciphertext: text('ciphertext').notNull(),
  nonce: text('nonce').notNull(),
  /** When the phone signed this version (unix seconds). An older signature never replaces a newer one. */
  signedAt: bigint('signed_at', { mode: 'bigint' }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

/**
 * A message Kova asked a wallet to sign, to sign in to a shop or open one (EIP-4361). Each is
 * good once, for one wallet and one purpose, for ten minutes.
 */
export const signInChallenges = pgTable('sign_in_challenges', {
  nonce: text('nonce').primaryKey(),
  /** Lowercase. */
  address: address('address').notNull(),
  purpose: text('purpose').notNull(), // sign_in | open_shop | own_shop
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: createdAt(),
})

/**
 * Testnet only: when each wallet last had Kova's test dollars, which come once a day. One row per
 * wallet, so claiming is a single conditional upsert and two taps at once can't both be paid.
 */
export const testDollarClaims = pgTable('test_dollar_claims', {
  /** Lowercase. */
  address: address('address').primaryKey(),
  claimedAt: timestamp('claimed_at', { withTimezone: true }).notNull(),
  txHash: text('tx_hash'),
})

/**
 * Each wallet's note key: the public half of an X25519 key its passkey derives, signed by the
 * wallet so a sender can check it came from the wallet and not from Kova.
 */
export const noteKeys = pgTable('note_keys', {
  /** Lowercase. */
  address: address('address').primaryKey(),
  /** base64url, 32 bytes. */
  publicKey: text('public_key').notNull(),
  signature: text('signature').notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

/**
 * Private notes on sends ("for dinner"), sealed on the sender's device for the receiver and the
 * sender. Kova stores ciphertext only, keyed by the transaction that carried the money.
 */
export const paymentNotes = pgTable('payment_notes', {
  txHash: text('tx_hash').primaryKey(),
  /** Lowercase. */
  fromAddress: address('from_address').notNull(),
  toAddress: address('to_address').notNull(),
  /** The EIP-3009 nonce of the transfer, part of what the note is bound to. */
  authNonce: text('auth_nonce').notNull(),
  sealed: jsonb('sealed')
    .$type<{ v: 1; e: string; n: string; to: string; from: string }>()
    .notNull(),
  createdAt: createdAt(),
})

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: id(),
    actorType: text('actor_type').notNull(), // user | merchant | api_key | system
    actorId: text('actor_id'),
    action: text('action').notNull(), // credential.frozen, refund.created, ...
    targetType: text('target_type'),
    targetId: text('target_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    ip: text('ip'),
    createdAt: createdAt(),
  },
  (t) => [index('audit_target_idx').on(t.targetType, t.targetId, t.createdAt)],
)

// --- Catalogue, stalls and orders -------------------------------------------

/**
 * Photos a shop uploads, for items and stall covers. They are resized on the phone before
 * upload (a few hundred KB at most), so Postgres holds them comfortably for now; move them to
 * object storage when that stops being true.
 */
export const images = pgTable(
  'images',
  {
    id: id(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id),
    contentType: text('content_type').notNull(),
    bytes: bytea('bytes').notNull(),
    size: integer('size').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('images_merchant_idx').on(t.merchantId)],
)

/** One list of what a shop sells, shared by its stalls, its till and barcode scanning. */
export const catalogItems = pgTable(
  'catalog_items',
  {
    id: id(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id),
    name: text('name').notNull(),
    description: text('description'),
    /** In dollars, base units. What a customer pays is always priced from here, server side. */
    price: amount('price').notNull(),
    imageId: uuid('image_id').references(() => images.id),
    /** EAN or UPC, digits only, as printed under the bars. */
    barcode: text('barcode'),
    soldOut: boolean('sold_out').notNull().default(false),
    /** How many are left, counted down by every paid sale, online or at the till. Null: not counted. */
    stock: integer('stock'),
    /** A shelf to group it under on the till and the stall: "Breads", "Drinks". */
    category: text('category'),
    position: integer('position').notNull().default(0),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('catalog_items_merchant_idx').on(t.merchantId),
    uniqueIndex('catalog_items_barcode_idx')
      .on(t.merchantId, t.barcode)
      .where(sql`${t.barcode} is not null and ${t.archivedAt} is null`),
  ],
)

/** A shop's pocket storefront, public at /s/<slug>. */
export const stalls = pgTable(
  'stalls',
  {
    id: id(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    tagline: text('tagline'),
    coverImageId: uuid('cover_image_id').references(() => images.id),
    open: boolean('open').notNull().default(true),
    /** Tables with their own QR code: an order from one says which table to bring it to. Null: counter only. */
    tableCount: integer('table_count'),
    /** The stamp card: after this many paid orders, the next order's cheapest item is free. Null: off. */
    loyaltyEvery: integer('loyalty_every'),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('stalls_slug_idx').on(t.slug), index('stalls_merchant_idx').on(t.merchantId)],
)

/** Which catalogue items a stall shows, in its order. */
export const stallItems = pgTable(
  'stall_items',
  {
    stallId: uuid('stall_id')
      .notNull()
      .references(() => stalls.id),
    itemId: uuid('item_id')
      .notNull()
      .references(() => catalogItems.id),
    position: integer('position').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.stallId, t.itemId] })],
)

export const orderSource = pgEnum('order_source', ['stall', 'till'])

/** A full stamp card spent on an order: one of its items, free. */
export interface OrderReward {
  item_id: string
  name: string
  /** Dollars taken off, as a decimal string. */
  amount: string
  /** Stamps the card took. */
  stamps: number
}

export interface OrderLine {
  item_id: string
  name: string
  /** Dollars, as a decimal string, at the moment of checkout. */
  unit_price: string
  quantity: number
}

/**
 * What was bought: a stall order or a till sale. Its payment intent stays the source of truth
 * for the money; the order keeps the items, the buyer's name and note, and whether it has been
 * handed over.
 */
export const orders = pgTable(
  'orders',
  {
    id: id(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id),
    intentId: uuid('intent_id')
      .notNull()
      .references(() => paymentIntents.id),
    stallId: uuid('stall_id').references(() => stalls.id),
    source: orderSource('source').notNull(),
    /** A snapshot at checkout, so later price changes never rewrite an order. */
    lines: jsonb('lines').$type<OrderLine[]>().notNull(),
    customerName: text('customer_name'),
    note: text('note'),
    /** The buyer sent the link to someone else to pay. */
    payForMe: boolean('pay_for_me').notNull().default(false),
    /** The table it was ordered from, from the table's QR code: "3". Null: the counter. */
    table: text('table'),
    /** The wallet that said it would pay: the stamp card it earns on, and the only one that may pay a reward. */
    payerAddress: text('payer_address'),
    /** A stamp card spent on this order. */
    reward: jsonb('reward').$type<OrderReward>(),
    /** What the note needs the counter to notice, like "allergy". Set by Jev after checkout. */
    flags: jsonb('flags').$type<string[]>(),
    collectedAt: timestamp('collected_at', { withTimezone: true }),
    /** Where the order is at the counter: new, preparing, ready, collected or cancelled. */
    status: text('status').notNull().default('new'),
    /** The stock this order took, once it was paid: so a payment seen twice counts down once. */
    stockTakenAt: timestamp('stock_taken_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('orders_intent_idx').on(t.intentId),
    index('orders_merchant_created_idx').on(t.merchantId, t.createdAt),
    index('orders_stall_idx').on(t.stallId),
  ],
)

// --- Kova Travel ---------------------------------------------------------------------------

export const tripKind = pgEnum('trip_kind', ['flight', 'stay'])
export const tripStatus = pgEnum('trip_status', [
  'awaiting_payment',
  'booking',
  'booked',
  'failed',
  'expired',
  'canceled',
])

/** What the traveller and anyone paying for the trip see: never the supplier's raw payload. */
export interface TripSummary {
  /** "Lagos to London" or the hotel's name. */
  title: string
  /** "Fri 3 Oct, back Sun 5 Oct · 2 adults" style detail line, preformatted by the API. */
  subtitle: string
  /** Airline or hotel chain, and its logo or photo. */
  provider: { name: string; image: string | null }
  /** Flights: one entry per slice. Stays: check-in and check-out. */
  legs: {
    from: string
    to: string
    departs: string
    arrives: string
    carrier: string | null
    flight: string | null
    stops: number
    duration: string | null
  }[]
  /** Stays: room and board, and the cancellation terms in words. */
  room?: { name: string; board: string; cancellation: string }
  /** Extras added to a flight, in words ("1 checked bag", "Seat 14A"). */
  extras: string[]
  /** The name the traveller gave, shown to people they ask to pay. */
  bookedBy: string
}

export interface TripTraveller {
  given_name: string
  family_name: string
  /** Flights only, and only until the trip is booked. */
  born_on?: string
  gender?: 'm' | 'f'
  title?: 'mr' | 'ms' | 'mrs' | 'miss' | 'dr'
  email?: string
  phone_number?: string
  /** The supplier's passenger id from the offer (flights). */
  supplier_id?: string
}

/**
 * A flight or a hotel booked through Kova Travel. Its money is one or more payments to Kova
 * Travel's settlement address (see trip_shares); once every share is paid, Kova books it with
 * the supplier from its own balance. Whoever holds the trip's token can see and manage it.
 */
export const trips = pgTable(
  'trips',
  {
    id: id(),
    /** SHA-256 of the traveller's token. The token itself only lives on their phone. */
    tokenHash: text('token_hash').notNull(),
    kind: tripKind('kind').notNull(),
    status: tripStatus('status').notNull().default('awaiting_payment'),
    /** Kova Travel, the shop every share pays. */
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id),
    summary: jsonb('summary').$type<TripSummary>().notNull(),
    /** The fare as the supplier priced it. */
    fareAmount: text('fare_amount').notNull(),
    fareCurrency: text('fare_currency').notNull(),
    /** What Kova Travel charges in total, in USDC base units. */
    amount: amount('amount').notNull(),
    /** Duffel's offer (flights) or rate (stays), and quote (stays). */
    offerId: text('offer_id').notNull(),
    quoteId: text('quote_id'),
    /** Duffel's order (flights, including a hold) or booking (stays). */
    supplierOrderId: text('supplier_order_id'),
    bookingReference: text('booking_reference'),
    travellers: jsonb('travellers').$type<TripTraveller[]>().notNull(),
    /** Seats and bags: Duffel service ids and quantities. */
    services: jsonb('services').$type<{ id: string; quantity: number }[]>(),
    /** Stays: who the hotel contacts. Cleared once booked. */
    contact: jsonb('contact').$type<{ email: string; phone_number: string }>(),
    /** When the held price, the offer or the quote runs out. */
    payBy: timestamp('pay_by', { withTimezone: true }).notNull(),
    failure: text('failure'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('trips_status_idx').on(t.status), index('trips_pay_by_idx').on(t.payBy)],
)

/** One payment towards a trip: the traveller's own, a pay-for-me link, or a friend's share. */
export const tripShares = pgTable(
  'trip_shares',
  {
    id: id(),
    tripId: uuid('trip_id')
      .notNull()
      .references(() => trips.id),
    intentId: uuid('intent_id')
      .notNull()
      .references(() => paymentIntents.id),
    /** Who this share is for: "You", "Tunde". */
    label: text('label').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('trip_shares_intent_idx').on(t.intentId),
    index('trip_shares_trip_idx').on(t.tripId),
  ],
)

/**
 * A USSD pocket: a small dollar balance a wallet sets aside to pay from any phone, even one with
 * no data, by dialling Kova's USSD code. USSD can't carry a passkey, so the pocket has its own key,
 * which Kova holds encrypted and signs with when the owner enters their PIN. The owner's main
 * wallet stays theirs alone: they choose what goes in (up to a cap) and can take it back any time.
 */
export const ussdPockets = pgTable(
  'ussd_pockets',
  {
    id: id(),
    /** The Kova wallet that owns and funds the pocket. Lowercase. */
    ownerAddress: address('owner_address').notNull(),
    /** E.164, verified by a code sent to it. */
    phone: text('phone').notNull(),
    /** The pocket's own address on Monad. Lowercase. */
    pocketAddress: address('pocket_address').notNull(),
    /** The pocket's private key, AES-256-GCM under KOVA_POCKET_MASTER_KEY: iv.tag.ciphertext, base64url. */
    sealedKey: text('sealed_key').notNull(),
    /** scrypt: salt.hash, base64url. */
    pinHash: text('pin_hash').notNull(),
    /** The most the pocket may hold, and the most it may spend in a day, in base units. */
    cap: amount('cap').notNull(),
    failedPins: integer('failed_pins').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    /** The newest owner signature accepted, in unix seconds: an older one can't be replayed. */
    lastSignedAt: bigint('last_signed_at', { mode: 'number' }).notNull().default(0),
    /** pending until the phone's code is entered; closed when the owner turns it off. */
    status: text('status').notNull().default('pending'),
    /** The code sent to the phone, scrypt-hashed, and when it stops working. */
    codeHash: text('code_hash'),
    codeExpiresAt: timestamp('code_expires_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('ussd_pockets_owner_idx').on(t.ownerAddress),
    index('ussd_pockets_phone_idx').on(t.phone),
    uniqueIndex('ussd_pockets_address_idx').on(t.pocketAddress),
  ],
)

/** Each payment out of a pocket, one per USSD session, so a resent final step never pays twice. */
export const ussdSpends = pgTable(
  'ussd_spends',
  {
    id: id(),
    pocketId: uuid('pocket_id')
      .notNull()
      .references(() => ussdPockets.id),
    /** The USSD session that made it, or "app:<id>" when the owner takes money back. */
    sessionId: text('session_id').notNull(),
    /** till, phone, or withdraw. */
    kind: text('kind').notNull(),
    /** Lowercase. */
    toAddress: address('to_address').notNull(),
    /** Who it went to, for the receipt: a shop's name or a phone number. */
    toLabel: text('to_label').notNull(),
    amount: amount('amount').notNull(),
    intentId: uuid('intent_id').references(() => paymentIntents.id),
    /** pending, paid or failed. */
    status: text('status').notNull().default('pending'),
    txHash: text('tx_hash'),
    reference: text('reference').notNull(),
    failure: text('failure'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('ussd_spends_session_idx').on(t.sessionId),
    index('ussd_spends_pocket_idx').on(t.pocketId, t.createdAt),
  ],
)

/** Short codes a till shows beside its QR, so a phone with no camera or data can pay that charge. */
export const ussdTillCodes = pgTable(
  'ussd_till_codes',
  {
    code: text('code').primaryKey(),
    intentId: uuid('intent_id')
      .notNull()
      .references(() => paymentIntents.id),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('ussd_till_codes_intent_idx').on(t.intentId)],
)

/**
 * Kova Cards: NFC chips whose own key spends from a wallet through the KovaCard contract on
 * Monad. The chain holds who owns a card, its daily limit and whether it is frozen; this holds
 * what Kova checks before it cosigns a tap: the PIN, and a freeze that takes effect before the
 * chain has heard of it.
 */
export const kovaCards = pgTable(
  'kova_cards',
  {
    /** The card's own address (its key never leaves the chip). Lowercase. */
    address: address('address').primaryKey(),
    network: network('network').notNull(),
    /** The wallet it spends from. Lowercase. */
    holderAddress: address('holder_address').notNull(),
    label: text('label').notNull().default('Kova Card'),
    lastFour: text('last_four').notNull(),
    /** scrypt: salt.hash, base64url. Checked by Kova at the till, never stored on the phone. */
    pinHash: text('pin_hash').notNull(),
    failedPins: integer('failed_pins').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    /** Taps at or under this many base units need no PIN, like contactless cards. */
    noPinLimit: amount('no_pin_limit').notNull(),
    frozen: boolean('frozen').notNull().default(false),
    /** active, or unlinked for good. */
    status: text('status').notNull().default('active'),
    linkTxHash: text('link_tx_hash'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('kova_cards_holder_idx').on(t.holderAddress)],
)

/**
 * One tap at a till: the payment Kova prepared for the card to sign, and what came of it. A tap
 * pays its charge at most once, whatever the till retries.
 */
export const cardTaps = pgTable(
  'card_taps',
  {
    id: id(),
    cardAddress: address('card_address')
      .notNull()
      .references(() => kovaCards.address),
    intentId: uuid('intent_id')
      .notNull()
      .references(() => paymentIntents.id),
    terminalId: uuid('terminal_id').references(() => terminals.id),
    amount: amount('amount').notNull(),
    payTo: address('pay_to').notNull(),
    memo: text('memo').notNull(),
    /** Unix seconds after which neither signature is any use. */
    deadline: bigint('deadline', { mode: 'number' }).notNull(),
    pinRequired: boolean('pin_required').notNull(),
    /** prepared, paid or failed. */
    status: text('status').notNull().default('prepared'),
    txHash: text('tx_hash'),
    failure: text('failure'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('card_taps_card_idx').on(t.cardAddress, t.createdAt),
    index('card_taps_intent_idx').on(t.intentId),
  ],
)

/**
 * What the API has to remember across restarts and instances for a short while: replay claims
 * (a signed sign-in message, an MPP credential) and MPP's own store. A row whose `expires_at` has
 * passed is as good as gone and is swept now and then.
 */
export const kvStore = pgTable(
  'kv_store',
  {
    key: text('key').primaryKey(),
    value: jsonb('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
  },
  (t) => [index('kv_store_expires_idx').on(t.expiresAt)],
)

/**
 * Each fee Ren's fee payer agreed to pay that has a daily cap per wallet: sends between people
 * and key changes (charges are unlimited and aren't written here). Counted per wallet over the
 * last day, so the caps hold across restarts and instances.
 */
export const sponsorships = pgTable(
  'sponsorships',
  {
    id: id(),
    /** Lowercase. */
    wallet: address('wallet').notNull(),
    /** send, key or swap. */
    kind: text('kind').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('sponsorships_wallet_idx').on(t.wallet, t.kind, t.createdAt)],
)

// --- The dollar card and cash-outs abroad (Nuvion) -----------------------------------------------

/**
 * Someone asking for a feature that waits on a partner (the dollar card) before Ren has that
 * partner's key: one row per wallet, network and feature, so Ren knows who to switch on first.
 */
export const moneyAccessRequests = pgTable(
  'money_access_requests',
  {
    id: id(),
    /** Lowercase. */
    wallet: address('wallet').notNull(),
    network: network('network').notNull(),
    /** us_account, dollar_card or savings. */
    feature: text('feature').notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('money_access_requests_idx').on(t.wallet, t.network, t.feature)],
)

/**
 * A dollar card (virtual), issued by a card partner. The card's number never touches Ren's
 * database: it is read from the partner when the holder asks. Ren keeps the token, the last four,
 * the limit and whether it's frozen.
 */
export const dollarCards = pgTable(
  'dollar_cards',
  {
    id: id(),
    /** Lowercase. */
    wallet: address('wallet').notNull(),
    network: network('network').notNull(),
    provider: text('provider').notNull().default('nuvion'),
    providerCardToken: text('provider_card_token').notNull(),
    lastFour: text('last_four').notNull(),
    /** The card's brand: mastercard, visa or other, worked out from the number when it's made. */
    brand: text('brand'),
    expMonth: text('exp_month'),
    expYear: text('exp_year'),
    /** open, paused or closed (the partner's states). */
    state: text('state').notNull().default('open'),
    /** The most that goes onto it in a day, in base units. */
    dailyLimit: amount('daily_limit').notNull(),
    /**
     * Auto top-up, once the card has a funding key: when the card's balance drops under `autoBelow`,
     * Ren draws `autoAmount` onto it from the wallet with that key. Both null when it's off.
     */
    autoBelow: amount('auto_below'),
    autoAmount: amount('auto_amount'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('dollar_cards_token_idx').on(t.providerCardToken),
    index('dollar_cards_wallet_idx').on(t.wallet, t.network),
  ],
)

/**
 * Who a dollar card is issued to: the person behind a wallet, as the card issuer (Nuvion) knows
 * them after their ID check. Ren keeps the issuer's ids and whether they passed, never their ID
 * document; the card's own account and the payment detail that tops it up are made once they pass.
 */
export const cardHolders = pgTable(
  'card_holders',
  {
    id: id(),
    /** Lowercase. */
    wallet: address('wallet').notNull(),
    network: network('network').notNull(),
    provider: text('provider').notNull().default('nuvion'),
    entityId: text('entity_id').notNull(),
    personId: text('person_id'),
    /** The issuer's check: incomplete, pending, approved, rejected, failed or suspended. */
    status: text('status').notNull().default('pending'),
    /** Why a check didn't pass, in the issuer's words. */
    reason: text('reason'),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    email: text('email'),
    /** The issuer needs it to make the card (E.164). */
    phone: text('phone'),
    /** The card's own USD account at the issuer, and its account number for top-ups. */
    accountId: text('account_id'),
    accountNumber: text('account_number'),
    /** Ren's way to pay that account from its pot: a counterparty and its book-transfer detail. */
    counterpartyId: text('counterparty_id'),
    paymentDetailId: text('payment_detail_id'),
    /** The holder's way to pay Ren's pot back (money moved off the card): Ren as their counterparty. */
    returnCounterpartyId: text('return_counterparty_id'),
    returnPaymentDetailId: text('return_payment_detail_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('card_holders_wallet_idx').on(t.wallet, t.network)],
)

/**
 * Each top-up of a dollar card: quoted (the amount and Ren's fee, open for a few minutes), paid
 * (the wallet's transfer to Ren's treasury on Tempo was read and matched), then credited (the same
 * amount moved onto the card at the issuer), or failed while that move is still being retried. One
 * Tempo transaction pays one top-up, and one top-up credits once. A payment that arrives for a
 * top-up the day's limit no longer allows goes back to the wallet: refunding, then refunded.
 */
export const cardTopups = pgTable(
  'card_topups',
  {
    id: id(),
    /** Lowercase. */
    wallet: address('wallet').notNull(),
    network: network('network').notNull(),
    /** What lands on the card, in base units. */
    amount: amount('amount').notNull(),
    /** Ren's fee on top, kept by Ren: the wallet sends amount + fee. */
    fee: amount('fee').notNull().default(sql`0`),
    /** The wallet's transfer to the treasury, once Ren has read it. */
    txHash: text('tx_hash'),
    /** The issuer transfer's unique reference, so a retry can never credit twice. */
    reference: text('reference').notNull(),
    /** quoted, paid, credited, failed, refunding or refunded. */
    status: text('status').notNull().default('quoted'),
    /**
     * Who sent the dollars: `wallet` (the wallet's own transfer), `key` (Ren, with the card's funding
     * key, when the holder tapped top up) or `auto` (Ren, with that key, because the card ran low).
     */
    via: text('via').notNull().default('wallet'),
    transferId: text('transfer_id'),
    problem: text('problem'),
    /** When the quote stops being payable. */
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    /** A refund to the wallet: its hash, and where and when Ren last tried to send it. */
    refundTxHash: text('refund_tx_hash'),
    refundBlock: bigint('refund_block', { mode: 'bigint' }),
    refundTriedAt: timestamp('refund_tried_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('card_topups_tx_idx').on(t.txHash),
    uniqueIndex('card_topups_reference_idx').on(t.reference),
    index('card_topups_wallet_idx').on(t.wallet, t.network, t.createdAt),
  ],
)

/**
 * Money moved off a dollar card back to the wallet: the amount moved from the card's account to
 * Ren's pot at the issuer (pulled), then the same dollars sent to the wallet on Tempo from Ren's
 * treasury (paid). A move is pulled once (its reference is unique at the issuer) and paid once.
 */
export const cardWithdrawals = pgTable(
  'card_withdrawals',
  {
    id: id(),
    /** Lowercase. */
    wallet: address('wallet').notNull(),
    network: network('network').notNull(),
    /** What leaves the card and reaches the wallet, in base units. */
    amount: amount('amount').notNull(),
    /** The issuer transfer's unique reference, so a retry can never pull twice. */
    reference: text('reference').notNull(),
    /** pulling, pulled, paid or failed (nothing left the card). */
    status: text('status').notNull().default('pulling'),
    transferId: text('transfer_id'),
    /** The treasury's transfer to the wallet, and where and when Ren last tried to send it. */
    txHash: text('tx_hash'),
    payBlock: bigint('pay_block', { mode: 'bigint' }),
    payTriedAt: timestamp('pay_tried_at', { withTimezone: true }),
    problem: text('problem'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('card_withdrawals_reference_idx').on(t.reference),
    index('card_withdrawals_wallet_idx').on(t.wallet, t.network, t.createdAt),
  ],
)

/**
 * Where a wallet cashes out through Nuvion: a bank, a mobile-money number or a wallet, in any of the
 * countries Ren pays out to. The details live at Nuvion (a counterparty and its payment detail);
 * Ren keeps only their ids and a masked label.
 */
export const payoutRecipients = pgTable(
  'payout_recipients',
  {
    id: id(),
    /** Lowercase. */
    wallet: address('wallet').notNull(),
    network: network('network').notNull(),
    /** The rail, from services/payout-corridors.ts (us_rtp, ca_interac_email, ke_momo…). */
    corridor: text('corridor').notNull(),
    /** The account's country and the currency it receives. */
    country: text('country').notNull(),
    currency: text('currency').notNull(),
    holderName: text('holder_name').notNull(),
    /** What Ren shows for it, never the whole number: "RBC •••• 6789". */
    label: text('label').notNull(),
    counterpartyId: text('counterparty_id').notNull(),
    paymentDetailId: text('payment_detail_id').notNull(),
    /**
     * The Nuvion entity the counterparty belongs to: the wallet's own verified entity, whose account
     * pays it. Null when Ren's own pot pays (KOVA_PAYOUTS_OWN_NAME off).
     */
    entityId: text('entity_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('payout_recipients_wallet_idx').on(t.wallet, t.network, t.createdAt)],
)

/**
 * A cash-out through Nuvion: quoted (a rate locked for a few minutes), received (the wallet's
 * dollars reached Ren's treasury on Tempo), sending (Nuvion is paying it out), then paid, or
 * refunding and failed (the dollars went back to the wallet). Paid out once: its reference is unique
 * at Nuvion. With entityId, it's paid in the wallet's own name: Ren's pot funds the person's own
 * verified account, and that account pays the bank.
 */
export const payouts = pgTable(
  'payouts',
  {
    id: id(),
    network: network('network').notNull(),
    /** Lowercase. */
    wallet: address('wallet').notNull(),
    recipientId: uuid('recipient_id').notNull(),
    /** Dollars the wallet sends, base units. */
    amount: amount('amount').notNull(),
    /** Ren's fee within it, base units. */
    fee: amount('fee').notNull().default(sql`0`),
    /** What the account receives, in its currency's smallest unit. */
    currency: text('currency').notNull(),
    amountTo: bigint('amount_to', { mode: 'bigint' }).notNull(),
    /** The currency's units per dollar, as quoted. */
    rate: text('rate').notNull(),
    fxQuoteId: text('fx_quote_id'),
    /** quoted | received | sending | paid | refunding | held | failed */
    status: text('status').notNull().default('quoted'),
    /** The wallet's transfer to the treasury, once Ren has read it. */
    txHash: text('tx_hash'),
    transferId: text('transfer_id'),
    /** Nuvion's fee on the transfer, in cents, when it says. */
    providerFee: bigint('provider_fee', { mode: 'bigint' }),
    /** The person's verified Nuvion entity whose account pays it; null when Ren's pot paid. */
    entityId: text('entity_id'),
    /** Cents Ren's pot moved into that account for this payout: the payout and room for its fee. */
    fundedCents: bigint('funded_cents', { mode: 'bigint' }),
    /** When the room left over after Nuvion's fee went back to Ren's pot. */
    restReturnedAt: timestamp('rest_returned_at', { withTimezone: true }),
    /** When a failed payout's money went back from the person's account to Ren's pot. */
    pulledBackAt: timestamp('pulled_back_at', { withTimezone: true }),
    /** The refund to the wallet: its hash, and where and when Ren last tried to send it. */
    refundTxHash: text('refund_tx_hash'),
    refundBlock: bigint('refund_block', { mode: 'bigint' }),
    refundTriedAt: timestamp('refund_tried_at', { withTimezone: true }),
    failure: text('failure'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('payouts_wallet_idx').on(t.wallet, t.network, t.createdAt),
    index('payouts_status_idx').on(t.network, t.status),
    uniqueIndex('payouts_tx_idx').on(t.txHash),
  ],
)
