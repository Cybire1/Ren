import { getToken, type NetworkId } from '@kova/tempo'
import { type Address, type Hex, keccak256, type LocalAccount, recoverPublicKey, toHex } from 'viem'
import { Account, AccountConfig, Actions, PublicKey } from 'viem/tempo'
import type { WalletAccountView } from './account'
import { relayedClient } from './chain-tempo'
import { signed } from './signed'

/**
 * This device's key as a Tempo signer. The wallet's in-memory key is a plain viem account, which
 * would sign a shared payment as a transaction of its own; as a Tempo signer, it gives the owner
 * approval Tempo counts toward the threshold. Its public key comes from a signature it makes in
 * memory, so no prompt.
 */
async function asTempoSigner(key: LocalAccount) {
  const sign = key.sign
  if (!sign) throw new Error('This key can’t approve here.')
  const probe = keccak256(toHex('ren:shared:public-key'))
  const publicKey = await recoverPublicKey({ hash: probe, signature: await sign({ hash: probe }) })
  return Account.from({
    keyType: 'secp256k1',
    publicKey: PublicKey.fromHex(publicKey),
    sign: ({ hash }: { hash: Hex }) => sign({ hash }),
  } as never)
}

/**
 * Shared wallets (Tempo T14; the API's services/shared.ts): one address several people control,
 * such as any two of three, and Tempo refuses a payment without enough approvals.
 *
 * A payment is prepared once, as the exact Tempo transaction, by whoever proposes it, through Ren's
 * relay (which pays the fee; its fee signature lasts an hour). Each person approves that same
 * transaction on their own device; whoever gives the approval that reaches the threshold sends it.
 */

export interface SharedMember {
  wallet: Address
  name: string
  status: 'invited' | 'joined' | 'declined'
  signer: Address | null
  /** Came in through a link, rather than invited by address. */
  by_link: boolean
}

/** A place offered by link, named for who it's for. Never the link itself. */
export interface SharedSeat {
  id: string
  name: string
  taken: boolean
  taken_by: Address | null
}

export interface SharedWallet {
  id: string
  name: string
  threshold: number
  status: 'inviting' | 'ready' | 'declined'
  address: Address | null
  created_by: Address
  created_at: string
  members: SharedMember[]
  seats: SharedSeat[]
  /** Everyone's in, some by link: the maker checks who took the links, then makes it. */
  waiting_for_maker: boolean
}

/** A seat's link, for its maker to send: shown when it's made, and again only to the maker. */
export interface SharedLink {
  id: string
  name: string
  code: string
}

/** What a link shows whoever opens it, before they take its place. */
export interface SharedInvitePreview {
  seat: { name: string; taken: boolean }
  shared: {
    name: string
    threshold: number
    status: SharedWallet['status']
    created_by: Address
    people: number
    members: { wallet: Address; name: string; status: SharedMember['status'] }[]
    /** The other seats still waiting for their links to be opened, by name. */
    waiting: string[]
  }
}

/** The link someone opens to take a seat: on this site, where their passkey approves. */
export const inviteUrl = (code: string) =>
  `${typeof window === 'undefined' ? '' : window.location.origin}/wallet/shared/join/${code}`

export interface SharedProposal {
  id: string
  account: Address
  created_by: Address
  to: Address
  amount: string
  note: string | null
  status: 'open' | 'sent' | 'declined' | 'expired' | 'failed'
  tx_hash: string | null
  expires_at: string
  created_at: string
  request: Record<string, unknown>
  threshold: number
  ready: boolean
  answers: { member: Address; decision: 'approve' | 'decline'; approval: Hex | null }[]
}

export type SharedDetail = SharedWallet & { proposals: SharedProposal[] }

type Sign = (message: string) => Promise<Hex>

async function read<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null
  if (!response.ok || !body) throw new Error(body?.error ?? 'Ren didn’t answer. Try again.')
  return body
}
/** A read of the wallet's own, with its sign-in token (useKeys().token). */
const get = <T>(path: string, token: string) =>
  fetch(path, { cache: 'no-store', headers: { authorization: `Bearer ${token}` } }).then(read<T>)
