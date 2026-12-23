import { buildApp } from './app.ts'
import { pruneExpiredSessions } from './auth/session-store.ts'
import { loadConfig } from './config.ts'
import { createDb } from './db/index.ts'

const PRUNE_INTERVAL_MS = 60 * 60 * 1000

const config = loadConfig()
const db = createDb(config.databaseUrl)
const app = await buildApp({ config, db, logger: { level: 'info' } })

// Without a listener, a dropped idle connection would crash the process.
db.$client.on('error', (error) => app.log.error(error, 'Idle database connection failed'))

setInterval(() => {
  pruneExpiredSessions(db).catch((error: unknown) => app.log.error(error, 'Session pruning failed'))
}, PRUNE_INTERVAL_MS).unref()

const shutdown = async () => {
  await app.close()
  await db.$client.end()
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)

await app.listen({ port: config.port, host: config.host })
