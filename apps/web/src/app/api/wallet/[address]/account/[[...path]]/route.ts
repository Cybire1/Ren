import { failure, kovaPublic } from '@/lib/api'

/**
 * A wallet with more than one key (the API's signers routes, Tempo T14), passed through from the
 * browser: what it is, a backup passkey's public key kept before the upgrade, and a change read back
 * from Tempo. Nothing here needs a signature: Ren saves a configuration only as read from the chain.
 */
type Context = { params: Promise<{ address: string; path?: string[] }> }

async function target(context: Context, method: 'GET' | 'POST'): Promise<string | null> {
  const { address, path } = await context.params
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return null
  const joined = (path ?? []).join('/')
  if (method === 'GET' && joined === '') return `/v1/wallets/${address}/account`
  if (method === 'POST' && (joined === 'passkeys' || joined === 'sync'))
    return `/v1/wallets/${address}/account/${joined}`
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
