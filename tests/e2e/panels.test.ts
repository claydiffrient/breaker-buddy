import { type Page } from '@playwright/test'
import { prisma } from '#app/utils/db.server.ts'
import {
	createPanel,
	createUser,
	expect,
	test as base,
} from '#tests/playwright-utils.ts'

const test = base.extend<{
	/** A second user, with no session, who owns data the logged-in user must not reach */
	insertOtherUser(): Promise<{ id: string; username: string }>
}>({
	insertOtherUser: async ({}, use) => {
		const ids: string[] = []
		await use(async () => {
			const user = await prisma.user.create({
				data: createUser(),
				select: { id: true, username: true },
			})
			ids.push(user.id)
			return user
		})
		await prisma.user.deleteMany({ where: { id: { in: ids } } })
	},
})

/** The pane beside the panel drawing, which edits the slot picked in it */
function selectedSlot(page: Page) {
	return page.getByRole('complementary', { name: 'Selected slot' })
}

async function removeBreaker(page: Page) {
	await selectedSlot(page)
		.getByRole('button', { name: 'Remove breaker' })
		.click()
	await page
		.getByRole('dialog', { name: 'Remove this breaker?' })
		.getByRole('button', { name: 'Remove breaker' })
		.click()
}

test('Users can create a panel', async ({ page, login }) => {
	const user = await login()
	await page.goto(`/users/${user.username}/panels`)

	await page.getByRole('button', { name: /add panel/i }).click()
	await page.getByRole('textbox', { name: /^name$/i }).fill('Main Panel')
	await page.getByRole('button', { name: /create panel/i }).click()

	await expect(page).toHaveURL(
		new RegExp(`/users/${user.username}/panels/[^/]+$`),
	)
	await expect(page.getByRole('heading', { name: 'Main Panel' })).toBeVisible()

	const panel = await prisma.panel.findFirstOrThrow({
		where: { ownerId: user.id },
	})
	expect(panel).toMatchObject({
		label: 'Main Panel',
		orientation: 'vertical',
		rows: 2,
		breakerCount: 20,
		layout: 'Odd | Even',
		panelAmperage: 200,
		defaultBreakerSize: 20,
	})
})

test('Users can mark a breaker as GFCI, AFCI or dual function', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: {
			...createPanel(),
			breakerCount: 20,
			defaultBreakerSize: 20,
			ownerId: user.id,
		},
	})
	await page.goto(`/users/${user.username}/panels/${panel.id}`)

	await page.getByRole('button', { name: 'Slot 1: empty' }).click()
	const pane = selectedSlot(page)
	await pane.getByRole('textbox', { name: 'Label' }).fill('Bathroom')
	await pane.getByRole('checkbox', { name: 'GFCI' }).check()
	await pane.getByRole('button', { name: 'Add breaker' }).click()
	await expect(pane.getByRole('status')).toHaveText('Breaker added')

	const slot = page.getByRole('button', { name: /^Slot 1: / })
	await expect(slot).toHaveAccessibleName('Slot 1: 20A, Bathroom, GFCI, in use')
	await expect(slot).toContainText('GFCI')
	await expect
		.poll(() =>
			prisma.breaker.findFirst({
				where: { panelId: panel.id, position: 1 },
				select: { gfci: true, afci: true },
			}),
		)
		.toEqual({ gfci: true, afci: false })

	// Adding AFCI makes it a dual-function breaker
	await expect(pane.getByRole('checkbox', { name: 'GFCI' })).toBeChecked()
	await pane.getByRole('checkbox', { name: 'AFCI' }).check()
	await pane.getByRole('button', { name: 'Save' }).click()
	await expect(pane.getByRole('status')).toHaveText('Saved')

	await expect(slot).toContainText('GFCI + AFCI')
	await expect
		.poll(() =>
			prisma.breaker.findFirst({
				where: { panelId: panel.id, position: 1 },
				select: { gfci: true, afci: true },
			}),
		)
		.toEqual({ gfci: true, afci: true })
})

