import { z } from 'zod'

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32, 'must be at least 32 characters (openssl rand -hex 32)'),
  ORIGIN: z.url().transform((url) => new URL(url).origin),
  RP_ID: z.string().min(1).optional(),
  PORT: z.coerce.number().int().default(3001),
  HOST: z.string().default('127.0.0.1'),
  TRUST_PROXY: z.string().default('loopback'),
})

export type Config = {
  databaseUrl: string
  sessionSecret: string
  origin: string
  rpId: string
  port: number
  host: string
  trustProxy: string
}

export const loadConfig = (env: NodeJS.ProcessEnv = process.env): Config => {
  const parsed = envSchema.safeParse(env)
  if (!parsed.success) {
    throw new Error(`Invalid configuration (see .env.example):\n${z.prettifyError(parsed.error)}`)
  }
  const { data } = parsed
  return {
    databaseUrl: data.DATABASE_URL,
    sessionSecret: data.SESSION_SECRET,
    origin: data.ORIGIN,
    rpId: data.RP_ID ?? new URL(data.ORIGIN).hostname,
    port: data.PORT,
    host: data.HOST,
    trustProxy: data.TRUST_PROXY,
  }
}
