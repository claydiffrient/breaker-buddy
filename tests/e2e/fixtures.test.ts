import { prisma } from '#app/utils/db.server.ts'
import { createPanel, expect, test } from '#tests/playwright-utils.ts'

test('Users can add, rename, move and delete fixtures', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: {
			...createPanel(),
			label: 'Main',
			breakerCount: 20,
			ownerId: user.id,
			breakers: {
				create: [
					{ position: 1, amperage: 20, label: 'Kitchen' },
					{ position: 2, amperage: 15, label: 'Porch' },
				],
			},
		},
		include: { breakers: { orderBy: { position: 'asc' } } },
	})
	const [kitchen, porch] = panel.breakers
	await page.goto(
		`/users/${user.username}/panels/${panel.id}/breakers/${kitchen!.id}`,
	)
	await expect(
		page.getByRole('heading', { name: 'Slot 1 · Kitchen' }),
	).toBeVisible()

	await page.getByRole('button', { name: 'Add Fixture' }).click()
	let dialog = page.getByRole('dialog', { name: 'Add Fixture' })
	await dialog.getByRole('textbox', { name: 'Fixture Name' }).fill('Fridge')
	await dialog.getByRole('button', { name: 'Add Fixture' }).click()
	await expect(dialog).toBeHidden()
	await expect(
		page.getByRole('listitem').filter({ hasText: 'Fridge' }),
	).toBeVisible()

	// Rename it and move it to the porch breaker
	await page.getByRole('button', { name: 'Edit Fridge' }).click()
	dialog = page.getByRole('dialog', { name: 'Edit Fixture' })
	await dialog
		.getByRole('textbox', { name: 'Fixture Name' })
		.fill('Porch light')
	await dialog.getByRole('combobox', { name: 'Breaker' }).click()
	await page.getByRole('option', { name: 'Main · Slot 2 · Porch' }).click()
	await dialog.getByRole('button', { name: 'Save Fixture' }).click()
	await expect(dialog).toBeHidden()
	await expect(page.getByText('No fixtures on this breaker yet.')).toBeVisible()
	expect(
		await prisma.fixture.findMany({
			where: { breaker: { panel: { ownerId: user.id } } },
			select: { name: true, breakerId: true },
		}),
	).toEqual([{ name: 'Porch light', breakerId: porch!.id }])

	// Delete it from the porch breaker's page
	await page.goto(
		`/users/${user.username}/panels/${panel.id}/breakers/${porch!.id}`,
	)
	await page.getByRole('button', { name: 'Delete Porch light' }).click()
	await page
		.getByRole('dialog', { name: 'Delete Fixture' })
		.getByRole('button', { name: 'Delete Fixture' })
		.click()
	await expect(page.getByText('No fixtures on this breaker yet.')).toBeVisible()
	expect(
		await prisma.fixture.count({ where: { breakerId: kitchen!.id } }),
	).toBe(0)
	expect(await prisma.fixture.count({ where: { breakerId: porch!.id } })).toBe(
		0,
	)
})

test('Users can list what a breaker powers beside the panel', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: {
			...createPanel(),
			breakerCount: 20,
			ownerId: user.id,
			breakers: { create: { position: 1, amperage: 20, label: 'Kitchen' } },
		},
		include: { breakers: true },
	})
	await page.goto(`/users/${user.username}/panels/${panel.id}?slot=1`)
	const pane = page.getByRole('complementary', { name: 'Selected slot' })

	// Several in a row, without leaving the keyboard
	const add = pane.getByRole('textbox', { name: 'Add something it powers' })
	for (const name of ['Fridge', 'Disposal']) {
		await add.fill(name)
		await add.press('Enter')
		await expect(
			pane.getByRole('button', { name: `Edit ${name}` }),
		).toBeVisible()
		await expect(add).toHaveValue('')
		await expect(add).toBeFocused()
	}

	await pane.getByRole('button', { name: 'Delete Fridge' }).click()
	const dialog = page.getByRole('dialog', { name: 'Delete Fixture' })
	await dialog.getByRole('button', { name: 'Delete Fixture' }).click()
	await expect(dialog).toBeHidden()
	await expect(pane).toBeVisible()
	await expect(pane.getByText('Fridge')).toHaveCount(0)
	expect(
		await prisma.fixture.findMany({
			where: { breakerId: panel.breakers[0]!.id },
			select: { name: true },
		}),
	).toEqual([{ name: 'Disposal' }])
})