test('Invalid panel submissions are rejected', async ({ page, login }) => {
	const user = await login()

	const response = await page.request.post(
		`/users/${user.username}/panels?index`,
		{
			form: {
				label: 'Bad Panel',
				orientation: 'diagonal',
				breakerCount: 'abc',
				layout: 'Odd | Even',
				panelAmperage: '200',
				defaultBreakerSize: '20',
			},
			maxRedirects: 0,
		},
	)

	expect(response.status()).toBe(400)
	expect(
		await prisma.panel.findFirst({ where: { ownerId: user.id } }),
	).toBeNull()
})

test('Users can add, edit, and remove a breaker', async ({ page, login }) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: {
			...createPanel(),
			breakerCount: 20,
			defaultBreakerSize: 20,
			ownerId: user.id,
		},
	})
	await page.goto(`/users/${user.username}/panels/${panel.id}`)

	// Add a breaker in slot 1
	await page.getByRole('button', { name: 'Slot 1: empty' }).click()
	const pane = selectedSlot(page)
	await expect(pane.getByRole('textbox', { name: 'Label' })).toBeFocused()
	await page.keyboard.type('Kitchen Outlets')
	// In use unless it's marked as a spare
	await expect(pane.getByRole('checkbox', { name: /in use/i })).toBeChecked()
	await pane.getByRole('button', { name: 'Add breaker' }).click()
	await expect(pane.getByRole('status')).toHaveText('Breaker added')

	await expect
		.poll(() =>
			prisma.breaker.findFirst({
				where: { panelId: panel.id, position: 1 },
				select: { label: true, isOccupied: true },
			}),
		)
		.toEqual({ label: 'Kitchen Outlets', isOccupied: true })

	// The slot stays open; pressing Enter in the label saves
	await expect(
		page.getByRole('button', {
			name: 'Slot 1: 20A, Kitchen Outlets, in use',
		}),
	).toHaveAttribute('aria-pressed', 'true')
	const label = pane.getByRole('textbox', { name: 'Label' })
	await label.fill('Kitchen Lights')
	await label.press('Enter')
	await expect(pane.getByRole('status')).toHaveText('Saved')

	await expect
		.poll(async () => {
			const breaker = await prisma.breaker.findFirst({
				where: { panelId: panel.id, position: 1 },
				select: { label: true },
			})
			return breaker?.label
		})
		.toBe('Kitchen Lights')

	await removeBreaker(page)
	await expect(pane.getByRole('status')).toHaveText('Breaker removed')
	await expect(pane.getByRole('heading', { name: 'Add breaker' })).toBeVisible()

	await expect
		.poll(() => prisma.breaker.count({ where: { panelId: panel.id } }))
		.toBe(0)
})

test('Users can remove a breaker that is not in use', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: { ...createPanel(), breakerCount: 20, ownerId: user.id },
	})
	await prisma.breaker.create({
		data: { position: 2, amperage: 30, isOccupied: false, panelId: panel.id },
	})
	await page.goto(`/users/${user.username}/panels/${panel.id}`)

	await page.getByRole('button', { name: 'Slot 2: 30A, not in use' }).click()
	const pane = selectedSlot(page)
	await removeBreaker(page)
	await expect(pane.getByRole('status')).toHaveText('Breaker removed')

	await expect
		.poll(() => prisma.breaker.count({ where: { panelId: panel.id } }))
		.toBe(0)
})

