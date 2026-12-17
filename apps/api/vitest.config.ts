import { defineConfig } from 'vitest/config'

/**
 * End-to-end tests run against the chain the deployment is configured for (KOVA_CHAIN): the
 * `*.tempo.e2e` files on Tempo, the `*.monad.e2e` files on Monad. Everything else runs on both.
 * They move test dollars through a funded fee payer, so without one (CI, a fresh clone) only the
 * unit tests run; `pnpm test:e2e` loads `.env.tempo` and runs them all.
 */
const chain = process.env.KOVA_CHAIN === 'monad' ? 'monad' : 'tempo'
const other = chain === 'tempo' ? 'monad' : 'tempo'
const live = Boolean(process.env.KOVA_FEE_PAYER_PRIVATE_KEY)

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    exclude: [
      `test/**/*.${other}.e2e.test.ts`,
      ...(live ? [] : ['test/**/*.e2e.test.ts']),
      '**/node_modules/**',
    ],
    environment: 'node',
    // Signing a wallet in (services/wallet-auth.ts) needs the keys master key. Tests that sign in
    // get a fixed one when none is set, as in CI; it seals nothing outside the test database.
    env: {
      KOVA_KEYS_MASTER_KEY: process.env.KOVA_KEYS_MASTER_KEY ?? '7e57'.repeat(16),
    },
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
})
