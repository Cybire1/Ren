/**
 * Errors in words someone can act on. Ren's own messages are short sentences and pass through; a
 * library's (multi-line, a status code, "Network request failed") never reaches the screen.
 */

/** What people read when Ren can't be reached, or answers without a message of its own. */
export const UNREACHABLE = 'Ren can’t be reached right now. Try again in a moment.'

const OFFLINE =
  /network request failed|failed to fetch|fetch failed|load failed|network ?error|timed? ?out|unreachable/i

/** A failure in plain words, or null when the person cancelled Face ID themselves. */
export function plainProblem(
  error: unknown,
  fallback = 'Something went wrong. Try again.',
): string | null {
  const message = error instanceof Error ? error.message : String(error ?? '')
  if (/cancel|NotAllowed|reject|denied|abort/i.test(message)) return null
  if (/insufficient|exceeds balance/i.test(message))
    return 'Not enough dollars in this wallet. Nothing moved.'
  if (OFFLINE.test(message)) return UNREACHABLE
  return message && message.length <= 140 && !message.includes('\n') ? message : fallback
}
