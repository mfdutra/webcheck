import { sql } from 'drizzle-orm'
import type { Db, Tx } from '../db/index.ts'
import { users } from '../db/schema.ts'
import { Conflict } from '../errors.ts'

const nameTaken = () => new Conflict('That name is already taken. Please choose another one.')

/** Tells the visitor early, before they go through creating a credential. */
export const assertNameIsFree = async (db: Db, name: string) => {
  if ((await db.$count(users, sql`lower(${users.name}) = lower(${name})`)) > 0) throw nameTaken()
}

/** Adds a user. The unique index has the final say when two sign-ups race for a name. */
export const createUser = async (tx: Tx | Db, user: { id?: string; name: string }) => {
  const [created] = await tx
    .insert(users)
    .values(user)
    .onConflictDoNothing()
    .returning({ id: users.id, name: users.name })
  if (!created) throw nameTaken()
  return created
}
