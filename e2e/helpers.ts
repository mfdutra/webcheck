import { randomInt, randomUUID } from 'node:crypto'
import { type CDPSession, expect, type Page } from '@playwright/test'

/** The first 60 bits of an address. Add one hex digit and `::1` to complete it. */
export const randomIpBlock = () =>
  `2001:db8:${randomInt(0x10000).toString(16)}:${randomInt(1, 0x1000).toString(16)}`

/** Pretends to connect from this address, as the server trusts proxies on this machine. */
export const connectFrom = (page: Page, address: string) =>
  page.setExtraHTTPHeaders({ 'X-Forwarded-For': address })

/** Adds a virtual platform authenticator that approves every request. */
export const addAuthenticator = async (page: Page) => {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  // Each test gets its own address, since sign-ups are limited per address.
  await connectFrom(page, `${randomIpBlock()}0::1`)
  return { cdp, authenticatorId: await plugIn(cdp) }
}

export const plugIn = async (cdp: CDPSession) =>
  (
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    })
  ).authenticatorId

export const signUp = async (page: Page, name = `Ada ${randomUUID()}`) => {
  await page.goto('./')
  await page.getByRole('button', { name: 'Create an account' }).click()
  await page.getByLabel('Your name').fill(name)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'Your lists' })).toBeVisible()
}

export const addItem = async (page: Page, field: string, text: string) => {
  await page.getByPlaceholder(field, { exact: true }).fill(text)
  await page.getByPlaceholder(field, { exact: true }).press('Enter')
}

/** Creates a list and leaves the page on its editor. */
export const createList = async (page: Page, title: string, sections: Record<string, string[]>) => {
  await addItem(page, 'New list name', title)
  await expect(page.getByLabel('List name')).toHaveValue(title)
  for (const [section, entries] of Object.entries(sections)) {
    await addItem(page, 'New section name', section)
    for (const entry of entries) await addItem(page, `Add an entry to ${section}`, entry)
    await expect(entryFields(page, section)).toHaveCount(entries.length)
  }
}

export const entryFields = (page: Page, section: string) =>
  page.getByRole('region', { name: section, exact: true }).getByLabel('Entry', { exact: true })

export const entryTexts = (page: Page, section: string) =>
  entryFields(page, section).evaluateAll((inputs) =>
    inputs.map((input) => (input as HTMLInputElement).value),
  )