test('Pressing Enter in the breaker form saves it, and removing asks first', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: {
			...createPanel(),
			breakerCount: 20,
			ownerId: user.id,
			breakers: {
				create: {
					position: 1,
					amperage: 20,
					label: 'Kitchen',
					fixtures: { create: [{ name: 'Fridge' }, { name: 'Kettle' }] },
				},
			},
		},
	})
	await page.goto(`/users/${user.username}/panels/${panel.id}`)

	await page.getByRole('button', { name: /^Slot 1: / }).click()
	const pane = selectedSlot(page)
	const label = pane.getByRole('textbox', { name: 'Label' })
	await label.fill('Kitchen Outlets')
	await label.press('Enter')
	await expect(
		page.getByRole('button', { name: /^Slot 1: .*Kitchen Outlets/ }),
	).toBeVisible()
	expect(
		await prisma.breaker.findMany({
			where: { panelId: panel.id },
			select: { label: true, _count: { select: { fixtures: true } } },
		}),
	).toEqual([{ label: 'Kitchen Outlets', _count: { fixtures: 2 } }])

	// Removing says what goes with the breaker, and can be backed out of
	await pane.getByRole('button', { name: 'Remove breaker' }).click()
	const confirm = page.getByRole('dialog', { name: 'Remove this breaker?' })
	await expect(confirm).toContainText(
		'This deletes Slot 1 · Kitchen Outlets and its 2 fixtures.',
	)
	await confirm.getByRole('button', { name: 'Keep breaker' }).click()
	await expect(confirm).toBeHidden()
	await expect(pane).toBeVisible()
	expect(await prisma.breaker.count({ where: { panelId: panel.id } })).toBe(1)
})

test('Breaker positions must fall within the panel', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: { ...createPanel(), breakerCount: 20, ownerId: user.id },
	})

	const response = await page.request.post(
		`/users/${user.username}/panels/${panel.id}`,
		{ form: { intent: 'create', position: '21', amperage: '20' } },
	)

	expect(response.status()).toBe(400)
	expect(
		await prisma.breaker.findFirst({ where: { panelId: panel.id } }),
	).toBeNull()
})

test('Users cannot change breakers on panels they do not own', async ({
	page,
	login,
	insertOtherUser,
}) => {
	const user = await login()
	const myPanel = await prisma.panel.create({
		data: { ...createPanel(), ownerId: user.id },
	})

	const otherUser = await insertOtherUser()
	const otherPanel = await prisma.panel.create({
		data: { ...createPanel(), ownerId: otherUser.id },
	})
	const otherBreaker = await prisma.breaker.create({
		data: {
			position: 1,
			amperage: 20,
			label: 'Not yours',
			isOccupied: true,
			panelId: otherPanel.id,
		},
	})

	// Posting another user's breaker ID through your own panel
	const updateResponse = await page.request.post(
		`/users/${user.username}/panels/${myPanel.id}`,
		{
			form: {
				intent: 'update',
				breakerId: otherBreaker.id,
				amperage: '100',
				label: 'Changed',
			},
		},
	)
	expect(updateResponse.status()).toBe(404)

	const deleteResponse = await page.request.post(
		`/users/${user.username}/panels/${myPanel.id}`,
		{ form: { intent: 'delete', breakerId: otherBreaker.id } },
	)
	expect(deleteResponse.status()).toBe(404)

	// Posting directly to the other user's panel, under either username
	for (const username of [user.username, otherUser.username]) {
		const directDelete = await page.request.post(
			`/users/${username}/panels/${otherPanel.id}`,
			{ form: { intent: 'delete', breakerId: otherBreaker.id } },
		)
		expect(directDelete.status()).toBe(404)

		const directCreate = await page.request.post(
			`/users/${username}/panels/${otherPanel.id}`,
			{ form: { intent: 'create', position: '2', amperage: '20' } },
		)
		expect(directCreate.status()).toBe(404)
	}

	expect(
		await prisma.breaker.findMany({
			where: { panelId: otherPanel.id },
			select: { label: true, amperage: true },
		}),
	).toEqual([{ label: 'Not yours', amperage: 20 }])
})

test('New users see an empty panel list', async ({ page, login }) => {
	const user = await login()
	await page.goto(`/users/${user.username}/panels`)

	await expect(page.getByText('No panels created yet')).toBeVisible()
})

