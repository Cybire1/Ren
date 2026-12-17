import { headers } from 'next/headers'

/**
 * Any Ren charge, payable by any MPP client at Ren's own address: https://renpay.app/mpp/charges/pi_…
 * (the realm of Ren's challenges). This forwards to the API's MPP route (apps/api/src/routes/mpp.ts)
 * and carries the protocol's headers both ways unchanged: the agent's `Authorization: Payment`
 * credential in, and the 402's `WWW-Authenticate` challenge or the paid `Payment-Receipt` out.
 */

export const dynamic = 'force-dynamic'

const baseUrl = process.env.KOVA_API_URL ?? 'http://localhost:4000'

/** A charge's public id: `pi_` and 26 characters of base32. */
const CHARGE = /^pi_[0-9a-z]{26}$/

/** What MPP and its clients read from Ren's answer. */
const PASSED_BACK = [
  'content-type',
  'www-authenticate',
  'payment-receipt',
  'cache-control',
  'retry-after',
]

async function forward(request: Request, id: string) {
  if (!CHARGE.test(id))
    return Response.json(
      { error: { code: 'not_found', message: 'That isn’t a Ren charge.' } },
      { status: 404 },
    )
  const secret = process.env.KOVA_PROXY_SECRET
  const ip = (await headers()).get('x-forwarded-for')?.split(',')[0]?.trim()
  const authorization = request.headers.get('authorization')
  const contentType = request.headers.get('content-type')
  const response = await fetch(`${baseUrl}/v1/mpp/charges/${id}`, {
    method: request.method,
    headers: {
      ...(authorization ? { authorization } : {}),
      ...(contentType ? { 'content-type': contentType } : {}),
      ...(secret && ip ? { 'x-kova-proxy-secret': secret, 'x-kova-client-ip': ip } : {}),
    },
    ...(request.method === 'POST' ? { body: await request.text() } : {}),
    cache: 'no-store',
    redirect: 'manual',
  }).catch(() => null)
  if (!response)
    return Response.json(
      { error: { code: 'internal', message: 'Ren can’t be reached right now. Nothing was paid.' } },
      { status: 502, headers: { 'cache-control': 'no-store' } },
    )
  const out = new Headers({ 'cache-control': 'no-store' })
  for (const name of PASSED_BACK) {
    const value = response.headers.get(name)
    if (value) out.set(name, value)
  }
  return new Response(await response.text(), { status: response.status, headers: out })
}

type Context = { params: Promise<{ id: string }> }

export async function GET(request: Request, context: Context) {
  return forward(request, (await context.params).id)
}

export async function POST(request: Request, context: Context) {
  return forward(request, (await context.params).id)
}
