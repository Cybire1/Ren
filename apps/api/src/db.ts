import { createDatabase } from '@kova/db'
import { config } from './config.js'

export const db = createDatabase(config.DATABASE_URL)
export { schema } from '@kova/db'

/** Postgres's unique_violation, as postgres.js raises it or as Drizzle wraps it. */
export function isUniqueViolation(error: unknown): boolean {
  const code = (e: unknown) =>
    e && typeof e === 'object' && 'code' in e ? (e as { code?: unknown }).code : undefined
  return code(error) === '23505' || code((error as { cause?: unknown } | null)?.cause) === '23505'
}
