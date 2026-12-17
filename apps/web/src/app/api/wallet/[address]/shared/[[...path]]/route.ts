import { failure, kovaPublic } from '@/lib/api'

/**
 * Shared wallets (the API's shared routes, Tempo T14), passed through from the browser: the ones a
 * wallet is in and its invites, one with its payments, making one, answering an invite, the maker's
 * links and seats, taking a link's seat, proposing a payment. Every change is signed by the member's own key, which the API checks.
 */
type Context = { params: Promise<{ address: string; path?: string[] }> }

/** The wallet's sign-in token, passed on for the reads that are the wallet's own. */
const signIn = (request: Request): Record<string, string> => {
  const authorization = request.headers.get('authorization')
  return authorization ? { authorization } : {}
}
const ADDRESS = /^0x[0-9a-fA-F]{40}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const CODE = /^[A-Za-z0-9_-]{16,64}$/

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
  // The maker's links and check, and a seat given a new link or taken away.
  if (
    path.length === 2 &&
    UUID.test(first as string) &&
    (second === 'links' || second === 'confirm')
  )
    return `${base}/${first}/${second}`
  const [, , seat, what] = path
  if (
    path.length === 4 &&
    UUID.test(first as string) &&
    second === 'seats' &&
    UUID.test(seat as string) &&
    (what === 'reopen' || what === 'drop')
  )
    return `${base}/${first}/seats/${seat}/${what}`
  // Taking a link's seat.
  if (path.length === 3 && first === 'invites' && CODE.test(second as string) && seat === 'claim')
    return `/v1/wallets/${address}/shared-invites/${second}/claim`
  return null
}

export async function GET(request: Request, context: Context) {
  const path = await target(context, 'GET')
  if (!path) return Response.json({ error: 'Not found' }, { status: 404 })
  try {
    return Response.json(await kovaPublic(path, { headers: signIn(request) }), {
      headers: { 'cache-control': 'no-store' },
    })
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
