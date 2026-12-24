import { prisma } from '#app/utils/db.server.ts'
import { generateShareToken } from '#app/utils/share.server.ts'
import {
	createPanel,
	createUser,
	expect,
	test,
} from '#tests/playwright-utils.ts'

test('Owners can share a panel that anyone can view without signing in', async ({
	page,
	browser,
	login,
}) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: {
			...createPanel(),
			label: 'Garage Panel',
			location: 'Garage, north wall',
			breakerCount: 20,
			ownerId: user.id,
			breakers: {
				create: [
					{
						position: 1,
						amperage: 20,
						label: 'Kitchen counter',
						// Its fixtures make it in use, whatever the flag says
						isOccupied: false,
						fixtures: {
							create: [{ name: 'Toaster outlet' }, { name: 'Coffee maker' }],
						},
					},
					{ position: 2, amperage: 15, label: 'Porch lights' },
				],
			},
		},
	})
	await page.goto(`/users/${user.username}/panels/${panel.id}`)

	await page.getByRole('button', { name: /^share$/i }).click()
	await page.getByRole('button', { name: /create share link/i }).click()
	const linkInput = page.getByRole('textbox', { name: /share link/i })
	await expect(linkInput).toHaveValue(/\/s\/[A-Za-z0-9_-]{22}$/)
	await expect(page.getByRole('img', { name: /qr code/i })).toBeVisible()
	const shareUrl = await linkInput.inputValue()

	// A visitor with no session sees the panel but not who owns it
	const visitor = await browser.newContext()
	try {
		const visitorPage = await visitor.newPage()
		const response = await visitorPage.goto(shareUrl)
		expect(response?.status()).toBe(200)
		expect(response?.headers()['x-robots-tag']).toMatch(/noindex/)
		await expect(
			visitorPage.getByRole('heading', { name: 'Garage Panel' }),
		).toBeVisible()
		await expect(visitorPage.getByText('Garage, north wall')).toBeVisible()
		await expect(visitorPage.getByText('Toaster outlet')).toBeVisible()
		await expect(visitorPage.getByText('Coffee maker')).toBeVisible()
		await expect(
			visitorPage.getByRole('listitem').filter({ hasText: 'Kitchen counter' }),
		).not.toContainText('Not in use')
		await expect(visitorPage.getByText(user.username)).toHaveCount(0)

		// Searching narrows the breaker list
		await visitorPage
			.getByRole('searchbox', { name: /find a breaker/i })
			.fill('porch')
		const breakers = visitorPage.getByRole('region', { name: 'Breakers' })
		await expect(
			breakers.getByText('Porch lights', { exact: true }),
		).toBeVisible()
		await expect(
			breakers.getByText('Kitchen counter', { exact: true }),
		).toHaveCount(0)

		// Tapping a slot the search has hidden still shows its breaker
		await visitorPage.getByRole('link', { name: /^Slot 1: / }).click()
		const kitchen = breakers
			.getByRole('listitem')
			.filter({ hasText: 'Kitchen counter' })
		await expect(kitchen).toBeInViewport()
		await expect(kitchen).toHaveId(/^breaker-/)
		expect(new URL(visitorPage.url()).hash).toMatch(/^#breaker-/)

		// Visitors can't change anything
		const post = await visitorPage.request.post(
			`/users/${user.username}/panels/${panel.id}`,
			{ form: { intent: 'disable-share' }, maxRedirects: 0 },
		)
		expect(post.status()).toBe(302)
	} finally {
		await visitor.close()
	}
})

test('A new link replaces the old one and stopping sharing turns it off', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: {
			...createPanel(),
			label: 'Basement Panel',
			ownerId: user.id,
			shareToken: 'AAAAAAAAAAAAAAAAAAAAAA',
		},
	})
	await page.goto(`/users/${user.username}/panels/${panel.id}`)
	await page.getByRole('button', { name: /^shared$/i }).click()

	// Each destructive change asks for a second click
	await page.getByRole('button', { name: /new link/i }).click()
	await page.getByRole('button', { name: /stop working\. sure\?/i }).click()
	await expect(
		page.getByRole('textbox', { name: /share link/i }),
	).not.toHaveValue(/AAAAAAAAAAAAAAAAAAAAAA/)
	const { shareToken } = await prisma.panel.findUniqueOrThrow({
		where: { id: panel.id },
	})
	expect(shareToken).toMatch(/^[A-Za-z0-9_-]{22}$/)
	expect((await page.request.get('/s/AAAAAAAAAAAAAAAAAAAAAA')).status()).toBe(
		404,
	)
	expect((await page.request.get(`/s/${shareToken}`)).status()).toBe(200)

	await page.getByRole('button', { name: /stop sharing/i }).click()
	await page.getByRole('button', { name: /^sure\?$/i }).click()
	await expect(
		page.getByRole('button', { name: /create share link/i }),
	).toBeVisible()
	expect(
		(await prisma.panel.findUniqueOrThrow({ where: { id: panel.id } }))
			.shareToken,
	).toBeNull()
	const response = await page.goto(`/s/${shareToken}`)
	expect(response?.status()).toBe(404)
	await expect(page.getByText(/turned off/i)).toBeVisible()
})

