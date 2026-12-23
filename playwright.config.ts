import { defineConfig } from '@playwright/test'

const PORT = 3100
const origin = `http://localhost:${PORT}`

/** Runs the production build against the test database, in the installed Chrome. */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 3,
  timeout: 20_000,
  use: { baseURL: origin, channel: 'chrome', trace: 'retain-on-failure' },
  webServer: {
    command: 'node scripts/migrate.ts && node src/index.ts',
    cwd: 'server',
    url: `${origin}/api/auth/providers`,
    env: {
      DATABASE_URL:
        process.env.TEST_DATABASE_URL ?? 'postgres://webcheck:webcheck@localhost:5432/webcheck_test',
      SESSION_SECRET: 'e2e-secret-that-is-at-least-32-characters',
      ORIGIN: origin,
      PORT: String(PORT),
    },
  },
})
