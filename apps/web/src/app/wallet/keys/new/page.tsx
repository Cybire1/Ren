import { NewKeySheet } from '@/components/wallet/new-key'

/** "Who's the key for?": pick an AI agent, family, staff or a card, then set its limit. */
export default async function NewKeyPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>
}) {
  const { from } = await searchParams
  return <NewKeySheet fromHome={from === 'home'} />
}
