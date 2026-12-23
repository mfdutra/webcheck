/** Creates the app's role plus its development and test databases. Safe to re-run. */
import pg from 'pg'

const { ADMIN_DATABASE_URL, DATABASE_URL } = process.env
if (!ADMIN_DATABASE_URL || !DATABASE_URL) {
  throw new Error('Set ADMIN_DATABASE_URL and DATABASE_URL in .env (see .env.example)')
}

const target = new URL(DATABASE_URL)
const role = decodeURIComponent(target.username)
const password = decodeURIComponent(target.password)
const database = target.pathname.slice(1)

const client = new pg.Client(ADMIN_DATABASE_URL)
await client.connect()

const exists = async (query: string, value: string) =>
  ((await client.query(query, [value])).rowCount ?? 0) > 0

const createDatabase = async (name: string) => {
  if (await exists('select 1 from pg_database where datname = $1', name)) {
    console.log(`Database "${name}" already exists`)
    return
  }
  await client.query(
    `create database ${client.escapeIdentifier(name)} owner ${client.escapeIdentifier(role)}`,
  )
  console.log(`Created database "${name}"`)
}

try {
  if (await exists('select 1 from pg_roles where rolname = $1', role)) {
    console.log(`Role "${role}" already exists`)
  } else {
    await client.query(
      `create role ${client.escapeIdentifier(role)} login password ${client.escapeLiteral(password)}`,
    )
    console.log(`Created role "${role}"`)
  }
  await createDatabase(database)
  await createDatabase(`${database}_test`)
} finally {
  await client.end()
}
