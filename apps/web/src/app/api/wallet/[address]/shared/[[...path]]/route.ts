import { failure, kovaPublic } from '@/lib/api'

/**
 * Shared wallets (the API's shared routes, Tempo T14), passed through from the browser: the ones a
 * wallet is in and its invites, one with its payments, making one, answering an invite, proposing a
 * payment. Every change is signed by the member's own key, which the API checks.
 */
type Context = { params: Promise<{ address: string; path?: string[] }> }
const ADDRESS = /^0x[0-9a-fA-F]{40}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

async function target(context: Context, method: 'GET' | 'POST'): Promise<string | null> {
  const { address, path = [] } = await context.params
  if (!ADDRESS.test(address)) return null
  const base = `/v1/wallets/${address}/shared`
  if (method === 'GET') {
    if (path.length === 0) return base
    if (path.length === 1 && ADDRESS.test(path[0] as string)) return `${base}/${path[0]}`
    return null
  }
  if (path.length === 0) return base
  const [first, second] = path
  if (
    path.length === 2 &&
    UUID.test(first as string) &&
    (second === 'join' || second === 'decline')
  )
    return `${base}/${first}/${second}`
  if (path.length === 2 && ADDRESS.test(first as string) && second === 'proposals')
    return `${base}/${first}/proposals`
  return null
}

export async function GET(_request: Request, context: Context) {
  const path = await target(context, 'GET')
  if (!path) return Response.json({ error: 'Not found' }, { status: 404 })
  try {
    return Response.json(await kovaPublic(path), { headers: { 'cache-control': 'no-store' } })
  } catch (error) {
    return failure(error)
  }
}

export async function POST(request: Request, context: Context) {
  const path = await target(context, 'POST')
  if (!path) return Response.json({ error: 'Not found' }, { status: 404 })
  try {
    return Response.json(
      await kovaPublic(path, {
        method: 'POST',
        body: JSON.stringify(await request.json().catch(() => ({}))),
      }),
      { headers: { 'cache-control': 'no-store' } },
    )
  } catch (error) {
    return failure(error)
  }
}