const post = <T>(path: string, body: unknown) =>
  fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then(read<T>)

export const sharedOf = (wallet: Address, token: string) =>
  get<{ wallets: SharedWallet[]; invites: SharedWallet[] }>(`/api/wallet/${wallet}/shared`, token)

export const sharedDetail = (wallet: Address, account: Address, token: string) =>
  get<SharedDetail>(`/api/wallet/${wallet}/shared/${account}`, token)

export async function makeShared(
  wallet: Address,
  sign: Sign,
  input: {
    name: string
    yourName: string
    threshold: number
    members: { wallet: Address; name: string }[]
    /** People without a Ren address yet: each gets a link to join with. */
    links: { name: string }[]
  },
) {
  return post<SharedWallet & { links: SharedLink[] }>(`/api/wallet/${wallet}/shared`, {
    name: input.name,
    your_name: input.yourName,
    threshold: input.threshold,
    members: input.members,
    links: input.links,
    ...(await signed(wallet, sign, 'shared-create', input.name.trim())),
  })
}

/** The maker's links nobody has taken yet, to send again. */
export async function sharedLinks(wallet: Address, sign: Sign, id: string) {
  return post<{ links: SharedLink[] }>(`/api/wallet/${wallet}/shared/${id}/links`, {
    ...(await signed(wallet, sign, 'shared-links', id)),
  }).then((r) => r.links)
}

/** The maker checked who took the links: the wallet is made. */
export async function confirmShared(wallet: Address, sign: Sign, id: string) {
  return post<SharedWallet>(`/api/wallet/${wallet}/shared/${id}/confirm`, {
    ...(await signed(wallet, sign, 'shared-confirm', id)),
  })
}

/** A new link for a seat: whoever took it leaves, and the old link stops working. */
export async function reopenSeat(wallet: Address, sign: Sign, id: string, seat: string) {
  return post<SharedWallet & { link: SharedLink }>(
    `/api/wallet/${wallet}/shared/${id}/seats/${seat}/reopen`,
    { ...(await signed(wallet, sign, 'shared-seat-reopen', seat)) },
  )
}

/** One seat fewer: its link stops working, and whoever took it leaves. */
export async function dropSeat(wallet: Address, sign: Sign, id: string, seat: string) {
  return post<SharedWallet>(`/api/wallet/${wallet}/shared/${id}/seats/${seat}/drop`, {
    ...(await signed(wallet, sign, 'shared-seat-drop', seat)),
  })
}

/** What a link offers. Anyone with it can read this; nothing in it approves anything. */
export const invitePreview = (code: string) =>
  fetch(`/api/shared-invites/${encodeURIComponent(code)}`, { cache: 'no-store' }).then(
    read<SharedInvitePreview>,
  )

/** Takes a link's seat, with this wallet's own key and name. */
export async function claimInvite(wallet: Address, sign: Sign, code: string, name?: string) {
  return post<SharedWallet>(`/api/wallet/${wallet}/shared/invites/${code}/claim`, {
    ...(name ? { name } : {}),
    ...(await signed(wallet, sign, 'shared-claim', code)),
  })
}

/** Joins (with your own name, so the others see it) or declines an invite. */
export async function answerInvite(
  wallet: Address,
  sign: Sign,
  id: string,
  decision: 'join' | 'decline',
  name?: string,
) {
  return post<SharedWallet>(`/api/wallet/${wallet}/shared/${id}/${decision}`, {
    ...(name ? { name } : {}),
    ...(await signed(wallet, sign, `shared-${decision}`, id)),
  })
}

/** Bigints travel to Ren and back as { $n: "…" }; the account object stays on this device. */
const toStored = (v: unknown): unknown =>
  typeof v === 'bigint'
    ? { $n: v.toString() }
    : Array.isArray(v)
      ? v.map(toStored)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v as object)
              .filter(([k, x]) => k !== 'account' && typeof x !== 'function')
              .map(([k, x]) => [k, toStored(x)]),
          )
        : v
