import { randomUUID } from 'node:crypto'
import {
  type AuthenticationResponseJSON,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server'
import { passkeyLabelSchema, passkeySchema, userNameSchema, userSchema } from '@webcheck/shared'
import { and, asc, count, eq, ne } from 'drizzle-orm'
import type { FastifyRequest } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import { z } from 'zod'
import type { Config } from '../config.ts'
import { passkeys, sessions, users } from '../db/schema.ts'
import { BadRequest, Conflict, NotFound } from '../errors.ts'
import { type AuthProvider, countAllCredentials, signIn } from './provider.ts'
import { currentUserId, requireUser } from './require-user.ts'
import { createSignUpLimit } from './sign-up-limit.ts'
import { assertNameIsFree, createUser } from './users.ts'

const RP_NAME = 'WebCheck'
const CHALLENGE_TTL_MS = 5 * 60 * 1000

type Ceremony =
  | { kind: 'register'; userId: string; name: string }
  | { kind: 'login' }
  | { kind: 'add' }

export type PendingCeremony = Ceremony & { challenge: string; expiresAt: number }

const setCeremony = (request: FastifyRequest, ceremony: Ceremony, challenge: string) => {
  request.session.passkey = { ...ceremony, challenge, expiresAt: Date.now() + CHALLENGE_TTL_MS }
}

/** Reads the pending ceremony and clears it, saving at once so it is single use. */
const takeCeremony = async <K extends Ceremony['kind']>(request: FastifyRequest, kind: K) => {
  const pending = request.session.passkey
  request.session.passkey = undefined
  if (pending) await request.session.save()
  if (pending?.kind !== kind || pending.expiresAt < Date.now()) {
    throw new BadRequest('This request has expired. Please try again.')
  }
  return pending as Extract<PendingCeremony, { kind: K }>
}

const credentialBody = <T>() =>
  z.object({ response: z.custom<T>((value) => z.looseObject({ id: z.string() }).safeParse(value).success) })

const registrationOptions = (
  config: Config,
  user: { id: string; name: string },
  existing: { id: string; transports: string[] | null }[] = [],
) =>
  generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: config.rpId,
    userName: user.name,
    userDisplayName: user.name,
    userID: new TextEncoder().encode(user.id),
    attestationType: 'none',
    excludeCredentials: existing.map(({ id, transports }) => ({
      id,
      transports: transports ?? undefined,
    })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  })

const verifyRegistration = async (
  config: Config,
  response: RegistrationResponseJSON,
  expectedChallenge: string,
) => {
  const result = await verifyRegistrationResponse({
    response,
    expectedChallenge,
    expectedOrigin: config.origin,
    expectedRPID: config.rpId,
  }).catch(() => null)
  if (!result?.verified) throw new BadRequest('That passkey could not be verified.')
  const { id, publicKey, counter, transports } = result.registrationInfo.credential
  return { id, publicKey: new Uint8Array(publicKey), counter, transports }
}

const passkeyColumns = {
  id: passkeys.id,
  label: passkeys.label,
  createdAt: passkeys.createdAt,
  lastUsedAt: passkeys.lastUsedAt,
}

const toPasskey = (row: { id: string; label: string; createdAt: Date; lastUsedAt: Date | null }) => ({
  ...row,
  createdAt: row.createdAt.toISOString(),
  lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
})

