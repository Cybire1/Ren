import { failure, kovaPublic } from '@/lib/api'

/** A shared wallet's payment went (Tempo T14): Ren reads the transaction on Tempo. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ error: 'Not found' }, { status: 404 })
  try {
    return Response.json(
      await kovaPublic(`/v1/proposals/${id}/sent`, {
        method: 'POST',
        body: JSON.stringify(await request.json().catch(() => ({}))),
      }),
      { headers: { 'cache-control': 'no-store' } },
    )
  } catch (error) {
    return failure(error)
  }
}
