import { failure, kovaPublic } from '@/lib/api'

/**
 * What a shared wallet's invite link offers (the API's GET /v1/shared-invites/:code): its name, its
 * threshold and who's in it, by name. Taking the seat is signed, through the wallet's own routes.
 */
const CODE = /^[A-Za-z0-9_-]{16,64}$/

export async function GET(_request: Request, context: { params: Promise<{ code: string }> }) {
  const { code } = await context.params
  if (!CODE.test(code)) return Response.json({ error: 'No such invite.' }, { status: 404 })
  try {
    return Response.json(await kovaPublic(`/v1/shared-invites/${code}`), {
      headers: { 'cache-control': 'no-store' },
    })
  } catch (error) {
    return failure(error)
  }
}
