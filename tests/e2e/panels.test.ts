import { prisma } from '#app/utils/db.server.ts'
import {
	createPanel,
	createUser,
	expect,
	test,
} from '#tests/playwright-utils.ts'

test('Users can create a panel', async ({ page, login }) => {
	const user = await login()
	await page.goto(`/users/${user.username}/panels`)

	await page.getByRole('button', { name: /add panel/i }).click()
	await page.getByRole('textbox', { name: /panel label/i }).fill('Main Panel')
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

test('Invalid panel submissions are rejected', async ({ page, login }) => {
	const user = await login()

	const response = await page.request.post(
		`/users/${user.username}/panels?index`,
		{
			form: {
				label: 'Bad Panel',
				orientation: 'diagonal',
				rows: 'abc',
				breakerCount: '7',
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
	const addDialog = page.getByRole('dialog', {
		name: 'Add Breaker at Position 1',
	})
	await addDialog
		.getByRole('textbox', { name: /breaker label/i })
		.fill('Kitchen Outlets')
	await addDialog.getByRole('checkbox', { name: /occupied/i }).check()
	await addDialog.getByRole('button', { name: /add breaker/i }).click()
	await expect(addDialog).toBeHidden()

	await expect
		.poll(() =>
			prisma.breaker.findFirst({
				where: { panelId: panel.id, position: 1 },
				select: { label: true, isOccupied: true },
			}),
		)
		.toEqual({ label: 'Kitchen Outlets', isOccupied: true })

	// Edit it
	await page
		.getByRole('button', { name: 'Slot 1: 20A, Kitchen Outlets, occupied' })
		.click()
	const editDialog = page.getByRole('dialog', {
		name: 'Edit Breaker at Position 1',
	})
	await editDialog
		.getByRole('textbox', { name: /breaker label/i })
		.fill('Kitchen Lights')
	await editDialog.getByRole('button', { name: /update breaker/i }).click()
	await expect(editDialog).toBeHidden()

	await expect
		.poll(async () => {
			const breaker = await prisma.breaker.findFirst({
				where: { panelId: panel.id, position: 1 },
				select: { label: true },
			})
			return breaker?.label
		})
		.toBe('Kitchen Lights')

	// Remove it
	await page.getByRole('button', { name: /^Slot 1: .*Kitchen Lights/ }).click()
	await page.getByRole('button', { name: /remove breaker/i }).click()
	await expect(editDialog).toBeHidden()

	await expect
		.poll(() => prisma.breaker.count({ where: { panelId: panel.id } }))
		.toBe(0)
})

test('Users can remove a breaker that is not marked occupied', async ({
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

	await page.getByRole('button', { name: 'Slot 2: 30A, not occupied' }).click()
	await page.getByRole('button', { name: /remove breaker/i }).click()
	await expect(page.getByRole('dialog')).toBeHidden()

	await expect
		.poll(() => prisma.breaker.count({ where: { panelId: panel.id } }))
		.toBe(0)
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
}) => {
	const user = await login()
	const myPanel = await prisma.panel.create({
		data: { ...createPanel(), ownerId: user.id },
	})

	const otherUser = await prisma.user.create({ data: createUser() })
	try {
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

		// Posting directly to the other user's panel
		const directResponse = await page.request.post(
			`/users/${user.username}/panels/${otherPanel.id}`,
			{ form: { intent: 'delete', breakerId: otherBreaker.id } },
		)
		expect(directResponse.status()).toBe(404)

		expect(
			await prisma.breaker.findUnique({
				where: { id: otherBreaker.id },
				select: { label: true, amperage: true },
			}),
		).toEqual({ label: 'Not yours', amperage: 20 })
	} finally {
		await prisma.user.delete({ where: { id: otherUser.id } })
	}
})