test('The panel list shows only your panels and opens one', async ({
	page,
	login,
	insertOtherUser,
}) => {
	const user = await login()
	const older = await prisma.panel.create({
		data: { ...createPanel(), label: 'Garage Panel', ownerId: user.id },
	})
	await prisma.panel.create({
		data: {
			...createPanel(),
			label: 'Main Panel',
			breakerCount: 42,
			panelAmperage: 225,
			ownerId: user.id,
		},
	})
	const otherUser = await insertOtherUser()
	await prisma.panel.create({
		data: { ...createPanel(), label: 'Neighbor Panel', ownerId: otherUser.id },
	})
	// Touch the older panel so it sorts first (most recently updated)
	await prisma.panel.update({
		where: { id: older.id },
		data: { label: 'Garage Subpanel' },
	})

	await page.goto(`/users/${user.username}/panels`)

	const cards = page.getByRole('link', { name: /click to manage breakers/i })
	await expect(cards).toHaveCount(2)
	await expect(cards.nth(0)).toContainText('Garage Subpanel')
	await expect(cards.nth(1)).toContainText('Main Panel')
	await expect(cards.nth(1)).toContainText('0 breakers in 42 slots')
	await expect(cards.nth(1)).toContainText('225 amps')
	await expect(page.getByText('Neighbor Panel')).toHaveCount(0)

	await cards.nth(0).click()
	await expect(page).toHaveURL(`/users/${user.username}/panels/${older.id}`)
	await expect(
		page.getByRole('heading', { name: 'Garage Subpanel' }),
	).toBeVisible()

	await page.getByRole('link', { name: /back to panels/i }).click()
	await expect(page).toHaveURL(`/users/${user.username}/panels`)
})

test('The panel page shows its details, slots, and breakers', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: {
			label: 'Basement Panel',
			orientation: 'horizontal',
			rows: 1,
			breakerCount: 8,
			layout: 'Odd | Even',
			panelAmperage: 150,
			defaultBreakerSize: 15,
			ownerId: user.id,
			breakers: {
				create: [
					{ position: 3, amperage: 30, label: 'Dryer', isOccupied: true },
					{ position: 1, amperage: 15, isOccupied: false },
				],
			},
		},
	})

	await page.goto(`/users/${user.username}/panels/${panel.id}`)

	await expect(
		page.getByRole('heading', { name: 'Basement Panel' }),
	).toBeVisible()
	await expect(page.getByText('150A · 6 slots free')).toBeVisible()

	// Every slot is rendered, filled or empty
	await expect(page.getByRole('button', { name: /^Slot \d+:/ })).toHaveCount(8)
	await expect(
		page.getByRole('button', { name: 'Slot 3: 30A, Dryer, in use' }),
	).toBeVisible()
	await expect(
		page.getByRole('button', { name: 'Slot 1: 15A, not in use' }),
	).toBeVisible()
	await expect(
		page.getByRole('button', { name: 'Slot 8: empty' }),
	).toBeVisible()

	// Each breaker shows its label and size
	await expect(page.getByRole('button', { name: /^Slot 3:/ })).toHaveText(
		/Dryer.*30/,
	)
})

test('Slots can be opened by link, keyboard and pointer', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await prisma.panel.create({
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
						type: 'DOUBLE_POLE',
						amperage: 30,
						label: 'Dryer',
					},
					{ position: 2, amperage: 15, label: 'Porch' },
				],
			},
		},
	})
	const path = `/users/${user.username}/panels/${panel.id}`
	const pane = selectedSlot(page)

	// Either slot of a 2-pole breaker opens it
	await page.goto(`${path}?slot=3`)
	await expect(pane.getByRole('heading', { name: 'Dryer' })).toBeVisible()
	await expect(pane.getByText('Slots 1–3')).toBeVisible()

	// Picking another slot replaces it; Escape closes the pane and returns focus
	const porch = page.getByRole('button', { name: /^Slot 2:/ })
	await porch.click()
	await expect(pane.getByRole('heading', { name: 'Porch' })).toBeVisible()
	await expect(page).toHaveURL(`${path}?slot=2`)
	await page.keyboard.press('Escape')
	await expect(page).toHaveURL(path)
	await expect(porch).toBeFocused()

	// Unsaved changes aren't dropped without asking
	await porch.click()
	await pane.getByRole('textbox', { name: 'Label' }).fill('Back porch')
	page.once('dialog', (dialog) => dialog.dismiss())
	await page.getByRole('button', { name: /^Slot 1:/ }).click()
	await expect(pane.getByRole('textbox', { name: 'Label' })).toHaveValue(
		'Back porch',
	)
	page.once('dialog', (dialog) => dialog.accept())
	await page.getByRole('button', { name: /^Slot 1:/ }).click()
	await expect(pane.getByRole('heading', { name: 'Dryer' })).toBeVisible()

	// A slot that isn't in the panel opens nothing
	await page.goto(`${path}?slot=99`)
	await expect(pane.getByText(/^Pick a breaker/)).toBeVisible()
})

