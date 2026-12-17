import type { Metadata } from 'next'
import { JoinSharedScreen } from '@/components/wallet/shared'

export const metadata: Metadata = { title: 'Join a shared wallet' }

/** A shared wallet's invite link: a new visitor makes their wallet first, right here. */
export default async function JoinSharedPage({ params }: { params: Promise<{ code: string }> }) {
  return <JoinSharedScreen code={(await params).code} />
}
