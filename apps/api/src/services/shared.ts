import { randomBytes } from 'node:crypto'
import { schema, uuidv7 } from '@kova/db'
import { TRANSFER_SELECTOR, TRANSFER_WITH_MEMO_SELECTOR } from '@kova/tempo'
import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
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
import { db, isUniqueViolation } from '../db.js'
import { KovaError } from '../errors.js'

/**
 * Shared wallets (Tempo T14 configurable accounts): one address several people control, with a
 * threshold, such as any two of three. Tempo itself refuses a payment without enough approvals.
 *
 * 1. Someone makes one: a name, a threshold, the people in it. They're in it with their own key.
 * 2. Each person invited joins with their own Ren key (or declines). Someone whose address the
 *    maker doesn't have gets a link instead: a seat that whoever opens it in their Ren wallet takes
 *    once, with their own key. Once everyone has joined (and, with links, once the maker has
 *    checked who took the seats), its address is known (Tempo derives it from the keys, threshold
 *    and salt) and it can receive at once.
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
type InviteRow = typeof schema.sharedInvites.$inferSelect

async function invitesOf(sharedId: string) {
  return db
    .select()
    .from(schema.sharedInvites)
    .where(eq(schema.sharedInvites.sharedId, sharedId))
    .orderBy(schema.sharedInvites.createdAt)
}

/** Every seat taken and everyone joined, but someone came by link: the maker checks, then makes it. */
function waitingForMaker(row: SharedRow, members: MemberRow[], invites: InviteRow[]) {
  return (
    row.status === 'inviting' &&
    invites.length > 0 &&
    invites.every((i) => i.claimedBy) &&
    members.every((m) => m.status === 'joined')
  )
}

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

function serializeShared(row: SharedRow, members: MemberRow[], invites: InviteRow[] = []) {
  const byLink = new Set(invites.map((i) => i.claimedBy).filter(Boolean))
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
      by_link: byLink.has(m.member),
    })),
    /** Seats offered by link: who each was for, and whether it's taken. Never the link itself. */
    seats: invites.map((i) => ({
      id: i.id,
      name: i.name,
      taken: Boolean(i.claimedBy),
      /** Who took it, for the maker to check before the wallet is made. */
      taken_by: i.claimedBy ? getAddress(i.claimedBy) : null,
    })),
    /** Everyone's in, some by link: the maker checks who joined, then makes it. */
    waiting_for_maker: waitingForMaker(row, members, invites),
  }
}

