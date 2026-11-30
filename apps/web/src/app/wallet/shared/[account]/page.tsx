import { SharedWalletScreen } from '@/components/wallet/shared'

/** One shared wallet: its balance, its people, and payments waiting for approval. */
export default async function SharedWalletPage({
  params,
}: {
  params: Promise<{ account: string }>
}) {
  const { account } = await params
  return <SharedWalletScreen account={account} />
}
