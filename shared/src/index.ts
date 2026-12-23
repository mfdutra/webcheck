import { z } from 'zod'

/* ---------- Auth ---------- */

/** Sign-in methods the client knows how to render. Add 'oidc' here later. */
export const authProviderIdSchema = z.enum(['passkey'])
export type AuthProviderId = z.infer<typeof authProviderIdSchema>

export const userSchema = z.object({ id: z.uuid(), name: z.string() })
export type User = z.infer<typeof userSchema>

/** Tidied so that names that look the same are the same. */
export const userNameSchema = z
  .string()
  .normalize()
  .trim()
  .overwrite((name) => name.replace(/\s+/g, ' '))
  .min(1)
  .max(80)
export const passkeyLabelSchema = z.string().trim().min(1).max(80)

export const passkeySchema = z.object({
  id: z.string(),
  label: z.string(),
  createdAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime().nullable(),
})
export type Passkey = z.infer<typeof passkeySchema>

/* ---------- Access tokens ---------- */

export const accessTokenSchema = z.object({
  id: z.uuid(),
  label: z.string(),
  canWrite: z.boolean(),
  createdAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime().nullable(),
})
export type AccessToken = z.infer<typeof accessTokenSchema>

export const accessTokenCreateSchema = z.object({
  label: z.string().trim().min(1).max(80),
  canWrite: z.boolean(),
})
export type AccessTokenCreate = z.infer<typeof accessTokenCreateSchema>

/** The only reply that ever holds the token itself. */
export const accessTokenCreatedSchema = accessTokenSchema.extend({ token: z.string() })
export type AccessTokenCreated = z.infer<typeof accessTokenCreatedSchema>

/* ---------- Check lists ---------- */

export const titleSchema = z.string().trim().min(1).max(200)
export const entryTextSchema = z.string().trim().min(1).max(1000)

export const entrySchema = z.object({
  id: z.uuid(),
  text: z.string(),
  checked: z.boolean(),
})
export type Entry = z.infer<typeof entrySchema>

export const sectionSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  entries: z.array(entrySchema),
})
export type Section = z.infer<typeof sectionSchema>

export const checklistSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  sections: z.array(sectionSchema),
})
export type Checklist = z.infer<typeof checklistSchema>

export const sectionProgressSchema = z.object({
  id: z.uuid(),
  total: z.number().int(),
  checked: z.number().int(),
})
export type SectionProgress = z.infer<typeof sectionProgressSchema>

export const checklistSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  sections: z.array(sectionProgressSchema),
})
export type ChecklistSummary = z.infer<typeof checklistSummarySchema>

export const titleBodySchema = z.object({ title: titleSchema })
export const entryCreateSchema = z.object({ text: entryTextSchema })
export const entryUpdateSchema = z
  .object({ text: entryTextSchema, checked: z.boolean() })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update')
export type EntryUpdate = z.infer<typeof entryUpdateSchema>

/** The full order of a check list: every section, and every entry within it. */
export const layoutSchema = z.object({
  sections: z.array(z.object({ id: z.uuid(), entryIds: z.array(z.uuid()) })),
})
export type Layout = z.infer<typeof layoutSchema>

export const sectionProgress = ({ id, entries }: Section): SectionProgress => ({
  id,
  total: entries.length,
  checked: entries.filter((entry) => entry.checked).length,
})

/** What a CSV import added. */
export const importResultSchema = z.object({
  lists: z.number().int(),
  entries: z.number().int(),
})
export type ImportResult = z.infer<typeof importResultSchema>
