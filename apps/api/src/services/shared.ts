import { randomBytes } from 'node:crypto'
import { schema, uuidv7 } from '@kova/db'
import { TRANSFER_SELECTOR, TRANSFER_WITH_MEMO_SELECTOR } from '@kova/tempo'
import { and, desc, eq, inArray } from 'drizzle-orm'
import {
  type Address,
  decodeEventLog,
  decodeFunctionData,
  getAddress,
  type Hex,
  isAddress,
  isAddressEqual,
  type TransactionReceipt,
} from 'viem'
import { Abis, AccountConfig } from 'viem/tempo'
import { onTempo, publicClient, settlementToken } from '../chain.js'
import { config } from '../config.js'
import { db } from '../db.js'
import { KovaError } from '../errors.js'

/**
 * Shared wallets (Tempo T14 configurable accounts): one address several people control, with a
 * threshold, such as any two of three. Tempo itself refuses a payment without enough approvals.
 *
 * 1. Someone makes one: a name, a threshold, the people in it. They're in it with their own key.
 * 2. Each person invited joins with their own Ren key (or declines). Once everyone has, its address
 *    is known (Tempo derives it from the keys, threshold and salt) and it can receive at once.
 * 3. Paying from it: one person proposes a payment, prepared once as the exact Tempo transaction
 *    and approved on their own device; the others see it and approve or decline on theirs. When
 *    approvals reach the threshold, it goes, and Tempo checks every approval.
 *
 * Ren keeps the invitations, the prepared transaction and the approvals, never a key: an approval
 * is a signature over that one transaction, worthless for any other.
 */

const net = config.KOVA_NETWORK
const lower = (address: string) => address.toLowerCase()

export const MAX_SHARED_MEMBERS = 8
/** The relay's fee signature on a prepared payment lasts an hour; approvals have a little less. */
const PROPOSAL_MS = 55 * 60_000

type SharedRow = typeof schema.sharedWallets.$inferSelect
type MemberRow = typeof schema.sharedMembers.$inferSelect
type ProposalRow = typeof schema.sharedProposals.$inferSelect
type ApprovalRow = typeof schema.sharedApprovals.$inferSelect

function requireTempo() {
  if (!onTempo) throw new KovaError('conflict', 'Shared wallets need Tempo.')
}

async function membersOf(sharedId: string) {
  return db
    .select()
    .from(schema.sharedMembers)
    .where(eq(schema.sharedMembers.sharedId, sharedId))
    .orderBy(schema.sharedMembers.createdAt)
}

function serializeShared(row: SharedRow, members: MemberRow[]) {
  return {
    object: 'shared_wallet' as const,
    id: row.id,
    name: row.name,
    threshold: row.threshold,
    status: row.status as 'inviting' | 'ready' | 'declined',
    address: row.address ? getAddress(row.address) : null,
    created_by: getAddress(row.createdBy),
    created_at: row.createdAt.toISOString(),
    members: members.map((m) => ({
      wallet: getAddress(m.member),
      name: m.name,
      status: m.status as 'invited' | 'joined' | 'declined',
      signer: m.signer ? getAddress(m.signer) : null,
    })),
  }
}

export async function sharedById(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const row = await db.query.sharedWallets.findFirst({ where: eq(schema.sharedWallets.id, id) })
  return row ? serializeShared(row, await membersOf(row.id)) : null
}

/** A shared wallet by its address on Tempo. */
async function sharedAt(account: Address) {
  const row = await db.query.sharedWallets.findFirst({
    where: and(
      eq(schema.sharedWallets.address, lower(account)),
      eq(schema.sharedWallets.network, net),
    ),
  })
  if (!row) throw new KovaError('not_found', 'No such shared wallet.')
  return { row, members: await membersOf(row.id) }
}

/**
 * Makes a shared wallet. `signer` is the key the maker approves with (the one that signed this
 * request); the others join with theirs.
 */