test('Fixtures cannot go on a feeder or on another user’s breaker', async ({
	page,
	login,
}) => {
	const user = await login()
	const garage = await prisma.panel.create({
		data: { ...createPanel(), label: 'Garage', ownerId: user.id },
	})
	const main = await prisma.panel.create({
		data: {
			...createPanel(),
			breakerCount: 20,
			ownerId: user.id,
			breakers: {
				create: [
					{
						position: 1,
						positionEnd: 3,
						poles: 2,
						amperage: 60,
						type: 'SUBPANEL_FEEDER',
						subpanelId: garage.id,
					},
					{
						position: 2,
						amperage: 20,
						fixtures: { create: { name: 'Lamp' } },
					},
				],
			},
		},
		include: { breakers: { include: { fixtures: true } } },
	})
	const feeder = main.breakers.find((b) => b.type === 'SUBPANEL_FEEDER')!
	const plain = main.breakers.find((b) => b.type === 'SINGLE_POLE')!
	const lamp = plain.fixtures[0]!
	const base = `/users/${user.username}/panels/${main.id}/breakers`

	// The feeder's page explains instead of offering to add fixtures
	await page.goto(`${base}/${feeder.id}`)
	await expect(page.getByText('This breaker feeds Garage.')).toBeVisible()
	await expect(page.getByRole('button', { name: 'Add Fixture' })).toHaveCount(0)

	const onFeeder = await page.request.post(`${base}/${feeder.id}`, {
		form: { intent: 'create-fixture', name: 'Nope' },
	})
	expect(onFeeder.status()).toBe(400)

	const moveToFeeder = await page.request.post(`${base}/${plain.id}`, {
		form: {
			intent: 'update-fixture',
			fixtureId: lamp.id,
			name: 'Lamp',
			breakerId: feeder.id,
		},
	})
	expect(moveToFeeder.status()).toBe(400)

	// Someone else's breaker, as a destination and as a page
	const other = await prisma.user.create({
		data: {
			email: `other-${lamp.id}@example.com`,
			username: `o${lamp.id.slice(-10)}`,
			panels: {
				create: {
					...createPanel(),
					breakers: { create: { position: 1, amperage: 20 } },
				},
			},
		},
		include: { panels: { include: { breakers: true } } },
	})
	try {
		const theirPanel = other.panels[0]!
		const theirBreaker = theirPanel.breakers[0]!
		const moveAway = await page.request.post(`${base}/${plain.id}`, {
			form: {
				intent: 'update-fixture',
				fixtureId: lamp.id,
				name: 'Lamp',
				breakerId: theirBreaker.id,
			},
		})
		expect(moveAway.status()).toBe(404)

		const theirPage = await page.goto(
			`/users/${user.username}/panels/${theirPanel.id}/breakers/${theirBreaker.id}`,
		)
		expect(theirPage?.status()).toBe(404)
	} finally {
		await prisma.user.delete({ where: { id: other.id } })
	}

	expect(
		await prisma.fixture.findMany({
			where: { breaker: { panel: { ownerId: user.id } } },
			select: { name: true, breakerId: true },
		}),
	).toEqual([{ name: 'Lamp', breakerId: plain.id }])
})

test('The breakers and fixtures lists and the mobile tab bar', async ({
	page,
	login,
}) => {
	const user = await login()
	await prisma.panel.create({
		data: {
			...createPanel(),
			label: 'Main',
			breakerCount: 20,
			ownerId: user.id,
			breakers: {
				create: {
					position: 4,
					amperage: 20,
					label: 'Bath',
					fixtures: { create: [{ name: 'Fan' }, { name: 'Vanity' }] },
				},
			},
		},
	})
	await page.setViewportSize({ width: 390, height: 844 })
	await page.goto(`/users/${user.username}/panels`)

	const tabs = page.getByRole('navigation', { name: 'Sections' })
	await tabs.getByRole('link', { name: 'Breakers' }).click()
	await expect(page).toHaveURL(`/users/${user.username}/breakers`)
	await expect(page.getByRole('link', { name: /Slot 4 · Bath/ })).toContainText(
		'2 fixtures',
	)

	await tabs.getByRole('link', { name: 'Fixtures' }).click()
	await expect(page).toHaveURL(`/users/${user.username}/fixtures`)
	await page.getByRole('link', { name: /Vanity/ }).click()
	await expect(
		page.getByRole('heading', { name: 'Slot 4 · Bath' }),
	).toBeVisible()
	await expect(tabs).toBeVisible()
})