export const passkeyProvider: AuthProvider = {
  id: 'passkey',

  countCredentials: async (tx, userId) =>
    (await tx.select({ n: count() }).from(passkeys).where(eq(passkeys.userId, userId)))[0]?.n ?? 0,

  routes: async (instance, { db, config, providers }) => {
    const app = instance.withTypeProvider<ZodTypeProvider>()

    /* Creating an account */

    const signUpLimit = createSignUpLimit(instance)

    app.post(
      '/register/options',
      { schema: { body: z.object({ name: userNameSchema }) } },
      async (request) => {
        const user = { id: randomUUID(), name: request.body.name }
        await signUpLimit.assertAllowed(request)
        await assertNameIsFree(db, user.name)
        const options = await registrationOptions(config, user)
        setCeremony(request, { kind: 'register', userId: user.id, name: user.name }, options.challenge)
        return options
      },
    )

    app.post(
      '/register/verify',
      {
        schema: {
          body: credentialBody<RegistrationResponseJSON>(),
          response: { 200: userSchema },
        },
      },
      async (request) => {
        const { challenge, userId, name } = await takeCeremony(request, 'register')
        const credential = await verifyRegistration(config, request.body.response, challenge)
        await signUpLimit.count(request, () =>
          db.transaction(async (tx) => {
            await createUser(tx, { id: userId, name })
            await tx.insert(passkeys).values({ ...credential, userId, label: 'Passkey 1' })
          }),
        )
        await signIn(request, userId)
        return { id: userId, name }
      },
    )

    /* Signing in: no user name needed, the passkey identifies the account */

    app.post('/login/options', async (request) => {
      const options = await generateAuthenticationOptions({
        rpID: config.rpId,
        userVerification: 'required',
      })
      setCeremony(request, { kind: 'login' }, options.challenge)
      return options
    })

    app.post(
      '/login/verify',
      {
        schema: {
          body: credentialBody<AuthenticationResponseJSON>(),
          response: { 200: userSchema },
        },
      },
      async (request) => {
        const { response } = request.body
        const { challenge } = await takeCeremony(request, 'login')
        const [found] = await db
          .select({ passkey: passkeys, user: { id: users.id, name: users.name } })
          .from(passkeys)
          .innerJoin(users, eq(users.id, passkeys.userId))
          .where(eq(passkeys.id, response.id))
        if (!found) {
          throw new BadRequest('This passkey is not linked to an account. It may have been removed.')
        }
        const { passkey, user } = found
        const result = await verifyAuthenticationResponse({
          response,
          expectedChallenge: challenge,
          expectedOrigin: config.origin,
          expectedRPID: config.rpId,
          credential: {
            id: passkey.id,
            publicKey: passkey.publicKey,
            counter: passkey.counter,
            transports: passkey.transports ?? undefined,
          },
        }).catch(() => null)
        if (!result?.verified) throw new BadRequest('That passkey could not be verified.')
        await db
          .update(passkeys)
          .set({ counter: result.authenticationInfo.newCounter, lastUsedAt: new Date() })
          .where(eq(passkeys.id, passkey.id))
        await signIn(request, user.id)
        return user
      },
    )

    /* Managing the signed-in user's passkeys */

    await app.register(async (scope) => {
      const account = scope.withTypeProvider<ZodTypeProvider>()
      account.addHook('preHandler', requireUser)
      const params = z.object({ id: z.string() })

      account.get(
        '/credentials',
        { schema: { response: { 200: z.array(passkeySchema) } } },
        async (request) =>
          (
            await db
              .select(passkeyColumns)
              .from(passkeys)
              .where(eq(passkeys.userId, currentUserId(request)))
              .orderBy(asc(passkeys.createdAt))
          ).map(toPasskey),
      )

      account.post('/credentials/options', async (request) => {
        const userId = currentUserId(request)
        const [user] = await db.select().from(users).where(eq(users.id, userId))
        if (!user) throw new NotFound('User')
        const existing = await db
          .select({ id: passkeys.id, transports: passkeys.transports })
          .from(passkeys)
          .where(eq(passkeys.userId, userId))
        const options = await registrationOptions(config, user, existing)
        setCeremony(request, { kind: 'add' }, options.challenge)
        return options
      })

      account.post(
        '/credentials/verify',
        {
          schema: {
            body: credentialBody<RegistrationResponseJSON>(),
            response: { 200: passkeySchema },
          },
        },
        async (request) => {
          const userId = currentUserId(request)
          const { challenge } = await takeCeremony(request, 'add')
          const credential = await verifyRegistration(config, request.body.response, challenge)
          const existing = await db.$count(passkeys, eq(passkeys.userId, userId))
          const [row] = await db
            .insert(passkeys)
            .values({ ...credential, userId, label: `Passkey ${existing + 1}` })
            .returning(passkeyColumns)
          return toPasskey(row!)
        },
      )

      account.patch(
        '/credentials/:id',
        {
          schema: {
            params,
            body: z.object({ label: passkeyLabelSchema }),
            response: { 200: passkeySchema },
          },
        },
        async (request) => {
          const [row] = await db
            .update(passkeys)
            .set({ label: request.body.label })
            .where(and(eq(passkeys.id, request.params.id), eq(passkeys.userId, currentUserId(request))))
            .returning(passkeyColumns)
          if (!row) throw new NotFound('Passkey')
          return toPasskey(row)
        },
      )

      /** Also signs out the user's other sessions, since the device may be lost. */
      account.delete('/credentials/:id', { schema: { params } }, async (request, reply) => {
        const userId = currentUserId(request)
        await db.transaction(async (tx) => {
          // Locking the user row stops two parallel deletes removing the last credential.
          await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update')
          const deleted = await tx
            .delete(passkeys)
            .where(and(eq(passkeys.id, request.params.id), eq(passkeys.userId, userId)))
            .returning({ id: passkeys.id })
          if (deleted.length === 0) throw new NotFound('Passkey')
          if ((await countAllCredentials(providers, tx, userId)) === 0) {
            throw new Conflict('This is your only passkey. Add another one before removing it.')
          }
          await tx
            .delete(sessions)
            .where(and(eq(sessions.userId, userId), ne(sessions.id, request.session.sessionStoreId)))
        })
        return reply.code(204).send()
      })
    })
  },
}
