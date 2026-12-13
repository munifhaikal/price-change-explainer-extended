// The main journey: a supplier submits a price with a reason, the item manager approves it,
// and procurement sees the product re-costed with an explanation that cites the reason.
import { expect, test, type Page } from '@playwright/test'

const PW = 'Sample-Demo-2026!'
const REASON = `Nylon resin up 9% after the November 2026 plant outage (e2e ${Date.now()}).`

async function signIn(page: Page, email: string) {
  await page.goto('/login')
  await page.getByLabel('E-mail').fill(email)
  await page.getByLabel('Password').fill(PW)
  await page.getByRole('button', { name: 'Sign in' }).click()
}
async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/login/)
}

test('submit, approve, then see the re-costed product explained', async ({ page }) => {
  // supplier
  await signIn(page, 'harmoni.industrial@demo.test')
  await expect(page.getByRole('heading', { name: 'Submit a new price' })).toBeVisible()
  const item = page.getByLabel('Item')
  await item.selectOption({ index: 1 })
  const material = (await item.inputValue())
  await page.getByLabel('New price').fill('3.45')
  const d = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10)
  await page.getByLabel('Effective date').fill(d)
  // a vague reason is refused with a clear message
  await page.getByLabel(/Reason for the change/).fill('price increase')
  await page.getByRole('button', { name: 'Submit for approval' }).click()
  await expect(page.getByText(/say WHY the price changed/).first()).toBeVisible()
  await page.getByLabel(/Reason for the change/).fill(REASON)
  await page.getByRole('button', { name: 'Submit for approval' }).click()
  await expect(page.getByRole('status').filter({ hasText: /waiting for approval/ })).toBeVisible()
  await signOut(page)

  // item manager
  await signIn(page, 'manager@demo.test')
  await expect(page.getByRole('heading', { name: 'Approval queue' })).toBeVisible()
  const card = page.locator('.card', { hasText: REASON })
  await expect(card).toBeVisible()
  await card.getByRole('button', { name: 'Approve' }).click()
  await expect(page.locator('.card', { hasText: REASON })).toHaveCount(0)
  await signOut(page)

  // procurement
  await signIn(page, 'procurement@demo.test')
  await expect(page.getByRole('heading', { name: /cost change/ })).toBeVisible()
  const product = page.getByLabel('Product')
  const option = product.locator('option', { hasText: 'approved price' }).first()
  await product.selectOption(await option.getAttribute('value') as string)
  await page.getByLabel('Re-cost on').fill(new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10))
  await page.getByRole('button', { name: 'Show' }).click()
  await expect(page.getByText('Our total matches SAP exactly')).toBeVisible()
  await page.getByRole('button', { name: 'Explain with AI' }).click()
  const answer = page.locator('#answer')
  await expect(answer).toBeVisible({ timeout: 35000 })
  await expect(answer.getByText(REASON).first()).toBeVisible()
  await expect(answer.getByText(/HARMONI INDUSTRIAL/).first()).toBeVisible()
  expect(material).toMatch(/^\d+$/)
})

test('a supplier cannot open the item manager pages', async ({ page }) => {
  await signIn(page, 'anggun.packaging@demo.test')
  await expect(page.getByRole('heading', { name: 'Submit a new price' })).toBeVisible()
  await page.goto('/manager')
  await expect(page).toHaveURL(/supplier\/submit/)
  const r = await page.request.get('/api/manager/queue')
  expect(r.status()).toBe(403)
})

test('wrong password shows a plain message', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('E-mail').fill('manager@demo.test')
  await page.getByLabel('Password').fill('not-the-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('The e-mail or password is not right.')).toBeVisible()
})