export async function createShared(
  creator: Address,
  signer: Address,
  input: {
    name: string
    creatorName: string
    threshold: number
    members: { wallet: Address; name: string }[]
  },
) {
  requireTempo()
  const name = input.name.trim().slice(0, 40)
  if (!name) throw new KovaError('invalid_request', 'Give the shared wallet a name.')
  const others = input.members.filter((m) => isAddress(m.wallet))
  const wallets = new Set(others.map((m) => lower(m.wallet)))
  if (wallets.has(lower(creator)))
    throw new KovaError('invalid_request', 'You’re in it already. Add the others.')
  if (wallets.size !== others.length)
    throw new KovaError('invalid_request', 'Each person can be in it once.')
  if (others.length < 1) throw new KovaError('invalid_request', 'Add at least one other person.')
  const total = others.length + 1
  if (total > MAX_SHARED_MEMBERS)
    throw new KovaError(
      'invalid_request',
      `A shared wallet has ${MAX_SHARED_MEMBERS} people at most.`,
    )
  if (!Number.isInteger(input.threshold) || input.threshold < 1 || input.threshold > total)
    throw new KovaError('invalid_request', `Pick how many approve: 1 to ${total}.`)

  const id = uuidv7()
  await db.transaction(async (tx) => {
    await tx.insert(schema.sharedWallets).values({
      id,
      network: net,
      name,
      threshold: input.threshold,
      salt: `0x${randomBytes(32).toString('hex')}`,
      createdBy: lower(creator),
    })
    await tx.insert(schema.sharedMembers).values([
      {
        id: uuidv7(),
        sharedId: id,
        network: net,
        member: lower(creator),
        name: input.creatorName.trim().slice(0, 40) || 'You',
        signer: lower(signer),
        status: 'joined',
      },
      ...others.map((m) => ({
        id: uuidv7(),
        sharedId: id,
        network: net,
        member: lower(m.wallet),
        name: m.name.trim().slice(0, 40) || `${m.wallet.slice(0, 6)}…`,
        status: 'invited',
      })),
    ])
  })
  return (await sharedById(id)) as NonNullable<Awaited<ReturnType<typeof sharedById>>>
}

/**
 * Joins with this key, or declines. Joining with a name replaces the one the inviter wrote when
 * that was only an address. Once everyone has joined, the wallet's address is known.
 */
export async function answerInvite(
  id: string,
  wallet: Address,
  signer: Address,
  decision: 'join' | 'decline',
  name?: string,
) {
  requireTempo()
  const row = await db.query.sharedWallets.findFirst({ where: eq(schema.sharedWallets.id, id) })
  if (!row || row.network !== net) throw new KovaError('not_found', 'No such shared wallet.')
  if (row.status !== 'inviting')
    throw new KovaError('conflict', 'This shared wallet is made already.')
  const before = (await membersOf(id)).find((m) => m.member === lower(wallet))
  const ownName = name?.trim().slice(0, 40)
  const [updated] = await db
    .update(schema.sharedMembers)
    .set({
      status: decision === 'join' ? 'joined' : 'declined',
      signer: decision === 'join' ? lower(signer) : null,
      ...(decision === 'join' && ownName && before?.name.startsWith('0x') ? { name: ownName } : {}),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.sharedMembers.sharedId, id),
        eq(schema.sharedMembers.member, lower(wallet)),
        eq(schema.sharedMembers.status, 'invited'),
      ),
    )
    .returning()
  if (!updated) throw new KovaError('conflict', 'You aren’t waiting to join this one.')
  if (decision === 'decline')
    await db
      .update(schema.sharedWallets)
      .set({ status: 'declined', updatedAt: new Date() })
      .where(eq(schema.sharedWallets.id, id))
  else await finishIfEveryoneJoined(id)
  return (await sharedById(id)) as NonNullable<Awaited<ReturnType<typeof sharedById>>>
}

