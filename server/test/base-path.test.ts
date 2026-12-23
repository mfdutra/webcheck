import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'
import { createDb } from '../src/db/index.ts'
import { config } from './helpers.ts'

const load = (ORIGIN: string) =>
  loadConfig({ DATABASE_URL: 'x', SESSION_SECRET: 'x'.repeat(32), ORIGIN })

describe('ORIGIN', () => {
  it.each([
    ['https://example.com', '/'],
    ['https://example.com/', '/'],
    ['https://example.com/webcheck', '/webcheck/'],
    ['https://example.com/webcheck/', '/webcheck/'],
    ['https://example.com/a/b', '/a/b/'],
  ])('reads %s', (url, basePath) => {
    expect(load(url)).toMatchObject({ origin: 'https://example.com', basePath, rpId: 'example.com' })
  })
})

describe('under a base path', () => {
  const db = createDb(config.databaseUrl)
  let app: Awaited<ReturnType<typeof buildApp>>
  beforeAll(async () => {
    app = await buildApp({ db, config: { ...config, origin: 'https://example.com', basePath: '/webcheck/' } })
  })
  afterAll(async () => {
    await app.close()
    await db.$client.end()
  })

  it.each(['/webcheck/api/auth/providers', '/api/auth/providers'])(
    'answers %s, so the proxy may strip the path or not',
    async (url) => {
      expect((await app.inject(url)).json()).toEqual(['passkey'])
    },
  )

  it('leaves HTTPS rules for subdomains to the domain', async () => {
    const { headers } = await app.inject('/api/auth/providers')
    expect(headers['strict-transport-security']).not.toMatch(/includeSubDomains/i)
  })
})