test('Orientation decides which way the slots run', async ({ page, login }) => {
	const user = await login()
	for (const orientation of ['vertical', 'horizontal']) {
		const panel = await prisma.panel.create({
			data: {
				...createPanel(),
				orientation,
				layout: 'Odd | Even',
				breakerCount: 6,
				ownerId: user.id,
			},
		})
		await page.goto(`/users/${user.username}/panels/${panel.id}`)
		const slot = async (n: number) => {
			const box = await page
				.getByRole('button', { name: `Slot ${n}: empty` })
				.boundingBox()
			return box!
		}
		const [one, two, three] = [await slot(1), await slot(2), await slot(3)]
		if (orientation === 'vertical') {
			// Odd slots down the left, even slots down the right
			expect(three.x).toBe(one.x)
			expect(three.y).toBeGreaterThan(one.y)
			expect(two.y).toBe(one.y)
			expect(two.x).toBeGreaterThan(one.x)
		} else {
			// Odd slots along the top, even slots below
			expect(three.y).toBe(one.y)
			expect(three.x).toBeGreaterThan(one.x)
			expect(two.x).toBe(one.x)
			expect(two.y).toBeGreaterThan(one.y)
		}
	}
})

test('On a phone, the picked slot stays visible above the editing pane', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: {
			...createPanel(),
			orientation: 'vertical',
			breakerCount: 20,
			ownerId: user.id,
		},
	})
	await page.setViewportSize({ width: 390, height: 844 })
	await page.goto(`/users/${user.username}/panels/${panel.id}`)

	const slot = page.getByRole('button', { name: 'Slot 19: empty' })
	await slot.click()
	const pane = selectedSlot(page)
	await expect(pane.getByRole('heading', { name: 'Add breaker' })).toBeVisible()
	await expect
		.poll(async () => {
			const [slotBox, paneBox] = await Promise.all([
				slot.boundingBox(),
				pane.boundingBox(),
			])
			return slotBox!.y >= 0 && slotBox!.y + slotBox!.height <= paneBox!.y
		})
		.toBe(true)
})

test('The add panel form shows validation errors', async ({ page, login }) => {
	const user = await login()
	await page.goto(`/users/${user.username}/panels`)

	await page.getByRole('button', { name: /add panel/i }).click()
	const dialog = page.getByRole('dialog', { name: 'Add New Panel' })
	// Whitespace gets past the browser's required check but not the server's
	await dialog.getByRole('textbox', { name: /^name$/i }).fill('   ')
	await dialog.getByRole('button', { name: /create panel/i }).click()

	await expect(dialog.getByText('Name is required')).toBeVisible()
	expect(await prisma.panel.count({ where: { ownerId: user.id } })).toBe(0)
})

test('Cancelling the add panel form creates nothing', async ({
	page,
	login,
}) => {
	const user = await login()
	await page.goto(`/users/${user.username}/panels`)

	await page.getByRole('button', { name: /add panel/i }).click()
	const dialog = page.getByRole('dialog', { name: 'Add New Panel' })
	await dialog.getByRole('textbox', { name: /^name$/i }).fill('Nope')
	await dialog.getByRole('button', { name: /cancel/i }).click()

	await expect(dialog).toBeHidden()
	expect(await prisma.panel.count({ where: { ownerId: user.id } })).toBe(0)
})

test('Panel labels over the length limit are rejected', async ({
	page,
	login,
}) => {
	const user = await login()

	const response = await page.request.post(
		`/users/${user.username}/panels?index`,
		{
			form: {
				label: 'x'.repeat(101),
				orientation: 'vertical',
				breakerCount: '20',
				layout: 'Odd | Even',
				panelAmperage: '200',
				defaultBreakerSize: '20',
			},
			maxRedirects: 0,
		},
	)

	expect(response.status()).toBe(400)
	expect(await prisma.panel.count({ where: { ownerId: user.id } })).toBe(0)
})