const fromStored = (v: unknown): unknown =>
  v && typeof v === 'object' && '$n' in (v as object) && Object.keys(v as object).length === 1
    ? BigInt((v as { $n: string }).$n)
    : Array.isArray(v)
      ? v.map(fromStored)
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, fromStored(x)]))
        : v

/** The shared wallet as Tempo sees it, with no keys attached: what's prepared and sent from. */
function sharedAccount(view: WalletAccountView): LocalAccount {
  if (!view.config) throw new Error('This shared wallet isn’t ready yet.')
  const config = AccountConfig.fromRpc(view.config)
  return Account.fromConfig(
    config.version === 0n
      ? {
          address: 'infer',
          owners: config.owners.map(({ owner, weight }) => ({ owner, weight: Number(weight) })),
          threshold: Number(config.threshold),
          salt: config.salt,
        }
      : ({ ...config, address: view.address } as never),
  ) as unknown as LocalAccount
}

/**
 * Proposes paying `amount` to `to` from the shared wallet: the transaction prepared once through
 * Ren's relay, on its own nonce lane so other payments can't spoil it, and approved by this device.
 */
export async function proposeShared(input: {
  network: NetworkId
  wallet: Address
  sign: Sign
  key: LocalAccount
  view: WalletAccountView
  to: Address
  amount: bigint
  note?: string
}) {
  const shared = sharedAccount(input.view)
  const client = relayedClient(input.network, shared)
  const request = await client.prepareTransactionRequest({
    account: shared,
    calls: [
      Actions.token.transfer.call({
        token: getToken(input.network).address,
        to: input.to,
        amount: input.amount,
      }),
    ],
    feePayer: true,
    nonceKey: BigInt(keccak256(toHex(`${input.view.address}:${crypto.randomUUID()}`))) >> 8n,
  } as never)
  const approval = await client.signTransaction({
    ...(request as object),
    account: await asTempoSigner(input.key),
  } as never)
  return post<SharedProposal>(
    `/api/wallet/${input.wallet}/shared/${input.view.address}/proposals`,
    {
      request: toStored(request),
      approval,
      ...(input.note ? { note: input.note } : {}),
      ...(await signed(
        input.wallet,
        input.sign,
        'shared-propose',
        input.view.address.toLowerCase(),
      )),
    },
  )
}

/**
 * Answers a proposed payment. An approval signs the exact stored transaction with this device's
 * key; if it brings the approvals to the threshold, this device sends it and tells Ren.
 */
export async function answerShared(input: {
  network: NetworkId
  wallet: Address
  sign: Sign
  key: LocalAccount
  view: WalletAccountView
  proposal: SharedProposal
  decision: 'approve' | 'decline'
}): Promise<SharedProposal> {
  const shared = sharedAccount(input.view)
  const client = relayedClient(input.network, shared)
  const request = fromStored(input.proposal.request) as object
  const approval =
    input.decision === 'approve'
      ? await client.signTransaction({
          ...request,
          account: await asTempoSigner(input.key),
        } as never)
      : undefined
  const answered = await post<SharedProposal>(
    `/api/wallet/${input.wallet}/proposals/${input.proposal.id}/${input.decision}`,
    {
      ...(approval ? { approval } : {}),
      ...(await signed(input.wallet, input.sign, `shared-${input.decision}`, input.proposal.id)),
    },
  )
  if (!answered.ready) return answered
  return sendShared(input.network, input.view, answered)
}

/** Sends a payment that has its approvals, and has Ren read it on Tempo. */
export async function sendShared(
  network: NetworkId,
  view: WalletAccountView,
  proposal: SharedProposal,
): Promise<SharedProposal> {
  const shared = sharedAccount(view)
  const signatures = proposal.answers
    .filter((a) => a.decision === 'approve' && a.approval)
    .map((a) => a.approval as Hex)
    .slice(0, proposal.threshold)
  const receipt = await relayedClient(network, shared).sendTransactionSync({
    ...(fromStored(proposal.request) as object),
    account: shared,
    signatures,
  } as never)
  if (receipt.status !== 'success') throw new Error('Tempo didn’t take the payment.')
  return post<SharedProposal>(`/api/proposals/${proposal.id}/sent`, {
    tx_hash: receipt.transactionHash,
  })
}
