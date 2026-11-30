import { schema, uuidv7 } from '@kova/db'
import { and, eq, inArray } from 'drizzle-orm'
import { Address as OxAddress, PublicKey } from 'ox'
import {
  type Address,
  decodeEventLog,
  getAddress,
  type Hex,
  isAddressEqual,
  recoverMessageAddress,
  type TransactionReceipt,
} from 'viem'
import { Abis, AccountConfig, Actions, Addresses } from 'viem/tempo'
import { onTempo, publicClient } from '../chain.js'
import { config } from '../config.js'
import { db } from '../db.js'
import { KovaError } from '../errors.js'

/**
 * Wallets with more than one key: Tempo T14 configurable accounts.
 *
 * - **A backup.** A person's wallet upgrades in place, at the same address with the same balance
 *   and keys: its own key and a backup passkey, either of which approves alone. If the phone is
 *   lost, the backup puts a new phone's key in its place, and the lost key can't approve again.
 * - **Shared wallets.** Several people's keys and a threshold, such as any two of three.
 *
 * Tempo stores only a hash of each configuration, and every approval has to carry the whole
 * configuration, so Ren keeps it. Ren never takes a configuration from the app: it reads it from the
 * transaction's own event on Tempo (`AccountUpgraded`, `ConfigurableAccountConfigUpdated`) and saves
 * it only once it matches the hash Tempo holds now.
 *
 * Ren's own sign-ins and approvals (moneyActionMessage, the keys sign-in, backups) are signed with a
 * signer's key, so `signsFor` decides whose signatures speak for a wallet: its own key while it has
 * one, then only its current signers. A lost phone's key stops working for Ren the moment the
 * recovery lands, just as it does on Tempo.
 */

const net = config.KOVA_NETWORK
const lower = (address: string) => address.toLowerCase()

type AccountRow = typeof schema.walletAccounts.$inferSelect
type SignerRow = typeof schema.walletSigners.$inferSelect

export async function accountRecord(
  address: Address,
): Promise<{ row: AccountRow; signers: SignerRow[] } | null> {
  const row = await db.query.walletAccounts.findFirst({
    where: and(
      eq(schema.walletAccounts.address, lower(address)),
      eq(schema.walletAccounts.network, net),
    ),
  })
  if (!row) return null
  const signers = await db
    .select()
    .from(schema.walletSigners)
    .where(
      and(eq(schema.walletSigners.account, row.address), eq(schema.walletSigners.network, net)),
    )
  return { row, signers }
}

/** The configuration Tempo checks every approval against, as Ren keeps it. */
export function configOf(row: AccountRow, signers: SignerRow[]): AccountConfig.Config {
  return AccountConfig.from({
    salt: row.salt as Hex,
    version: row.version,
    threshold: row.threshold,
    owners: signers.map((s) => ({ owner: getAddress(s.signer), weight: s.weight })),
  })
}

/**
 * Whether a signature by `signer` speaks for `wallet` at Ren: the wallet's own key while it has only
 * that, and after an upgrade, any of its current signers that is a key (passkeys sign Tempo
 * transactions, not Ren's messages).
 */
export async function signsFor(wallet: Address, signer: Address | null): Promise<boolean> {
  if (!signer) return false
  const record = await accountRecord(wallet)
  if (!record) return isAddressEqual(signer, wallet)
  return record.signers.some((s) => s.kind === 'key' && isAddressEqual(s.signer as Address, signer))
}

/** Recovers who signed `message`, and whether they speak for `wallet` (`signsFor`). */
export async function walletSigned(wallet: Address, message: string, signature: Hex) {
  const signer = await recoverMessageAddress({ message, signature }).catch(() => null)
  return signsFor(wallet, signer)
}

/** A passkey's address on Tempo, from its public key: `last20(keccak256(x ‖ y))`. */
export function passkeyAddress(publicKey: Hex): Address {
  return OxAddress.fromPublicKey(PublicKey.fromHex(publicKey)) as Address
}