test('A slot can only hold one breaker', async ({ page, login }) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: {
			...createPanel(),
			breakerCount: 20,
			ownerId: user.id,
			breakers: { create: { position: 5, amperage: 20, label: 'First' } },
		},
	})

	const response = await page.request.post(
		`/users/${user.username}/panels/${panel.id}`,
		{ form: { intent: 'create', position: '5', amperage: '30' } },
	)

	expect(response.status()).toBe(409)
	expect(
		await prisma.breaker.findMany({
			where: { panelId: panel.id },
			select: { label: true, amperage: true },
		}),
	).toEqual([{ label: 'First', amperage: 20 }])
})

test('A double-pole breaker takes the slot below it', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: { ...createPanel(), breakerCount: 20, ownerId: user.id },
	})
	const path = `/users/${user.username}/panels/${panel.id}`

	const created = await page.request.post(path, {
		form: {
			intent: 'create',
			position: '1',
			amperage: '30',
			type: 'DOUBLE_POLE',
		},
	})
	expect(created.status()).toBe(200)

	const blocked = await page.request.post(path, {
		form: { intent: 'create', position: '3', amperage: '20' },
	})
	expect(blocked.status()).toBe(409)

	expect(
		await prisma.breaker.findMany({
			where: { panelId: panel.id },
			select: { position: true, positionEnd: true, poles: true, type: true },
		}),
	).toEqual([{ position: 1, positionEnd: 3, poles: 2, type: 'DOUBLE_POLE' }])
})

test('Tandem halves share a slot', async ({ page, login }) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: { ...createPanel(), breakerCount: 20, ownerId: user.id },
	})
	const path = `/users/${user.username}/panels/${panel.id}`
	const tandem = (subPosition: string) =>
		page.request.post(path, {
			form: {
				intent: 'create',
				position: '4',
				amperage: '15',
				type: 'TANDEM_VERTICAL',
				subPosition,
			},
		})

	expect((await tandem('A')).status()).toBe(200)
	expect((await tandem('B')).status()).toBe(200)
	expect((await tandem('A')).status()).toBe(409)
	expect(await prisma.breaker.count({ where: { panelId: panel.id } })).toBe(2)
})

test('A feeder can only feed a panel the same user owns', async ({
	page,
	login,
	insertOtherUser,
}) => {
	const user = await login()
	const otherUser = await insertOtherUser()
	const [main, garage, neighbor] = await Promise.all([
		prisma.panel.create({
			data: { ...createPanel(), breakerCount: 20, ownerId: user.id },
		}),
		prisma.panel.create({ data: { ...createPanel(), ownerId: user.id } }),
		prisma.panel.create({ data: { ...createPanel(), ownerId: otherUser.id } }),
	])
	const path = `/users/${user.username}/panels/${main.id}`
	const feeder = (position: string, subpanelId: string) =>
		page.request.post(path, {
			form: {
				intent: 'create',
				position,
				amperage: '60',
				type: 'SUBPANEL_FEEDER',
				subpanelId,
			},
		})

	expect((await feeder('1', neighbor.id)).status()).toBe(400)
	expect((await feeder('1', garage.id)).status()).toBe(200)
	expect(
		await prisma.breaker.findMany({
			where: { panelId: main.id },
			select: { subpanelId: true, positionEnd: true },
		}),
	).toEqual([{ subpanelId: garage.id, positionEnd: 3 }])
})