/** Everyone's in: the configuration, and the address Tempo derives from it. */
async function finishIfEveryoneJoined(id: string) {
  const row = await db.query.sharedWallets.findFirst({ where: eq(schema.sharedWallets.id, id) })
  const members = await membersOf(id)
  if (!row || row.status !== 'inviting' || members.some((m) => m.status !== 'joined')) return
  const signers = members.map((m) => m.signer as string)
  if (new Set(signers).size !== signers.length)
    throw new KovaError('conflict', 'Two people joined with the same key.')
  const accountConfig = AccountConfig.from({
    salt: row.salt as Hex,
    version: 0n,
    threshold: row.threshold,
    owners: signers.map((s) => ({ owner: getAddress(s), weight: 1 })),
  })
  const address = lower(AccountConfig.getAddress(accountConfig))
  await db.transaction(async (tx) => {
    await tx.insert(schema.walletAccounts).values({
      id: uuidv7(),
      network: net,
      address,
      kind: 'shared',
      name: row.name,
      salt: row.salt,
      version: 0n,
      threshold: row.threshold,
    })
    await tx.insert(schema.walletSigners).values(
      members.map((m) => ({
        id: uuidv7(),
        network: net,
        account: address,
        signer: m.signer as string,
        weight: 1,
        kind: 'key',
        label: m.name,
        member: m.member,
      })),
    )
    await tx
      .update(schema.sharedWallets)
      .set({ address, status: 'ready', updatedAt: new Date() })
      .where(eq(schema.sharedWallets.id, id))
  })
}

/** The shared wallets a wallet is in, and the ones it's invited to. */
export async function sharedFor(wallet: Address) {
  const mine = await db
    .select()
    .from(schema.sharedMembers)
    .where(
      and(eq(schema.sharedMembers.member, lower(wallet)), eq(schema.sharedMembers.network, net)),
    )
  const ids = mine.filter((m) => m.status !== 'declined').map((m) => m.sharedId)
  if (!ids.length) return { object: 'shared_wallets' as const, wallets: [], invites: [] }
  const rows = await db
    .select()
    .from(schema.sharedWallets)
    .where(inArray(schema.sharedWallets.id, ids))
    .orderBy(desc(schema.sharedWallets.createdAt))
  const all = await db
    .select()
    .from(schema.sharedMembers)
    .where(inArray(schema.sharedMembers.sharedId, ids))
    .orderBy(schema.sharedMembers.createdAt)
  const shown = rows
    .filter((r) => r.status !== 'declined')
    .map((r) =>
      serializeShared(
        r,
        all.filter((m) => m.sharedId === r.id),
      ),
    )
  const invited = new Set(mine.filter((m) => m.status === 'invited').map((m) => m.sharedId))
  return {
    object: 'shared_wallets' as const,
    wallets: shown.filter((s) => !invited.has(s.id)),
    invites: shown.filter((s) => invited.has(s.id)),
  }
}

// ── Payments from a shared wallet ───────────────────────────────────────────────────────────

/** Bigints in a stored request travel as { $n: "…" }. */
const fromStored = (value: unknown): unknown =>
  value &&
  typeof value === 'object' &&
  '$n' in (value as object) &&
  Object.keys(value as object).length === 1
    ? BigInt((value as { $n: string }).$n)
    : Array.isArray(value)
      ? value.map(fromStored)
      : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value as object).map(([k, v]) => [k, fromStored(v)]))
        : value

/** What a stored request pays, read from its one call: Ren's dollar, to whom, how much. */
export function paymentOf(request: Record<string, unknown>): { to: Address; amount: bigint } {
  const calls = fromStored(request.calls) as { to?: Address; data?: Hex }[] | undefined
  const call = calls?.length === 1 ? calls[0] : undefined
  if (!call?.to || !call.data || !isAddressEqual(call.to, settlementToken.address))
    throw new KovaError('invalid_request', 'A shared wallet pays one transfer of Ren’s dollar.')
  if (
    !call.data.startsWith(TRANSFER_SELECTOR) &&
    !call.data.startsWith(TRANSFER_WITH_MEMO_SELECTOR)
  )
    throw new KovaError('invalid_request', 'A shared wallet pays one transfer of Ren’s dollar.')
  const { args } = decodeFunctionData({ abi: Abis.tip20, data: call.data })
  const [to, amount] = args as [Address, bigint]
  return { to: getAddress(to), amount }
}

