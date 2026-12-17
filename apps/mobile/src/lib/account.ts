import { type Address, type Hex, isAddressEqual, type LocalAccount } from 'viem'
import { Account, AccountConfig } from 'viem/tempo'
import { apiUrl, onTempo } from './config'
import { UNREACHABLE } from './problem'

/**
 * A wallet with more than one key (Tempo T14 configurable accounts; the API's services/signers.ts),
 * as the phone needs it.
 *
 * A wallet with a backup was upgraded in place: same address and balance, but Tempo retired its
 * single-key signature, so the phone has to approve every payment as the configurable account,
 * rebuilt from the configuration Ren read from Tempo, with this phone's key attached. A recovered
 * wallet keeps its address while its new key is someone else's address, so the phone also finds its
 * wallet by its key.
 */

export interface SignerView {
  address: Address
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

async function get<T>(path: string): Promise<T> {
  const response = await fetch(`${apiUrl}/v1${path}`)
  const json = (await response.json().catch(() => ({}))) as { error?: { message?: string } }
  if (!response.ok) throw new Error(json.error?.message ?? UNREACHABLE)
  return json as T
}

export const getWalletAccount = (address: Address) =>
  onTempo ? get<WalletAccountView>(`/wallets/${address}/account`) : Promise.resolve(null)

/** The wallets a key signs for: a recovered wallet's address isn't its new key's. */
export const walletsOfKey = async (key: Address) =>
  onTempo ? (await get<{ data: WalletAccountView[] }>(`/signers/${key}/accounts`)).data : []

/** Whether a passkey is someone's backup (for recovering, never for opening a wallet). */
export const isBackupPasskey = async (credentialId: string) => {
  if (!onTempo) return false
  const response = await fetch(`${apiUrl}/v1/recovery/${encodeURIComponent(credentialId)}`)
  return response.ok
}

/**
 * The wallet as it approves payments now: its key alone while it has only that, or, with a backup,
 * the configurable account rebuilt from Ren's saved configuration with this phone's key attached.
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