/**
 * Keeps a backup passkey's public key the moment WebAuthn hands it over, before the wallet's upgrade
 * or recovery lands: WebAuthn gives the public key only once, and it's needed to sign with the
 * passkey and to find the wallet with it later.
 */
export async function keepPasskey(
  account: Address,
  input: { credentialId: string; publicKey: Hex; label: string },
) {
  if (!onTempo) throw new KovaError('conflict', 'Backups need Tempo.')
  const signer = passkeyAddress(input.publicKey)
  await db
    .insert(schema.pendingPasskeys)
    .values({
      id: uuidv7(),
      network: net,
      account: lower(account),
      signer: lower(signer),
      credentialId: input.credentialId,
      publicKey: input.publicKey,
      label: input.label.trim().slice(0, 40) || 'Backup passkey',
    })
    .onConflictDoNothing()
  return { signer }
}

/** The configuration a transaction set for `account`, read from its event. */
function configFromReceipt(receipt: TransactionReceipt, account: Address): AccountConfig.Config {
  let found: AccountConfig.Config | null = null
  for (const log of receipt.logs) {
    if (!isAddressEqual(log.address, Addresses.configurableAccount)) continue
    try {
      const event = decodeEventLog({
        abi: Abis.configurableAccount,
        data: log.data,
        topics: log.topics,
      })
      const args = event.args as {
        account: Address
        salt: Hex
        threshold: number
        owners: readonly { owner: Address; weight: number }[]
        version?: bigint
      }
      if (!isAddressEqual(args.account, account)) continue
      if (event.eventName === 'AccountUpgraded')
        found = AccountConfig.from({
          salt: args.salt,
          version: 1n,
          threshold: args.threshold,
          owners: args.owners,
        })
      else if (event.eventName === 'ConfigurableAccountConfigUpdated')
        found = AccountConfig.from({
          salt: args.salt,
          version: args.version ?? 0n,
          threshold: args.threshold,
          owners: args.owners,
        })
    } catch {
      // Another event.
    }
  }
  if (!found) throw new KovaError('invalid_request', 'That transaction didn’t change this wallet.')
  return found
}

/**
 * Saves what a transaction made of `account` (an upgrade, a recovery, a change of signers), read
 * from Tempo: the configuration from the transaction's event, and only if it's the one Tempo holds
 * now. Signers Ren already knows keep their names; a backup passkey kept earlier becomes a passkey
 * signer; any other key is named by `labels`, as the device that made it describes itself.
 */
export async function syncAccount(
  account: Address,
  input: { txHash: Hex; labels?: Record<string, string>; kind?: 'personal' | 'shared' },
) {
  const receipt = (await publicClient
    .waitForTransactionReceipt({ hash: input.txHash, timeout: 30_000, pollingInterval: 250 })
    .catch(() => null)) as TransactionReceipt | null
  if (receipt?.status !== 'success')
    throw new KovaError('invalid_request', 'Tempo doesn’t have that change yet. Try again.')
  const next = configFromReceipt(receipt, account)
  const stored = await Actions.accounts.getConfigCommitment(publicClient as never, { account })
  if (stored !== AccountConfig.getCommitment(next))
    throw new KovaError('conflict', 'This wallet changed again since. Open it again.')

  const owners = next.owners.map((o) => lower(o.owner))
  const before = await accountRecord(account)
  if (before && before.row.version >= next.version) return serializeAccount(account)
  const known = new Map((before?.signers ?? []).map((s) => [s.signer, s]))
  const pending = new Map(
    (
      await db
        .select()
        .from(schema.pendingPasskeys)
        .where(
          and(
            eq(schema.pendingPasskeys.network, net),
            inArray(schema.pendingPasskeys.signer, owners),
          ),
        )
    ).map((p) => [p.signer, p]),
  )

  await db.transaction(async (tx) => {
    const values = {
      salt: next.salt,
      version: next.version,
      threshold: Number(next.threshold),
      txHash: input.txHash,
      updatedAt: new Date(),
    }
    if (before)
      await tx
        .update(schema.walletAccounts)
        .set(values)
        .where(eq(schema.walletAccounts.id, before.row.id))
    else
      await tx.insert(schema.walletAccounts).values({
        id: uuidv7(),
        network: net,
        address: lower(account),
        kind: input.kind ?? 'personal',
        ...values,
      })
    await tx
      .delete(schema.walletSigners)
      .where(
        and(
          eq(schema.walletSigners.account, lower(account)),
          eq(schema.walletSigners.network, net),
        ),
      )
    for (const owner of next.owners) {
      const signer = lower(owner.owner)
      const old = known.get(signer)
      const passkey = pending.get(signer)
      await tx.insert(schema.walletSigners).values({
        id: uuidv7(),
        network: net,
        account: lower(account),
        signer,
        weight: Number(owner.weight),
        kind: old?.kind ?? (passkey ? 'passkey' : 'key'),
        label:
          old?.label ??
          passkey?.label ??
          input.labels?.[signer]?.trim().slice(0, 40) ??
          (signer === lower(account) ? 'Your Ren passkey' : 'A Ren key'),
        member: old?.member ?? null,
        credentialId: old?.credentialId ?? passkey?.credentialId ?? null,
        publicKey: old?.publicKey ?? passkey?.publicKey ?? null,
      })
    }
  })
  return serializeAccount(account)
}

