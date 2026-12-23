import rateLimit from '@fastify/rate-limit'
import Fastify from 'fastify'
import { describe, expect, it } from 'vitest'
import { createSignUpLimit } from '../src/auth/sign-up-limit.ts'

const createApp = async () => {
  const app = Fastify()
  await app.register(rateLimit, { max: 1000 })
  const limit = createSignUpLimit(app)
  app.get('/check', async (request) => limit.assertAllowed(request))
  app.post('/create', async (request) => limit.count(request, async () => 'created'))
  app.post('/fail', async (request) =>
    limit.count(request, async () => {
      throw Object.assign(new Error('Name taken'), { statusCode: 409 })
    }),
  )
  /** Sends requests from these addresses, one after the other. */
  const send = (method: 'GET' | 'POST', url: string, addresses: string[]) =>
    addresses.reduce<Promise<number[]>>(
      async (done, remoteAddress) => [
        ...(await done),
        (await app.inject({ method, url, remoteAddress })).statusCode,
      ],
      Promise.resolve([]),
    )
  return { app, send }
}

const times = (count: number, address: string) => Array.from({ length: count }, () => address)

describe('sign-up limit', () => {
  it('allows five accounts per IPv4 address', async () => {
    const { send } = await createApp()
    expect(await send('POST', '/create', times(6, '192.0.2.1'))).toEqual([200, 200, 200, 200, 200, 429])
    expect(await send('GET', '/check', ['192.0.2.1', '192.0.2.2'])).toEqual([429, 200])
    // The same IPv4 address, written as IPv6.
    expect(await send('POST', '/create', ['::ffff:192.0.2.1', '::ffff:192.0.2.2'])).toEqual([429, 200])
  })

  it('treats IPv6 addresses that share their first 60 bits as one', async () => {
    const { send } = await createApp()
    const block = ['2001:db8:0:10::1', '2001:db8:0:11::1', '2001:db8:0:1f:a:b:c:d', '2001:db8:0:1a::', '2001:db8:0:10::2']
    expect(await send('POST', '/create', block)).toEqual([200, 200, 200, 200, 200])
    expect(await send('POST', '/create', ['2001:db8:0:1f::9', '2001:db8:0:20::1', '2001:db8:0:f::1'])).toEqual([429, 200, 200])
  })

  it('does not count checks or failed attempts', async () => {
    const { send } = await createApp()
    await send('GET', '/check', times(10, '192.0.2.1'))
    expect(await send('POST', '/fail', times(10, '192.0.2.1'))).toEqual(Array(10).fill(409))
    expect(await send('POST', '/create', times(6, '192.0.2.1'))).toEqual([200, 200, 200, 200, 200, 429])
  })

  it('says when to try again', async () => {
    const { app, send } = await createApp()
    await send('POST', '/create', times(5, '127.0.0.1'))
    expect((await app.inject('/check')).json().message).toMatch(/try again in 60 minutes/)
  })
})
