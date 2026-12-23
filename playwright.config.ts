import { defineConfig } from '@playwright/test'

/** The same build is tested at the root of a domain and under a path. */
const targets = [
  { name: 'root', port: 3100, path: '/' },
  { name: 'sub-path', port: 3101, path: '/webcheck/' },
].map((target) => ({ ...target, url: `http://localhost:${target.port}${target.path}` }))

/** Runs the production build against the test database, in the installed Chrome. */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 4,
  timeout: 20_000,
  use: { channel: 'chrome', trace: 'retain-on-failure' },
  projects: targets.map(({ name, url }) => ({ name, use: { baseURL: url } })),
  webServer: targets.map(({ port, url }) => ({
    command: 'node src/index.ts',
    cwd: 'server',
    url: `${url}api/auth/providers`,
    env: {
      DATABASE_URL:
        process.env.TEST_DATABASE_URL ?? 'postgres://webcheck:webcheck@localhost:5432/webcheck_test',
      SESSION_SECRET: 'e2e-secret-that-is-at-least-32-characters',
      ORIGIN: url,
      PORT: String(port),
    },
  })),
})
