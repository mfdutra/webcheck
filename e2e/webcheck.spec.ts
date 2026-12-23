import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import {
  addAuthenticator,
  connectFrom,
  createList,
  entryTexts,
  plugIn,
  randomIpBlock,
  signUp,
} from './helpers.ts'

test('sign up, run a list, reset it, and sign back in', async ({ page }) => {
  await addAuthenticator(page)
  await signUp(page)
  await createList(page, 'Weekend trip', { Clothes: ['Socks', 'Jacket'], Tech: ['Charger'] })
  await page.getByRole('link', { name: 'Done' }).click()

  await page.getByRole('checkbox', { name: 'Socks' }).click()
  await expect(page.getByRole('checkbox', { name: 'Socks' })).toBeChecked()
  await page.getByRole('checkbox', { name: 'Charger' }).click()
  await expect(page.getByRole('checkbox', { name: 'Charger' })).toBeChecked()
  await expect(page.getByRole('status')).toHaveText('2 of 3 checked')
  await page.waitForLoadState('networkidle')
  await page.reload()
  await expect(page.getByRole('checkbox', { name: 'Socks' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Jacket' })).not.toBeChecked()

  await page.getByRole('checkbox', { name: 'Jacket' }).click()
  await expect(page.getByRole('checkbox', { name: 'Jacket' })).toBeChecked()
  await expect(page.getByRole('status')).toHaveText('All done')
  await page.getByRole('button', { name: 'Reset' }).click()
  await expect(page.getByRole('status')).toHaveText('0 of 3 checked')

  await page.getByRole('link', { name: 'Account' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('button', { name: 'Sign in with a passkey' }).click()
  await expect(page.getByRole('link', { name: /Weekend trip.*0 of 3 checked/ })).toBeVisible()
})

test('rapid ticks all stick', async ({ page }) => {
  await addAuthenticator(page)
  await signUp(page)
  const entries = Array.from({ length: 8 }, (_, index) => `Item ${index}`)
  await createList(page, 'Fast', { All: entries })
  await page.getByRole('link', { name: 'Done' }).click()
  await page.getByRole('checkbox').first().waitFor()
  await page.evaluate(() =>
    document.querySelectorAll<HTMLInputElement>('.entry input').forEach((input) => input.click()),
  )
  await expect(page.getByRole('status')).toHaveText('All done')
  await page.waitForLoadState('networkidle')
  await page.reload()
  await expect(page.getByRole('status')).toHaveText('All done')
})

test('reorder entries by dragging and by keyboard, and move sections', async ({ page }) => {
  await addAuthenticator(page)
  await signUp(page)
  await createList(page, 'Order', { First: ['one', 'two', 'three'], Second: ['four'], Third: [] })

  const drag = async (entry: string, onto: string) => {
    const box = async (name: string) =>
      (await page.getByRole('button', { name: `Move ${name}`, exact: true }).boundingBox())!
    const [from, to] = [await box(entry), await box(onto)]
    await page.mouse.move(from.x + 20, from.y + 20)
    await page.mouse.down()
    await page.mouse.move(to.x + 20, to.y + 22, { steps: 15 })
    await page.mouse.up()
  }

  await drag('three', 'one')
  await expect.poll(() => entryTexts(page, 'First')).toEqual(['three', 'one', 'two'])
  await drag('one', 'four')
  await expect.poll(() => entryTexts(page, 'First')).toEqual(['three', 'two'])
  await expect.poll(async () => (await entryTexts(page, 'Second')).toSorted()).toEqual(['four', 'one'])
  const second = await entryTexts(page, 'Second')

  // Straight after the drop, on purpose: it must build on the unsaved move.
  await page.getByRole('button', { name: 'Move three', exact: true }).focus()
  await page.keyboard.press('Space')
  await page.waitForTimeout(100)
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(300)
  await page.keyboard.press('Space')
  await expect.poll(() => entryTexts(page, 'First')).toEqual(['two', 'three'])

  await page.getByRole('button', { name: 'Move Third up' }).click()
  await page.waitForLoadState('networkidle')
  await page.reload()
  await expect.poll(() => entryTexts(page, 'First')).toEqual(['two', 'three'])
  expect(await entryTexts(page, 'Second')).toEqual(second)
  await expect(page.getByLabel('Section name', { exact: true })).toHaveCount(3)
  expect(
    await page
      .getByLabel('Section name', { exact: true })
      .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value)),
  ).toEqual(['First', 'Third', 'Second'])
})

test('opened lists stay readable offline, and only readable', async ({ page, context }) => {
  await addAuthenticator(page)
  await signUp(page)
  await createList(page, 'Offline list', { Only: ['Torch'] })
  await page.getByRole('link', { name: 'Done' }).click()
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.waitForTimeout(1500) // The offline copy is written at most once a second.

  await context.setOffline(true)
  await page.reload()
  await expect(page.getByText('can’t be reached')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Torch' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Reset' })).toBeDisabled()
  await page.getByRole('link', { name: 'All lists' }).click()
  await expect(page.getByRole('link', { name: /Offline list/ })).toBeVisible()

  await context.setOffline(false)
  await expect(page.getByText('can’t be reached')).toBeHidden({ timeout: 8000 })
  await page.getByRole('link', { name: /Offline list/ }).click()
  await page.getByRole('checkbox', { name: 'Torch' }).click()
  await expect(page.getByRole('checkbox', { name: 'Torch' })).toBeChecked()
  await expect(page.getByRole('status')).toHaveText('All done')
})

test('a failed tick rolls back', async ({ page }) => {
  await addAuthenticator(page)
  await signUp(page)
  await createList(page, 'Flaky', { Only: ['Torch'] })
  await page.getByRole('link', { name: 'Done' }).click()
  await page.route('**/api/entries/*', (route) => route.abort())
  await page.getByRole('checkbox', { name: 'Torch' }).click()
  await expect(page.getByText('Could not reach the server')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Torch' })).not.toBeChecked()
})

test('add a second passkey, then remove the first', async ({ page }) => {
  const { cdp, authenticatorId } = await addAuthenticator(page)
  await signUp(page)
  await page.getByRole('link', { name: 'Account' }).click()
  await expect(page.getByLabel('Passkey name')).toHaveValue('Passkey 1')
  await expect(page.getByRole('button', { name: /^Remove/ })).toHaveCount(0)

  await page.getByRole('button', { name: 'Add a passkey' }).click()
  await expect(page.getByText('already has a passkey')).toBeVisible()

  await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId })
  await plugIn(cdp)
  await page.getByRole('button', { name: 'Add a passkey' }).click()
  await expect(page.getByLabel('Passkey name')).toHaveCount(2)
  await page.getByRole('button', { name: 'Remove Passkey 1' }).click()
  await page.getByRole('button', { name: 'Remove passkey', exact: true }).click()
  await expect(page.getByLabel('Passkey name')).toHaveCount(1)

  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('button', { name: 'Sign in with a passkey' }).click()
  await expect(page.getByRole('heading', { name: 'Your lists' })).toBeVisible()
})