test('Breakers with an unsupported amperage are rejected', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: {
			...createPanel(),
			breakerCount: 20,
			ownerId: user.id,
			breakers: { create: { position: 1, amperage: 20 } },
		},
		include: { breakers: true },
	})
	const [breaker] = panel.breakers

	const createResponse = await page.request.post(
		`/users/${user.username}/panels/${panel.id}`,
		{ form: { intent: 'create', position: '2', amperage: '37' } },
	)
	expect(createResponse.status()).toBe(400)

	const updateResponse = await page.request.post(
		`/users/${user.username}/panels/${panel.id}`,
		{ form: { intent: 'update', breakerId: breaker!.id, amperage: '9000' } },
	)
	expect(updateResponse.status()).toBe(400)

	expect(
		await prisma.breaker.findMany({
			where: { panelId: panel.id },
			select: { position: true, amperage: true },
		}),
	).toEqual([{ position: 1, amperage: 20 }])
})

test('Users cannot view panels they do not own', async ({
	page,
	login,
	insertOtherUser,
}) => {
	const user = await login()
	const otherUser = await insertOtherUser()
	const otherPanel = await prisma.panel.create({
		data: { ...createPanel(), label: 'Private Panel', ownerId: otherUser.id },
	})

	for (const path of [
		`/users/${user.username}/panels/${otherPanel.id}`,
		`/users/${otherUser.username}/panels/${otherPanel.id}`,
		`/users/${otherUser.username}/panels`,
	]) {
		const response = await page.goto(path)
		expect(response?.status(), path).toBe(404)
		await expect(page.getByText('Private Panel')).toHaveCount(0)
	}
})

test('Signed-out visitors cannot change breakers', async ({
	page,
	insertOtherUser,
}) => {
	const owner = await insertOtherUser()
	const panel = await prisma.panel.create({
		data: {
			...createPanel(),
			ownerId: owner.id,
			breakers: { create: { position: 1, amperage: 20, label: 'Kept' } },
		},
		include: { breakers: true },
	})
	const path = `/users/${owner.username}/panels/${panel.id}`

	const deleteResponse = await page.request.post(path, {
		form: { intent: 'delete', breakerId: panel.breakers[0]!.id },
		maxRedirects: 0,
	})
	expect(deleteResponse.status()).toBe(302)
	expect(deleteResponse.headers()['location']).toMatch(/^\/login\?/)

	expect(
		await prisma.breaker.count({ where: { panelId: panel.id, label: 'Kept' } }),
	).toBe(1)
})

test('Users can edit a panel’s name, location and size', async ({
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
			breakers: { create: { position: 11, amperage: 20 } },
		},
	})
	await page.goto(`/users/${user.username}/panels/${panel.id}`)

	await page.getByRole('button', { name: 'Edit' }).click()
	const dialog = page.getByRole('dialog', { name: 'Edit Panel' })
	await dialog.getByRole('textbox', { name: /^name$/i }).fill('Main Panel')
	await dialog.getByRole('textbox', { name: /location/i }).fill('Basement')

	// Too few slots for the breaker in slot 11
	const breakerCount = dialog.getByRole('spinbutton', { name: 'Breaker Count' })
	await breakerCount.fill('10')
	await dialog.getByRole('button', { name: /save changes/i }).click()
	await expect(
		dialog.getByText('Slot 11 has a breaker; choose at least 11 slots'),
	).toBeVisible()

	await breakerCount.fill('32')
	await dialog.getByRole('combobox', { name: 'Panel Amperage' }).click()
	await page.getByRole('option', { name: '60 Amps', exact: true }).click()
	await dialog.getByRole('button', { name: /save changes/i }).click()
	await expect(dialog).toBeHidden()
	await expect(page.getByRole('heading', { name: 'Main Panel' })).toBeVisible()
	await expect(page.getByText('Basement')).toBeVisible()
	expect(
		await prisma.panel.findUnique({
			where: { id: panel.id },
			select: {
				label: true,
				location: true,
				breakerCount: true,
				panelAmperage: true,
			},
		}),
	).toEqual({
		label: 'Main Panel',
		location: 'Basement',
		breakerCount: 32,
		panelAmperage: 60,
	})
})

