import { prisma } from '#app/utils/db.server.ts'
import { createPanel, expect, test } from '#tests/playwright-utils.ts'

test('A feeder too big for its subpanel is flagged but can be saved', async ({
	page,
	login,
}) => {
	const user = await login()
	const panelData = { ...createPanel(), breakerCount: 12, ownerId: user.id }
	const main = await prisma.panel.create({
		data: {
			...panelData,
			label: 'Main',
			panelAmperage: 200,
			defaultBreakerSize: 100,
		},
	})
	await prisma.panel.create({
		data: { ...panelData, label: 'Garage', panelAmperage: 100 },
	})
	await page.goto(`/users/${user.username}/panels/${main.id}?slot=1`)

	const pane = page.getByRole('complementary', { name: 'Selected slot' })
	const checks = pane.getByRole('group', { name: 'Size checks' })
	await pane.getByRole('combobox', { name: 'Breaker type' }).click()
	await page.getByRole('option', { name: 'Subpanel feeder' }).click()
	await expect(pane.getByRole('combobox', { name: 'Feeds panel' })).toHaveText(
		'Garage',
	)
	await expect(checks).toBeEmpty()

	// Shown before saving, and doesn't stop it
	await pane.getByRole('combobox', { name: 'Size' }).click()
	await page.getByRole('option', { name: '200 amps' }).click()
	await expect(checks).toContainText('200A feeder on a 100A panel')
	await pane.getByRole('button', { name: 'Add breaker' }).click()
	await expect(pane.getByRole('status')).toHaveText('Breaker added')

	await expect(
		page.getByRole('button', { name: /^Slot 1: 200A.*has a warning$/ }),
	).toBeVisible()
	await pane.getByRole('button', { name: 'Close' }).click()
	await page
		.getByRole('region', { name: 'Worth checking' })
		.getByRole('button', { name: /200A feeder on a 100A panel/ })
		.click()
	await expect(pane.getByRole('heading', { name: 'Garage' })).toBeVisible()
})

test('Watts and floor area give a load estimate', async ({ page, login }) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: {
			...createPanel(),
			label: 'Main',
			breakerCount: 12,
			panelAmperage: 100,
			ownerId: user.id,
			breakers: {
				create: {
					position: 1,
					positionEnd: 3,
					poles: 2,
					type: 'DOUBLE_POLE',
					amperage: 30,
					label: 'Car',
					fixtures: { create: { name: 'EV charger' } },
				},
			},
		},
	})
	await page.goto(`/users/${user.username}/panels/${panel.id}?slot=1`)
	const estimate = page.getByRole('region', { name: 'Load estimate' })
	await expect(estimate).toBeHidden()

	const pane = page.getByRole('complementary', { name: 'Selected slot' })
	await pane.getByRole('button', { name: 'Edit EV charger' }).click()
	const fixture = page.getByRole('dialog', { name: 'Edit Fixture' })
	await fixture.getByRole('spinbutton', { name: 'Watts' }).fill('7200')
	await fixture.getByRole('button', { name: 'Save Fixture' }).click()
	await expect(fixture).toBeHidden()
	await expect(pane.getByText('· 7,200 W')).toBeVisible()
	await expect(pane.getByText('30A is small for EV charger')).toBeVisible()
	await expect(estimate).toContainText('About 30A of the 100A panel rating')

	await page.getByRole('button', { name: 'Edit', exact: true }).click()
	const form = page.getByRole('dialog', { name: 'Edit Panel' })
	await form.getByRole('spinbutton', { name: /floor area/ }).fill('1500')
	await form.getByRole('button', { name: 'Save Changes' }).click()
	await expect(form).toBeHidden()
	// 4,500 + 4,500 + 9,000 = 18,000; 10,000 + 40% of 8,000 = 13,200 W
	await expect(estimate).toContainText('About 55A of the 100A panel rating')
	await expect(estimate).toContainText('not a code load calculation')
})
