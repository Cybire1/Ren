import { failure, kovaPublic } from '@/lib/api'

/** The wallets a key signs for (Tempo T14): how a recovered wallet opens with its new key. */
export async function GET(_request: Request, context: { params: Promise<{ address: string }> }) {
  const { address } = await context.params
  if (!/^0x[0-9a-fA-F]{40}$/.test(address))
    return Response.json({ error: 'Not found' }, { status: 404 })
  try {
    return Response.json(await kovaPublic(`/v1/signers/${address}/accounts`), {
      headers: { 'cache-control': 'no-store' },
    })
  } catch (error) {
    return failure(error)
  }
}