test('Shared pages link only to related panels that are shared too', async ({
	page,
}) => {
	const owner = await prisma.user.create({
		data: createUser(),
		select: { id: true },
	})
	try {
		const sharedSub = await prisma.panel.create({
			data: {
				...createPanel(),
				label: 'Shop Subpanel',
				ownerId: owner.id,
				shareToken: 'shopshopshopshopshop00',
			},
		})
		const privateSub = await prisma.panel.create({
			data: {
				...createPanel(),
				label: 'Attic Subpanel',
				ownerId: owner.id,
			},
		})
		await prisma.panel.create({
			data: {
				...createPanel(),
				label: 'Main Panel',
				breakerCount: 20,
				ownerId: owner.id,
				shareToken: 'mainmainmainmainmain00',
				breakers: {
					create: [
						{
							position: 1,
							positionEnd: 3,
							poles: 2,
							type: 'SUBPANEL_FEEDER',
							amperage: 60,
							subpanelId: sharedSub.id,
						},
						{
							position: 2,
							positionEnd: 4,
							poles: 2,
							type: 'SUBPANEL_FEEDER',
							amperage: 40,
							subpanelId: privateSub.id,
						},
					],
				},
			},
		})

		await page.goto('/s/mainmainmainmainmain00')
		const breakers = page.getByRole('region', { name: 'Breakers' })
		await breakers
			.getByRole('link', { name: 'Shop Subpanel', exact: true })
			.click()
		await expect(page).toHaveURL(/\/s\/shopshopshopshopshop00$/)
		await expect(
			page.getByRole('heading', { name: 'Shop Subpanel' }),
		).toBeVisible()
		await page.getByRole('link', { name: 'Main Panel', exact: true }).click()
		await expect(page).toHaveURL(/\/s\/mainmainmainmainmain00$/)

		await expect(
			page
				.getByRole('region', { name: 'Breakers' })
				.getByText('Attic Subpanel', { exact: true }),
		).toBeVisible()
		await expect(
			page.getByRole('link', { name: 'Attic Subpanel', exact: true }),
		).toHaveCount(0)
	} finally {
		await prisma.user.delete({ where: { id: owner.id } })
	}
})

test('Users cannot share panels they do not own', async ({ page, login }) => {
	await login()
	const owner = await prisma.user.create({
		data: createUser(),
		select: { id: true, username: true },
	})
	try {
		const panel = await prisma.panel.create({
			data: { ...createPanel(), ownerId: owner.id },
		})
		const response = await page.request.post(
			`/users/${owner.username}/panels/${panel.id}`,
			{ form: { intent: 'enable-share' }, maxRedirects: 0 },
		)
		expect(response.status()).toBe(404)
		expect(
			(await prisma.panel.findUniqueOrThrow({ where: { id: panel.id } }))
				.shareToken,
		).toBeNull()

		const qr = await page.goto(`/users/${owner.username}/panels/${panel.id}/qr`)
		expect(qr?.status()).toBe(404)
	} finally {
		await prisma.user.delete({ where: { id: owner.id } })
	}
})

test('Owners can open a printable QR label', async ({ page, login }) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: {
			...createPanel(),
			label: 'Laundry Panel',
			ownerId: user.id,
			shareToken: 'laundrylaundrylaundry0',
		},
	})
	await page.goto(`/users/${user.username}/panels/${panel.id}`)
	await page.getByRole('button', { name: /^shared$/i }).click()
	await page.getByRole('link', { name: /print qr label/i }).click()

	await expect(page).toHaveURL(new RegExp(`/panels/${panel.id}/qr$`))
	await expect(
		page.getByRole('img', { name: 'QR code for Laundry Panel' }),
	).toBeVisible()
	await expect(page.getByText(/\/s\/laundrylaundrylaundry0$/)).toBeVisible()
	await expect(page.getByRole('button', { name: 'Print' })).toBeVisible()
})

test('Shared panels show which breakers are GFCI', async ({ page, login }) => {
	const user = await login()
	const shareToken = generateShareToken()
	await prisma.panel.create({
		data: {
			...createPanel(),
			breakerCount: 20,
			ownerId: user.id,
			shareToken,
			breakers: {
				create: [
					{ position: 1, amperage: 20, label: 'Bathroom', gfci: true },
					{ position: 2, amperage: 15, label: 'Bedroom' },
				],
			},
		},
	})

	await page.goto(`/s/${shareToken}`)
	const breakers = page.getByRole('region', { name: 'Breakers' })
	await expect(breakers.getByText('20A · Single pole · GFCI')).toBeVisible()

	// Visitors can search for GFCI breakers
	await page.getByRole('searchbox', { name: /find a breaker/i }).fill('gfci')
	await expect(breakers.getByText('Bathroom', { exact: true })).toBeVisible()
	await expect(breakers.getByText('Bedroom', { exact: true })).toHaveCount(0)
})
