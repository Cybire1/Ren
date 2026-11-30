import { getToken, type NetworkId } from '@kova/tempo'
import { type Address, bytesToHex, type Hex, isAddressEqual, type LocalAccount } from 'viem'
import { writeContractSync } from 'viem/actions'
import { Account, AccountConfig, Actions, WebAuthnP256 } from 'viem/tempo'
import { passkeyDomain } from '@/lib/passkey'
import { relayedClient } from './chain-tempo'

/**
 * A wallet with more than one key (Tempo T14 configurable accounts; the API's services/signers.ts).
 *
 * A Ren wallet starts as one key, the one its passkey derives. Adding a backup upgrades it in place:
 * the same address and balance, with the wallet's key and a backup passkey as signers, either of
 * which approves alone. From then on every payment is approved as a configurable account, and if
 * the phone is lost, the backup alone puts a new device's key in its place.
 *
 * Tempo keeps only a hash of the configuration, so Ren keeps the configuration itself, read from the
 * chain; a device rebuilds the account from it before it approves anything.
 */

export interface SignerView {
  address: Address
  /** key: a Ren wallet key, derived from a Ren passkey. passkey: a WebAuthn passkey itself. */
  kind: 'key' | 'passkey'
  label: string
  weight: number
  member: Address | null
  credential_id: string | null
  public_key: Hex | null
  added_at: string
}

export interface WalletAccountView {
  address: Address
  /** single: one key, as every wallet starts. personal: with a backup. shared: several people. */
  kind: 'single' | 'personal' | 'shared'
  name?: string | null
  config: AccountConfig.Rpc | null
  threshold: number
  version?: string
  signers: SignerView[]
}

export interface Recovery {
  passkey: { address: Address; credential_id: string; public_key: Hex; label: string }
  account: WalletAccountView
}

async function read<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null
  if (!response.ok || !body) throw new Error(body?.error ?? 'Ren didn’t answer. Try again.')
  return body
}

const post = <T>(path: string, body: unknown) =>
  fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then(read<T>)

export const getWalletAccount = (address: Address) =>
  fetch(`/api/wallet/${address}/account`, { cache: 'no-store' }).then(read<WalletAccountView>)

/** The wallets a key signs for: a recovered wallet's address isn't its new key's. */
export const walletsOfKey = (key: Address) =>
  fetch(`/api/signers/${key}/accounts`, { cache: 'no-store' })
    .then(read<{ data: WalletAccountView[] }>)
    .then((r) => r.data)

/** The wallet a backup passkey recovers, or null when it isn't one. */
export const recoveryFor = (credentialId: string) =>
  fetch(`/api/recovery/${encodeURIComponent(credentialId)}`, { cache: 'no-store' }).then((r) =>
    r.status === 404 ? null : read<Recovery>(r),
  )

const keepPasskey = (
  wallet: Address,
  passkey: { id: string; publicKey: Hex; address: Address; label: string },
) =>
  post(`/api/wallet/${wallet}/account/passkeys`, {
    credential_id: passkey.id,
    public_key: passkey.publicKey,
    address: passkey.address,
    label: passkey.label,
  })

/** Has Ren save what a transaction made of the wallet, read from Tempo. */
export const syncWalletAccount = (wallet: Address, txHash: Hex, labels?: Record<string, string>) =>
  post<WalletAccountView>(`/api/wallet/${wallet}/account/sync`, {
    tx_hash: txHash,
    ...(labels ? { labels } : {}),
  })

/** A backup passkey as an account that signs, through the browser's own passkey prompt. */
export const backupSigner = (passkey: { credential_id: string; public_key: Hex }) =>
  Account.fromWebAuthnP256(
    { id: passkey.credential_id, publicKey: passkey.public_key },
    { rpId: passkeyDomain },
  )

/**
 * The wallet as it approves payments now: its key alone while it has only that, or, once it has a
 * backup, the configurable account rebuilt from Ren's saved configuration with the signers this
 * device holds attached (Tempo checks the configuration against its hash).
 */
export function approverFor(
  view: WalletAccountView | null,
  wallet: Address,
  here: readonly { address: Address }[],
): LocalAccount | null {
  if (!view?.config) return null
  const config = AccountConfig.fromRpc(view.config)
  return Account.fromConfig({
    ...config,
    address: wallet,
    owners: config.owners.map(({ owner, weight }) => ({
      owner: here.find((key) => isAddressEqual(key.address, owner)) ?? owner,
      weight,
    })),
  } as never) as unknown as LocalAccount
}