/** A wallet as its devices need it: single-key, or its configuration and who its signers are. */
export async function serializeAccount(address: Address) {
  const record = await accountRecord(address)
  if (!record)
    return {
      object: 'wallet_account' as const,
      address: getAddress(address),
      kind: 'single' as const,
      config: null,
      threshold: 1,
      signers: [],
    }
  const config = configOf(record.row, record.signers)
  return {
    object: 'wallet_account' as const,
    address: getAddress(address),
    kind: record.row.kind as 'personal' | 'shared',
    name: record.row.name,
    config: AccountConfig.toRpc(config),
    threshold: record.row.threshold,
    version: record.row.version.toString(),
    tx_hash: record.row.txHash,
    signers: record.signers
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((s) => ({
        address: getAddress(s.signer),
        kind: s.kind as 'key' | 'passkey',
        label: s.label,
        weight: s.weight,
        member: s.member ? getAddress(s.member) : null,
        credential_id: s.credentialId,
        public_key: s.publicKey,
        added_at: s.createdAt.toISOString(),
      })),
  }
}

/** The wallets a key signs for: how a device opens a wallet whose address isn't its own key's. */
export async function accountsOfSigner(signer: Address) {
  const rows = await db
    .select({ account: schema.walletSigners.account })
    .from(schema.walletSigners)
    .where(
      and(eq(schema.walletSigners.signer, lower(signer)), eq(schema.walletSigners.network, net)),
    )
  return Promise.all(rows.map((r) => serializeAccount(getAddress(r.account))))
}

/** Recovering with a backup passkey: the wallet it signs for, and what it needs to sign again. */
export async function recoveryFor(credentialId: string) {
  const row = await db.query.walletSigners.findFirst({
    where: and(
      eq(schema.walletSigners.credentialId, credentialId),
      eq(schema.walletSigners.network, net),
    ),
  })
  if (!row) throw new KovaError('not_found', 'That passkey isn’t a backup for any Ren wallet here.')
  return {
    object: 'recovery' as const,
    passkey: {
      address: getAddress(row.signer),
      credential_id: row.credentialId,
      public_key: row.publicKey,
      label: row.label,
    },
    account: await serializeAccount(getAddress(row.account)),
  }
}

/** The key that signed `message`, if it speaks for `wallet` (`signsFor`); otherwise null. */
export async function walletSigner(
  wallet: Address,
  message: string,
  signature: Hex,
): Promise<Address | null> {
  const signer = await recoverMessageAddress({ message, signature }).catch(() => null)
  return signer && (await signsFor(wallet, signer)) ? signer : null
}
