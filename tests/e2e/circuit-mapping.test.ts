import { prisma } from '#app/utils/db.server.ts'
import { createPanel, expect, test } from '#tests/playwright-utils.ts'

test('Users can map a panel one breaker at a time', async ({ page, login }) => {
	await page.setViewportSize({ width: 390, height: 844 })
	const user = await login()
	const panel = await prisma.panel.create({
		data: {
			...createPanel(),
			label: 'Main',
			breakerCount: 6,
			layout: 'Odd | Even',
			ownerId: user.id,
			breakers: {
				create: [
					{ position: 1, amperage: 20 },
					{ position: 2, amperage: 15 },
					{ position: 3, amperage: 15 },
				],
			},
		},
	})
	const mapPath = `/users/${user.username}/panels/${panel.id}/map`

	await page.goto(`/users/${user.username}/panels/${panel.id}`)
	await page.getByRole('link', { name: 'Map circuits' }).click()
	const toFind = page.getByRole('region', { name: 'Still to find' })
	for (const name of ['Disposal', 'Fridge']) {
		await toFind.getByRole('textbox', { name: 'Name' }).fill(name)
		await toFind.getByRole('combobox', { name: 'Room' }).fill('Kitchen')
		await toFind.getByRole('button', { name: 'Add', exact: true }).click()
		await expect(toFind.getByRole('list', { name: 'Kitchen' })).toContainText(
			name,
		)
	}
	await page.getByRole('link', { name: 'Start with slot 1' }).click()

	// Switching off the breaker takes the Wi-Fi out too: the ticks survive
	await expect(
		page.getByRole('heading', { name: 'Turn off slot 1' }),
	).toBeVisible()
	await page.context().setOffline(true)
	await page.getByRole('checkbox', { name: 'Disposal' }).check()
	await page.getByRole('textbox', { name: 'Name' }).fill('Router')
	await page.getByRole('textbox', { name: 'Name' }).press('Enter')
	await page.getByRole('textbox', { name: 'Breaker label' }).fill('Counter')
	await page.getByRole('button', { name: 'Save and next' }).click()
	await expect(page.getByRole('alert')).toContainText('nothing was saved')
	await expect(page.getByRole('checkbox', { name: 'Disposal' })).toBeChecked()
	await page.context().setOffline(false)
	await page.getByRole('button', { name: 'Save and next' }).click()

	// Down the odd side first, then back for anything skipped
	await expect(
		page.getByRole('heading', {
			name: 'Turn slot 1 back on, then turn off slot 3',
		}),
	).toBeVisible()
	await expect(page.getByText('1 of 3 breakers mapped')).toBeVisible()
	await expect(page.getByText('1 thing still to find')).toBeVisible()
	await page.context().setOffline(true)
	await page.getByRole('link', { name: 'Skip' }).click()
	await expect(
		page.getByRole('heading', { name: 'Turn off slot 2' }),
	).toBeVisible()
	await page.context().setOffline(false)

	// The disposal was on the wrong breaker, and can be moved from here
	await page.getByText('On another breaker (2)').click()
	await page.getByRole('checkbox', { name: 'Disposal Slot 1' }).check()
	await page.getByRole('button', { name: 'Save and next' }).click()
	await expect(
		page.getByRole('heading', {
			name: 'Turn slot 2 back on, then turn off slot 3',
		}),
	).toBeVisible()

	// Nothing went dark, which still counts as mapped
	await page.getByRole('button', { name: 'Save and finish' }).click()
	await expect(page).toHaveURL(`${mapPath}?last=3`)
	await expect(page.getByRole('status')).toContainText(
		'Every breaker in Main is mapped',
	)
	await expect(toFind).toContainText('Fridge')
	await expect(page.getByRole('link', { name: /Slot 3/ })).toContainText(
		'Nothing found',
	)

	const breakers = await prisma.breaker.findMany({
		where: { panelId: panel.id },
		orderBy: { position: 'asc' },
		select: { label: true, fixtures: { select: { name: true } } },
	})
	expect(breakers).toEqual([
		{ label: 'Counter', fixtures: [{ name: 'Router' }] },
		{ label: null, fixtures: [{ name: 'Disposal' }] },
		{ label: null, fixtures: [] },
	])
})

test('Another user’s panel can’t be mapped', async ({ page, login }) => {
	const user = await login()
	const other = await prisma.user.create({
		data: {
			email: `other-${user.id}@example.com`,
			username: `o${user.id.slice(-10)}`,
			panels: { create: { ...createPanel(), label: 'Theirs' } },
		},
		include: { panels: true },
	})
	try {
		const response = await page.goto(
			`/users/${user.username}/panels/${other.panels[0]!.id}/map`,
		)
		expect(response?.status()).toBe(404)
	} finally {
		await prisma.user.delete({ where: { id: other.id } })
	}
})