function serializeProposal(row: ProposalRow, approvals: ApprovalRow[], threshold: number) {
  const expired = row.status === 'open' && row.expiresAt.getTime() < Date.now()
  const approved = approvals.filter((a) => a.decision === 'approve')
  return {
    object: 'shared_proposal' as const,
    id: row.id,
    account: getAddress(row.account),
    created_by: getAddress(row.createdBy),
    to: getAddress(row.recipient),
    amount: row.amount.toString(),
    note: row.note,
    status: expired
      ? 'expired'
      : (row.status as 'open' | 'sent' | 'declined' | 'expired' | 'failed'),
    tx_hash: row.txHash,
    problem: row.problem,
    expires_at: row.expiresAt.toISOString(),
    created_at: row.createdAt.toISOString(),
    request: row.request,
    threshold,
    /** Enough approvals to send: whoever gave the last one sends it. */
    ready: !expired && row.status === 'open' && approved.length >= threshold,
    answers: approvals.map((a) => ({
      member: getAddress(a.member),
      decision: a.decision as 'approve' | 'decline',
      approval: a.signature,
    })),
  }
}

async function proposalRow(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new KovaError('not_found', 'No such payment.')
  const row = await db.query.sharedProposals.findFirst({ where: eq(schema.sharedProposals.id, id) })
  if (!row || row.network !== net) throw new KovaError('not_found', 'No such payment.')
  return row
}

const approvalsOf = (id: string) =>
  db.select().from(schema.sharedApprovals).where(eq(schema.sharedApprovals.proposalId, id))

/** The member, joined with this key: the only key that approves for them in this wallet. */
function memberWithKey(members: MemberRow[], wallet: Address, signer: Address) {
  const member = members.find((m) => m.member === lower(wallet) && m.status === 'joined')
  if (!member) throw new KovaError('forbidden', 'You aren’t in this shared wallet.')
  if (!member.signer || !isAddressEqual(member.signer as Address, signer))
    throw new KovaError('forbidden', 'Approve with the device you joined this wallet with.')
  return member
}

/** Proposes a payment, with the proposer's own approval of the exact transaction. */
export async function propose(
  account: Address,
  wallet: Address,
  signer: Address,
  input: { request: Record<string, unknown>; approval: Hex; note?: string | undefined },
) {
  const { row, members } = await sharedAt(account)
  if (row.status !== 'ready') throw new KovaError('conflict', 'Not everyone has joined yet.')
  const member = memberWithKey(members, wallet, signer)
  const { to, amount } = paymentOf(input.request)
  if (amount <= 0n) throw new KovaError('invalid_request', 'Pay more than $0.00.')
  const id = uuidv7()
  await db.transaction(async (tx) => {
    await tx.insert(schema.sharedProposals).values({
      id,
      network: net,
      account: lower(account),
      createdBy: member.member,
      recipient: lower(to),
      amount,
      note: input.note?.trim().slice(0, 80) || null,
      request: input.request,
      expiresAt: new Date(Date.now() + PROPOSAL_MS),
    })
    await tx.insert(schema.sharedApprovals).values({
      id: uuidv7(),
      proposalId: id,
      member: member.member,
      signer: lower(signer),
      decision: 'approve',
      signature: input.approval,
    })
  })
  return serializeProposal(await proposalRow(id), await approvalsOf(id), row.threshold)
}

