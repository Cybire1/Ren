import { failure, kovaPublic } from '@/lib/api'

/** Approving or declining a payment from a shared wallet (Tempo T14), signed by the member's key. */
export async function POST(
  request: Request,
  context: { params: Promise<{ address: string; id: string; decision: string }> },
) {
  const { address, id, decision } = await context.params
  if (
    !/^0x[0-9a-fA-F]{40}$/.test(address) ||
    !/^[0-9a-f-]{36}$/.test(id) ||
    (decision !== 'approve' && decision !== 'decline')
  )
    return Response.json({ error: 'Not found' }, { status: 404 })
  try {
    return Response.json(
      await kovaPublic(`/v1/wallets/${address}/proposals/${id}/${decision}`, {
        method: 'POST',
        body: JSON.stringify(await request.json().catch(() => ({}))),
      }),
      { headers: { 'cache-control': 'no-store' } },
    )
  } catch (error) {
    return failure(error)
  }
}
