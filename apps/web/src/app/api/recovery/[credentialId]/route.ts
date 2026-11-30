import { failure, kovaPublic } from '@/lib/api'

/** The wallet a backup passkey recovers (Tempo T14), found by the passkey's credential id. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ credentialId: string }> },
) {
  const { credentialId } = await context.params
  if (!/^[A-Za-z0-9_-]{16,512}$/.test(credentialId))
    return Response.json({ error: 'Not found' }, { status: 404 })
  try {
    return Response.json(await kovaPublic(`/v1/recovery/${credentialId}`), {
      headers: { 'cache-control': 'no-store' },
    })
  } catch (error) {
    return failure(error)
  }
}
