import { relations, sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

const bytea = customType<{ data: Uint8Array<ArrayBuffer>; driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: (value) => Buffer.from(value),
  fromDriver: (value) => new Uint8Array(value),
})

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow()

/** Users carry no credentials: each auth provider owns its own table. */
export const users = pgTable(
  'users',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Unique, ignoring case. */
    name: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('users_name_unique').on(sql`lower(${t.name})`)],
)

export const sessions = pgTable(
  'sessions',
  {
    id: text().primaryKey(),
    /** Null until the visitor signs in (the session then only holds a challenge). */
    userId: uuid().references(() => users.id, { onDelete: 'cascade' }),
    data: jsonb().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index().on(t.userId), index().on(t.expiresAt)],
)

export const passkeys = pgTable(
  'passkeys',
  {
    /** The WebAuthn credential ID, base64url encoded. */
    id: text().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    label: text().notNull(),
    publicKey: bytea().notNull(),
    counter: bigint({ mode: 'number' }).notNull(),
    transports: text().array(),
    createdAt: createdAt(),
    lastUsedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.userId)],
)

/** Lets a program, such as an AI assistant, use the MCP endpoint as the user. */
export const accessTokens = pgTable(
  'access_tokens',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    label: text().notNull(),
    /** SHA-256 of the token, which itself is never stored. */
    tokenHash: text().notNull().unique(),
    canWrite: boolean().notNull(),
    createdAt: createdAt(),
    lastUsedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.userId)],
)

export const checklists = pgTable(
  'checklists',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId)],
)

export const sections = pgTable(
  'sections',
  {
    id: uuid().primaryKey().defaultRandom(),
    checklistId: uuid()
      .notNull()
      .references(() => checklists.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    position: integer().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.checklistId)],
)

export const entries = pgTable(
  'entries',
  {
    id: uuid().primaryKey().defaultRandom(),
    sectionId: uuid()
      .notNull()
      .references(() => sections.id, { onDelete: 'cascade' }),
    text: text().notNull(),
    checked: boolean().notNull().default(false),
    position: integer().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.sectionId)],
)

export const checklistRelations = relations(checklists, ({ many }) => ({
  sections: many(sections),
}))

export const sectionRelations = relations(sections, ({ one, many }) => ({
  checklist: one(checklists, { fields: [sections.checklistId], references: [checklists.id] }),
  entries: many(entries),
}))

export const entryRelations = relations(entries, ({ one }) => ({
  section: one(sections, { fields: [entries.sectionId], references: [sections.id] }),
}))
