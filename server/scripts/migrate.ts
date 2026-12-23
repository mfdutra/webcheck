import { createDb, migrateDb } from '../src/db/index.ts'

const { DATABASE_URL } = process.env
if (!DATABASE_URL) throw new Error('Set DATABASE_URL in .env (see .env.example)')

const db = createDb(DATABASE_URL)
await migrateDb(db)
await db.$client.end()
console.log('Database is up to date')
