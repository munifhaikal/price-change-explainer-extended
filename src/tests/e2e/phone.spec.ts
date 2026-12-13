// The supplier form works on a phone-sized screen (PR-11).
import { expect, test } from '@playwright/test'

test('supplier form on a phone', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('E-mail').fill('taipei.thermal@demo.test')
  await page.getByLabel('Password').fill('Sample-Demo-2026!')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Submit a new price' })).toBeVisible()
  const width = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(width).toBeLessThanOrEqual(page.viewportSize()!.width + 1) // no sideways scrolling
  await expect(page.getByRole('button', { name: 'Submit for approval' })).toBeVisible()
})