test('export lists to CSV and import them again', async ({ page }) => {
  await addAuthenticator(page)
  await signUp(page)
  await createList(page, 'Trip', { Clothes: ['Socks', 'Hat'] })
  await page.getByRole('link', { name: 'Done' }).click()
  await page.getByRole('checkbox', { name: 'Hat' }).click()
  await expect(page.getByRole('status')).toHaveText('1 of 2 checked')
  await page.waitForLoadState('networkidle')
  await page.getByRole('link', { name: 'Account' }).click()

  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export CSV' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/^webcheck-\d{4}-\d\d-\d\d\.csv$/)

  const choose = async (file: string | { name: string; mimeType: string; buffer: Buffer }) => {
    const choosing = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Import CSV' }).click()
    await (await choosing).setFiles(file)
  }
  await choose({ name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from('nonsense') })
  await expect(page.getByText('The first row must have the columns')).toBeVisible()
  await choose(await download.path())
  await expect(page.getByText('Imported 1 list with 2 entries.')).toBeVisible()

  await page.getByRole('link', { name: 'All lists' }).click()
  await expect(page.getByRole('link', { name: /Trip.*1 of 2 checked/ })).toHaveCount(2)
})

test('create an access token, use it, and remove it', async ({ page, baseURL }) => {
  await addAuthenticator(page)
  await signUp(page)
  await page.getByRole('link', { name: 'Account' }).click()
  const address = page.getByLabel('Address', { exact: true })
  await expect(address).toHaveValue(`${baseURL}mcp`)

  await page.getByLabel('Token name').fill('My assistant')
  await page.getByLabel('Allow it to create lists').check()
  await page.getByRole('button', { name: 'Create access token' }).click()
  const token = await page.getByLabel('New access token', { exact: true }).inputValue()
  const callTool = () =>
    page.request.post(`${baseURL}mcp`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream' },
      data: {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'create_checklist', arguments: { title: 'From an assistant', sections: [] } },
      },
    })
  expect((await callTool()).status()).toBe(200)

  await page.getByRole('button', { name: 'Done' }).click()
  await page.reload()
  await expect(page.getByText(/Can change lists.*Last used/)).toBeVisible()
  await expect(page.getByLabel('New access token', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Remove My assistant' }).click()
  await page.getByRole('button', { name: 'Remove token', exact: true }).click()
  await expect(page.getByText('My assistant')).toHaveCount(0)
  expect((await callTool()).status()).toBe(401)

  await page.getByRole('link', { name: 'All lists' }).click()
  await expect(page.getByRole('link', { name: /From an assistant/ })).toBeVisible()
})

