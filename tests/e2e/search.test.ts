import { prisma } from '#app/utils/db.server.ts'
import { createPanel, expect, test } from '#tests/playwright-utils.ts'

async function insertKitchen(ownerId: string) {
	return prisma.panel.create({
		data: {
			...createPanel(),
			label: 'Main',
			location: 'Basement',
			breakerCount: 20,
			ownerId,
			breakers: {
				create: {
					position: 5,
					amperage: 20,
					label: 'Kitchen',
					fixtures: { create: [{ name: 'Disposal' }, { name: 'Fridge' }] },
				},
			},
		},
	})
}

test('Users can find a fixture’s breaker from any page', async ({
	page,
	login,
}) => {
	const user = await login()
	await insertKitchen(user.id)
	await page.goto(`/users/${user.username}/panels`)

	const searchbox = page.getByRole('searchbox', { name: 'Search your panels' })
	await searchbox.fill('disposal')
	await searchbox.press('Enter')

	await expect(page).toHaveURL('/search?search=disposal')
	await expect(page.getByRole('status')).toHaveText('1 match for “disposal”')
	const result = page.getByRole('link', { name: /^Disposal/ })
	await expect(result).toContainText('Kitchen · Main (Basement)')
	await expect(result).toContainText('Slot 5')

	// Results follow the text as it's typed, without filling up the history
	await searchbox.fill('hot tub')
	await expect(page.getByText('Nothing matches “hot tub”.')).toBeVisible()
	await searchbox.fill('fridge')
	await page.getByRole('link', { name: /^Fridge/ }).click()
	await expect(
		page
			.getByRole('complementary', { name: 'Selected slot' })
			.getByRole('heading', { name: 'Kitchen' }),
	).toBeVisible()
	await page.goBack()
	await expect(searchbox).toHaveValue('fridge')
	await page.goBack()
	await expect(page).toHaveURL(`/users/${user.username}/panels`)
})

test('Search opens from the header on a phone', async ({ page, login }) => {
	await page.setViewportSize({ width: 390, height: 844 })
	const user = await login()
	await insertKitchen(user.id)
	await page.goto('/')
	await page.getByRole('link', { name: 'Search your panels' }).click()
	const searchbox = page.getByRole('searchbox', { name: 'Search your panels' })
	await expect(searchbox).toBeFocused()
	await searchbox.fill('kitchen')
	await expect(page.getByRole('link', { name: /^Kitchen/ })).toContainText(
		'Disposal, Fridge',
	)
})

test('Search needs a signed-in user', async ({ page }) => {
	await page.goto('/')
	await expect(page.getByRole('searchbox')).toHaveCount(0)
	await page.goto('/search?search=disposal')
	await expect(page).toHaveURL(/\/login\?redirectTo=/)
})