export async function sharedById(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const row = await db.query.sharedWallets.findFirst({ where: eq(schema.sharedWallets.id, id) })
  return row ? serializeShared(row, await membersOf(row.id), await invitesOf(row.id)) : null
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
    /** People invited by link, by the name the maker gives them. */
    links?: { name: string }[]
  },
) {
  requireTempo()
  const name = input.name.trim().slice(0, 40)
  if (!name) throw new KovaError('invalid_request', 'Give the shared wallet a name.')
  const others = input.members.filter((m) => isAddress(m.wallet))
  const links = (input.links ?? []).map((l) => ({ name: l.name.trim().slice(0, 40) }))
  if (links.some((l) => !l.name))
    throw new KovaError('invalid_request', 'Name each person you invite by link.')
  const wallets = new Set(others.map((m) => lower(m.wallet)))
  if (wallets.has(lower(creator)))
    throw new KovaError('invalid_request', 'You’re in it already. Add the others.')
  if (wallets.size !== others.length)
    throw new KovaError('invalid_request', 'Each person can be in it once.')
  if (others.length + links.length < 1)
    throw new KovaError('invalid_request', 'Add at least one other person.')
  const total = others.length + links.length + 1
  if (total > MAX_SHARED_MEMBERS)
    throw new KovaError(
      'invalid_request',
      `A shared wallet has ${MAX_SHARED_MEMBERS} people at most.`,
    )
  if (!Number.isInteger(input.threshold) || input.threshold < 1 || input.threshold > total)
    throw new KovaError('invalid_request', `Pick how many approve: 1 to ${total}.`)

  const id = uuidv7()
  const seats = links.map((l) => ({
    id: uuidv7(),
    sharedId: id,
    network: net,
    name: l.name,
    code: randomBytes(18).toString('base64url'),
  }))
  await db.transaction(async (tx) => {
    if (seats.length) await tx.insert(schema.sharedInvites).values(seats)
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
  const made = (await sharedById(id)) as NonNullable<Awaited<ReturnType<typeof sharedById>>>
  // The links themselves, for the maker to send: shown here, and again only to the maker.
  return { ...made, links: seats.map((s) => ({ id: s.id, name: s.name, code: s.code })) }
}

/** The links of the seats nobody has taken yet, for the maker to send again. */
export async function linksFor(id: string, wallet: Address) {
  requireTempo()
  const row = await db.query.sharedWallets.findFirst({ where: eq(schema.sharedWallets.id, id) })
  if (!row || row.network !== net) throw new KovaError('not_found', 'No such shared wallet.')
  if (row.createdBy !== lower(wallet))
    throw new KovaError('forbidden', 'Only the person who made it can send its links.')
  const invites = await invitesOf(id)
  return {
    object: 'list' as const,
    links: invites
      .filter((i) => !i.claimedBy)
      .map((i) => ({ id: i.id, name: i.name, code: i.code })),
  }
}

/** Whether someone else in this shared wallet already joined with this key. */
function keyTaken(members: MemberRow[], signer: Address, except?: Address) {
  return members.some(
    (m) =>
      m.signer === lower(signer) &&
      m.status === 'joined' &&
      (!except || m.member !== lower(except)),
  )
}

const KEY_TAKEN =
  'Someone in this shared wallet already approves with this key. Join from your own Ren wallet.'

/** What a link offers, before anyone takes it: the wallet, who's in it, and the seat. */
/**
 * What a link shows whoever opens it: the wallet's name, its threshold and the people in it, by
 * name. Not the keys they approve with, nor who took the other seats.
 */
export async function invitePreview(code: string) {
  const { seat, shared } = await inviteByCode(code)
  return {
    object: 'shared_invite' as const,
    seat: { name: seat.name, taken: seat.taken },
    shared: {
      name: shared.name,
      threshold: shared.threshold,
      status: shared.status,
      created_by: shared.created_by,
      people: shared.members.length + shared.seats.filter((x) => !x.taken).length,
      members: shared.members.map((m) => ({ wallet: m.wallet, name: m.name, status: m.status })),
      /** The other seats still waiting for their links to be opened, by name. */
      waiting: shared.seats.filter((x) => !x.taken && x.id !== seat.id).map((x) => x.name),
    },
  }
}

export async function inviteByCode(code: string) {
  requireTempo()
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(code)) throw new KovaError('not_found', 'No such invite.')
  const invite = await db.query.sharedInvites.findFirst({
    where: and(eq(schema.sharedInvites.code, code), eq(schema.sharedInvites.network, net)),
  })
  if (!invite) throw new KovaError('not_found', 'No such invite.')
  const shared = await sharedById(invite.sharedId)
  if (!shared) throw new KovaError('not_found', 'No such invite.')
  return {
    object: 'shared_invite' as const,
    seat: { id: invite.id, name: invite.name, taken: Boolean(invite.claimedBy) },
    taken_by: invite.claimedBy ? getAddress(invite.claimedBy) : null,
    shared,
  }
}

/**
 * Takes a seat offered by link, once: this wallet joins with this key, under its own name or the
 * one the maker wrote. The maker then checks who joined before the wallet is made.
 */
export async function claimInvite(code: string, wallet: Address, signer: Address, name?: string) {
  requireTempo()
  const { seat, shared } = await inviteByCode(code)
  if (shared.status !== 'inviting')
    throw new KovaError('conflict', 'This shared wallet is made already.')
  if (seat.taken) throw new KovaError('conflict', 'Someone took this seat already.')
  if (shared.members.some((m) => lower(m.wallet) === lower(wallet)))
    throw new KovaError('conflict', 'You’re in this shared wallet already.')
  if (keyTaken(await membersOf(shared.id), signer)) throw new KovaError('conflict', KEY_TAKEN)
  try {
    await db.transaction(async (tx) => {
      const [taken] = await tx
        .update(schema.sharedInvites)
        .set({ claimedBy: lower(wallet), claimedAt: new Date() })
        .where(and(eq(schema.sharedInvites.id, seat.id), isNull(schema.sharedInvites.claimedBy)))
        .returning()
      if (!taken) throw new KovaError('conflict', 'Someone took this seat already.')
      await tx.insert(schema.sharedMembers).values({
        id: uuidv7(),
        sharedId: shared.id,
        network: net,
        member: lower(wallet),
        name: name?.trim().slice(0, 40) || seat.name,
        signer: lower(signer),
        status: 'joined',
      })
    })
  } catch (error) {
    // The same wallet taking two seats at once: the second finds itself a member already.
    if (isUniqueViolation(error))
      throw new KovaError('conflict', 'You’re in this shared wallet already.')
    throw error
  }
  return (await sharedById(shared.id)) as NonNullable<Awaited<ReturnType<typeof sharedById>>>
}

/** The maker's own shared wallet, still waiting for people: the only one whose seats change. */
async function makersInviting(id: string, wallet: Address) {
  const row = await db.query.sharedWallets.findFirst({ where: eq(schema.sharedWallets.id, id) })
  if (!row || row.network !== net) throw new KovaError('not_found', 'No such shared wallet.')
  if (row.createdBy !== lower(wallet))
    throw new KovaError('forbidden', 'Only the person who made it can change its seats.')
  if (row.status !== 'inviting')
    throw new KovaError('conflict', 'This shared wallet is made already.')
  return row
}

async function seatOf(id: string, seatId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(seatId)) throw new KovaError('not_found', 'No such seat.')
  const seat = await db.query.sharedInvites.findFirst({
    where: and(eq(schema.sharedInvites.id, seatId), eq(schema.sharedInvites.sharedId, id)),
  })
  if (!seat) throw new KovaError('not_found', 'No such seat.')
  return seat
}