/** Approves (with the approval of the exact transaction) or declines a proposed payment. */
export async function answerProposal(
  id: string,
  wallet: Address,
  signer: Address,
  input: { decision: 'approve' | 'decline'; approval?: Hex | undefined },
) {
  const proposal = await proposalRow(id)
  const { row, members } = await sharedAt(proposal.account as Address)
  const member = memberWithKey(members, wallet, signer)
  if (proposal.status !== 'open')
    throw new KovaError('conflict', `This payment is ${proposal.status}.`)
  if (proposal.expiresAt.getTime() < Date.now())
    throw new KovaError('conflict', 'This payment ran out. Ask for it again.')
  if (input.decision === 'approve' && !input.approval)
    throw new KovaError('invalid_request', 'An approval needs your signature.')
  await db
    .insert(schema.sharedApprovals)
    .values({
      id: uuidv7(),
      proposalId: id,
      member: member.member,
      signer: lower(signer),
      decision: input.decision,
      signature: input.decision === 'approve' ? (input.approval as string) : null,
    })
    .onConflictDoNothing()
  const answers = await approvalsOf(id)
  // Enough people said no that it can never reach the threshold.
  const no = answers.filter((a) => a.decision === 'decline').length
  if (members.filter((m) => m.status === 'joined').length - no < row.threshold)
    await db
      .update(schema.sharedProposals)
      .set({ status: 'declined', updatedAt: new Date() })
      .where(and(eq(schema.sharedProposals.id, id), eq(schema.sharedProposals.status, 'open')))
  return serializeProposal(await proposalRow(id), answers, row.threshold)
}

/** The payment went: Ren reads the transaction on Tempo and marks it sent. */
export async function proposalSent(id: string, txHash: Hex) {
  const proposal = await proposalRow(id)
  const { row } = await sharedAt(proposal.account as Address)
  if (proposal.status === 'sent')
    return serializeProposal(proposal, await approvalsOf(id), row.threshold)
  const receipt = (await publicClient
    .waitForTransactionReceipt({ hash: txHash, timeout: 30_000, pollingInterval: 250 })
    .catch(() => null)) as TransactionReceipt | null
  const paid =
    receipt?.status === 'success' &&
    receipt.logs.some((log) => {
      if (!isAddressEqual(log.address, settlementToken.address)) return false
      try {
        const event = decodeEventLog({ abi: Abis.tip20, data: log.data, topics: log.topics })
        const a = event.args as { from?: Address; to?: Address; amount?: bigint }
        return (
          (event.eventName === 'Transfer' || event.eventName === 'TransferWithMemo') &&
          !!a.from &&
          !!a.to &&
          isAddressEqual(a.from, proposal.account as Address) &&
          isAddressEqual(a.to, proposal.recipient as Address) &&
          a.amount === proposal.amount
        )
      } catch {
        return false
      }
    })
  if (!paid) throw new KovaError('invalid_request', 'That transaction didn’t make this payment.')
  await db
    .update(schema.sharedProposals)
    .set({ status: 'sent', txHash, updatedAt: new Date() })
    .where(eq(schema.sharedProposals.id, id))
  return serializeProposal(await proposalRow(id), await approvalsOf(id), row.threshold)
}

/** A shared wallet as a member sees it: who's in it, and its payments. */
export async function sharedDetail(account: Address, wallet: Address) {
  const { row, members } = await sharedAt(account)
  if (!members.some((m) => m.member === lower(wallet) && m.status === 'joined'))
    throw new KovaError('forbidden', 'You aren’t in this shared wallet.')
  const proposals = await db
    .select()
    .from(schema.sharedProposals)
    .where(eq(schema.sharedProposals.account, lower(account)))
    .orderBy(desc(schema.sharedProposals.createdAt))
    .limit(30)
  const answers = proposals.length
    ? await db
        .select()
        .from(schema.sharedApprovals)
        .where(
          inArray(
            schema.sharedApprovals.proposalId,
            proposals.map((p) => p.id),
          ),
        )
    : []
  return {
    ...serializeShared(row, members),
    proposals: proposals.map((p) =>
      serializeProposal(
        p,
        answers.filter((a) => a.proposalId === p.id),
        row.threshold,
      ),
    ),
  }
}