test('A panel can be deleted only once it is empty', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: {
			...createPanel(),
			label: 'Old Panel',
			breakerCount: 20,
			ownerId: user.id,
			breakers: { create: { position: 1, amperage: 20 } },
		},
	})
	const path = `/users/${user.username}/panels/${panel.id}`
	await page.goto(path)

	await page.getByRole('button', { name: 'Delete' }).click()
	const dialog = page.getByRole('dialog', { name: 'Delete Panel' })
	await expect(
		dialog.getByText('Remove this panel’s 1 breaker first'),
	).toBeVisible()
	await expect(
		dialog.getByRole('button', { name: 'Delete Panel' }),
	).toBeDisabled()

	// The server refuses too
	const refused = await page.request.post(path, {
		form: { intent: 'delete-panel' },
	})
	expect(refused.status()).toBe(409)

	await prisma.breaker.deleteMany({ where: { panelId: panel.id } })
	await page.reload()
	await page.getByRole('button', { name: 'Delete' }).click()
	await dialog.getByRole('button', { name: 'Delete Panel' }).click()

	await expect(page).toHaveURL(`/users/${user.username}/panels`)
	expect(await prisma.panel.count({ where: { id: panel.id } })).toBe(0)
})

test('Users can add double-pole, tandem and feeder breakers', async ({
	page,
	login,
}) => {
	const user = await login()
	const [main, garage] = await Promise.all([
		prisma.panel.create({
			data: {
				...createPanel(),
				label: 'Main',
				breakerCount: 20,
				defaultBreakerSize: 20,
				ownerId: user.id,
			},
		}),
		prisma.panel.create({
			data: { ...createPanel(), label: 'Garage', ownerId: user.id },
		}),
	])
	await page.goto(`/users/${user.username}/panels/${main.id}`)

	const pane = selectedSlot(page)
	const addBreaker = async (slot: string, type: string) => {
		await page.getByRole('button', { name: `Slot ${slot}: empty` }).click()
		await pane.getByRole('combobox', { name: 'Breaker type' }).click()
		await page.getByRole('option', { name: type }).click()
	}
	const submit = async () => {
		await pane.getByRole('button', { name: 'Add breaker' }).click()
		await expect(pane.getByRole('status')).toHaveText('Breaker added')
	}

	// Double pole in slot 1 also takes slot 3, the slot below it
	await addBreaker('1', 'Double pole')
	await expect(pane.getByText('Slots 1–3')).toBeVisible()
	await submit()
	await expect(page.getByRole('button', { name: 'Slot 3: empty' })).toHaveCount(
		0,
	)

	// Tandem: add half A, then the empty B half beside it
	await addBreaker('5', 'Tandem (side by side)')
	await submit()
	await page.getByRole('button', { name: 'Slot 5B: empty' }).click()
	await expect(pane.getByText('Slot 5B')).toBeVisible()
	await submit()

	// Feeder in slot 2 feeds the garage panel
	await addBreaker('2', 'Subpanel feeder')
	await expect(pane.getByRole('combobox', { name: 'Feeds panel' })).toHaveText(
		'Garage',
	)
	await submit()

	await expect
		.poll(() =>
			prisma.breaker.findMany({
				where: { panelId: main.id },
				orderBy: [{ position: 'asc' }, { subPosition: 'asc' }],
				select: {
					type: true,
					position: true,
					positionEnd: true,
					subPosition: true,
					subpanelId: true,
				},
			}),
		)
		.toEqual([
			{
				type: 'DOUBLE_POLE',
				position: 1,
				positionEnd: 3,
				subPosition: '',
				subpanelId: null,
			},
			{
				type: 'SUBPANEL_FEEDER',
				position: 2,
				positionEnd: 4,
				subPosition: '',
				subpanelId: garage.id,
			},
			{
				type: 'TANDEM_HORIZONTAL',
				position: 5,
				positionEnd: null,
				subPosition: 'A',
				subpanelId: null,
			},
			{
				type: 'TANDEM_HORIZONTAL',
				position: 5,
				positionEnd: null,
				subPosition: 'B',
				subpanelId: null,
			},
		])

	// The feeder links to the panel it feeds, which shows where it is fed from
	await page.getByRole('link', { name: 'Feeds Garage →' }).click()
	await expect(page.getByRole('heading', { name: 'Garage' })).toBeVisible()
	await expect(page.getByText('Fed from Main')).toBeVisible()
})