/** How this browser names itself among a wallet's signers. */
export function deviceLabel(): string {
  if (typeof navigator === 'undefined') return 'This browser'
  const ua = navigator.userAgent
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/iPad/.test(ua)) return 'iPad'
  if (/Android/.test(ua)) return 'Android phone'
  if (/Macintosh/.test(ua)) return 'Mac'
  if (/Windows/.test(ua)) return 'Windows PC'
  return 'This browser'
}

/**
 * Adds a backup passkey, step by step:
 *
 * 1. a new passkey made just for this (its own user id, so it can never replace the Ren passkey),
 * 2. its public key kept by Ren at once (WebAuthn gives it only now),
 * 3. the wallet's own key upgrades it in place on Tempo, its key and the backup either approving,
 *    Ren paying the fee,
 * 4. Ren reads the result from Tempo and saves it.
 */
export async function addBackup(input: {
  network: NetworkId
  wallet: Address
  key: LocalAccount
  name: string
  label: string
  onStep?: (step: 'passkey' | 'tempo' | 'saving') => void
}): Promise<WalletAccountView> {
  input.onStep?.('passkey')
  const credential = await WebAuthnP256.createCredential({
    label: `Ren backup · ${input.name || 'my wallet'}`,
    rpId: passkeyDomain,
    userId: crypto.getRandomValues(new Uint8Array(16)),
  })
  const passkey = backupSigner({ credential_id: credential.id, public_key: credential.publicKey })
  await keepPasskey(input.wallet, {
    id: credential.id,
    publicKey: credential.publicKey,
    address: passkey.address,
    label: input.label,
  })
  input.onStep?.('tempo')
  const owners = [
    { owner: input.wallet, weight: 1 },
    { owner: passkey.address, weight: 1 },
  ].sort((a, b) => (a.owner.toLowerCase() < b.owner.toLowerCase() ? -1 : 1))
  const hash = await Actions.accounts.upgrade(
    relayedClient(input.network, input.key) as never,
    {
      owners,
      threshold: 1,
      feePayer: true,
      feeToken: getToken(input.network).address,
    } as never,
  )
  input.onStep?.('saving')
  return syncWalletAccount(input.wallet, hash as Hex, { [input.wallet]: deviceLabel() })
}

/**
 * Recovering with a backup passkey: the backup alone puts `newKey` in place of every key the wallet
 * had (the lost phone's among them), keeping its passkeys. Same address, same balance; the old keys
 * can't approve any more. Ren reads the result from Tempo and saves it.
 */
export async function recoverWith(input: {
  network: NetworkId
  recovery: Recovery
  newKey: Address
}): Promise<WalletAccountView> {
  const { recovery } = input
  if (!recovery.account.config) throw new Error('That wallet has no backup on Tempo.')
  const current = AccountConfig.fromRpc(recovery.account.config)
  const keys = new Set(
    recovery.account.signers.filter((s) => s.kind === 'key').map((s) => s.address.toLowerCase()),
  )
  const next = {
    owners: [
      ...current.owners
        .filter((o) => !keys.has(o.owner.toLowerCase()))
        .map((o) => ({ owner: o.owner, weight: Number(o.weight) })),
      { owner: input.newKey, weight: 1 },
    ].sort((a, b) => (a.owner.toLowerCase() < b.owner.toLowerCase() ? -1 : 1)),
    threshold: 1,
  }
  const approver = approverFor(recovery.account, recovery.account.address, [
    backupSigner(recovery.passkey),
  ])
  if (!approver) throw new Error('That wallet has no backup on Tempo.')
  const receipt = (await writeContractSync(
    relayedClient(input.network, approver) as never,
    {
      ...Actions.accounts.updateConfig.call({ currentConfig: current, nextConfig: next }),
      feePayer: true,
      throwOnReceiptRevert: true,
    } as never,
  )) as { transactionHash: Hex }
  return syncWalletAccount(recovery.account.address, receipt.transactionHash, {
    [input.newKey]: deviceLabel(),
  })
}

/** Picks a backup passkey on this device (any of the user's passkeys for Ren) and finds its wallet. */
export async function findRecovery(): Promise<Recovery> {
  let found: Recovery | null = null
  await WebAuthnP256.getCredential({
    rpId: passkeyDomain,
    hash: bytesToHex(crypto.getRandomValues(new Uint8Array(32))),
    async getPublicKey(raw) {
      found = await recoveryFor(raw.id)
      if (!found)
        throw new Error(
          'That passkey isn’t a backup for a Ren wallet. Choose the one you saved as a backup.',
        )
      return found.passkey.public_key
    },
  })
  if (!found) throw new Error('No backup was chosen.')
  return found
}