/**
 * The maker gives a seat a new link: whoever took it leaves the wallet, and the old link stops
 * working. For a link that went to the wrong person, or a seat someone took who shouldn't have.
 */
export async function reopenSeat(id: string, seatId: string, wallet: Address) {
  requireTempo()
  await makersInviting(id, wallet)
  const seat = await seatOf(id, seatId)
  const code = randomBytes(18).toString('base64url')
  await db.transaction(async (tx) => {
    if (seat.claimedBy)
      await tx
        .delete(schema.sharedMembers)
        .where(
          and(
            eq(schema.sharedMembers.sharedId, id),
            eq(schema.sharedMembers.member, seat.claimedBy),
          ),
        )
    await tx
      .update(schema.sharedInvites)
      .set({ code, claimedBy: null, claimedAt: null })
      .where(eq(schema.sharedInvites.id, seat.id))
  })
  const shared = (await sharedById(id)) as NonNullable<Awaited<ReturnType<typeof sharedById>>>
  return { ...shared, link: { id: seat.id, name: seat.name, code } }
}

/**
 * The maker takes a seat away: its link stops working, and whoever took it leaves. The wallet then
 * has one person fewer, so it still needs enough people for its threshold.
 */
export async function dropSeat(id: string, seatId: string, wallet: Address) {
  requireTempo()
  const row = await makersInviting(id, wallet)
  const seat = await seatOf(id, seatId)
  const [members, invites] = await Promise.all([membersOf(id), invitesOf(id)])
  const unclaimed = invites.filter((i) => !i.claimedBy).length
  const after = members.length + unclaimed - 1
  if (after < 2) throw new KovaError('conflict', 'A shared wallet needs someone else in it.')
  if (after < row.threshold)
    throw new KovaError(
      'conflict',
      `It needs ${row.threshold} approvals, so it can’t have fewer than ${row.threshold} people.`,
    )
  await db.transaction(async (tx) => {
    if (seat.claimedBy)
      await tx
        .delete(schema.sharedMembers)
        .where(
          and(
            eq(schema.sharedMembers.sharedId, id),
            eq(schema.sharedMembers.member, seat.claimedBy),
          ),
        )
    await tx.delete(schema.sharedInvites).where(eq(schema.sharedInvites.id, seat.id))
  })
  // With no seats by link left and everyone in, the wallet is made; seats still taken by link wait
  // for the maker to check who took them.
  await finishIfEveryoneJoined(id)
  return (await sharedById(id)) as NonNullable<Awaited<ReturnType<typeof sharedById>>>
}

/** The maker has checked who took the seats: the wallet is made. */
export async function confirmShared(id: string, wallet: Address) {
  requireTempo()
  const row = await db.query.sharedWallets.findFirst({ where: eq(schema.sharedWallets.id, id) })
  if (!row || row.network !== net) throw new KovaError('not_found', 'No such shared wallet.')
  if (row.createdBy !== lower(wallet))
    throw new KovaError('forbidden', 'Only the person who made it can make it.')
  if (!waitingForMaker(row, await membersOf(id), await invitesOf(id)))
    throw new KovaError('conflict', 'Not everyone has joined yet.')
  await finishIfEveryoneJoined(id, true)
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
  const members = await membersOf(id)
  const before = members.find((m) => m.member === lower(wallet))
  if (decision === 'join' && keyTaken(members, signer, wallet))
    throw new KovaError('conflict', KEY_TAKEN)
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

/**
 * Everyone's in: the configuration, and the address Tempo derives from it. With seats offered by
 * link, only once they're all taken and the maker has checked who took them (`confirmed`).
 */
async function finishIfEveryoneJoined(id: string, confirmed = false) {
  const row = await db.query.sharedWallets.findFirst({ where: eq(schema.sharedWallets.id, id) })
  const members = await membersOf(id)
  if (!row || row.status !== 'inviting' || members.some((m) => m.status !== 'joined')) return
  const invites = await invitesOf(id)
  if (invites.length && (!confirmed || invites.some((i) => !i.claimedBy))) return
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
  const [all, seats] = await Promise.all([
    db
      .select()
      .from(schema.sharedMembers)
      .where(inArray(schema.sharedMembers.sharedId, ids))
      .orderBy(schema.sharedMembers.createdAt),
    db
      .select()
      .from(schema.sharedInvites)
      .where(inArray(schema.sharedInvites.sharedId, ids))
      .orderBy(schema.sharedInvites.createdAt),
  ])
  const shown = rows
    .filter((r) => r.status !== 'declined')
    .map((r) =>
      serializeShared(
        r,
        all.filter((m) => m.sharedId === r.id),
        seats.filter((i) => i.sharedId === r.id),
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
    ...serializeShared(row, members, await invitesOf(row.id)),
    proposals: proposals.map((p) =>
      serializeProposal(
        p,
        answers.filter((a) => a.proposalId === p.id),
        row.threshold,
      ),
    ),
  }
}