test('asks for nothing outside its base path', async ({ page, baseURL }) => {
  const requested: string[] = []
  page.on('request', (request) => requested.push(request.url()))
  await addAuthenticator(page)
  await signUp(page)
  await createList(page, 'Trip', { Clothes: ['Socks'] })
  await page.reload()
  await expect(page.getByLabel('List name')).toHaveValue('Trip')
  await page.getByRole('link', { name: 'WebCheck' }).click()
  await expect(page).toHaveURL(baseURL!)

  const registration = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)
  expect(registration).toBe(baseURL)
  const manifestUrl = await page.locator('link[rel=manifest]').evaluate((link) => (link as HTMLLinkElement).href)
  const manifest = await (await page.request.get(manifestUrl)).json()
  expect(new URL(manifest.start_url, manifestUrl).href).toBe(baseURL)
  expect(new URL(manifest.scope, manifestUrl).href).toBe(baseURL)
  expect((await page.request.get(new URL(manifest.icons[0].src, manifestUrl).href)).ok()).toBe(true)

  expect(requested.length).toBeGreaterThan(5)
  expect(requested.filter((url) => !url.startsWith(baseURL!))).toEqual([])
})

test('refuses a name that is already taken', async ({ page }) => {
  const { cdp, authenticatorId } = await addAuthenticator(page)
  const name = `Grace ${randomUUID()}`
  await signUp(page, name)
  await page.getByRole('link', { name: 'Account' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()

  await page.getByRole('button', { name: 'Create an account' }).click()
  await page.getByLabel('Your name').fill(name.toUpperCase())
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('alert')).toHaveText(/already taken/)
  const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId })
  expect(credentials).toHaveLength(1)

  await page.getByLabel('Your name').fill(`${name} II`)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'Your lists' })).toBeVisible()
})

test('limits new accounts per network', async ({ page }) => {
  const { cdp, authenticatorId } = await addAuthenticator(page)
  const block = randomIpBlock()
  const signUpFrom = async (address: string) => {
    // The virtual authenticator only has room for three passkeys.
    await cdp.send('WebAuthn.clearCredentials', { authenticatorId })
    await page.context().clearCookies()
    await connectFrom(page, address)
    await signUp(page)
  }
  for (const digit of [1, 2, 3, 4, 5]) await signUpFrom(`${block}${digit}::1`)

  await page.context().clearCookies()
  await connectFrom(page, `${block}6::1`)
  await page.goto('./')
  await page.getByRole('button', { name: 'Create an account' }).click()
  await page.getByLabel('Your name').fill('One too many')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('alert')).toHaveText(/Too many accounts.*minutes/)

  // Signing in still works, and so does signing up from elsewhere.
  await page.getByRole('button', { name: 'I already have an account' }).click()
  await page.getByRole('button', { name: 'Sign in with a passkey' }).click()
  await expect(page.getByRole('heading', { name: 'Your lists' })).toBeVisible()
  await signUpFrom(`${randomIpBlock()}0::1`)
})
