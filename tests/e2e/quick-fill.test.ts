import { prisma } from '#app/utils/db.server.ts'
import {
	createPanel,
	createUser,
	expect,
	test,
} from '#tests/playwright-utils.ts'

const panelData = {
	...createPanel(),
	label: 'Main Panel',
	orientation: 'vertical',
	breakerCount: 8,
	defaultBreakerSize: 20,
}

test('Users can fill in a panel without leaving the keyboard', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: { ...panelData, ownerId: user.id },
	})
	await page.goto(`/users/${user.username}/panels/${panel.id}`)
	await page.getByRole('link', { name: 'Quick fill' }).click()

	const keys = page.keyboard
	await expect(
		page.getByRole('textbox', { name: 'Slot 1 label' }),
	).toBeFocused()
	await keys.type('Kitchen')
	await keys.press('Enter')
	// Slot 3, down the same side: a 30A double breaker, which also takes 5
	await keys.type('Dryer')
	await keys.press('Tab')
	await keys.type('30')
	await keys.press('Tab')
	await keys.press('d')
	await keys.press('Enter')
	await expect(
		page.getByRole('textbox', { name: 'Slot 7 label' }),
	).toBeFocused()
	await expect(page.getByRole('textbox', { name: 'Slot 5 label' })).toHaveCount(
		0,
	)
	// Over an empty slot to the other side
	await keys.press('Enter')
	await expect(
		page.getByRole('textbox', { name: 'Slot 2 label' }),
	).toBeFocused()
	await keys.type('Bath')
	for (let i = 0; i < 3; i++) await keys.press('Tab')
	await keys.press('g')
	await keys.press('Control+Enter')

	await expect(page).toHaveURL(new RegExp(`/panels/${panel.id}$`))
	await expect(page.getByText('3 breakers saved')).toBeVisible()
	await expect(
		page.getByRole('button', { name: 'Slot 3: 30A, Dryer, in use' }),
	).toBeVisible()
	expect(
		await prisma.breaker.findMany({
			where: { panelId: panel.id },
			orderBy: { position: 'asc' },
		}),
	).toMatchObject([
		{ position: 1, label: 'Kitchen', amperage: 20, type: 'SINGLE_POLE' },
		{ position: 2, label: 'Bath', gfci: true },
		{ position: 3, positionEnd: 5, amperage: 30, type: 'DOUBLE_POLE' },
	])
})

test('Mistakes are pointed out and nothing typed is lost', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: {
			...panelData,
			ownerId: user.id,
			breakers: { create: { position: 1, amperage: 15, label: 'Ktchen' } },
		},
	})
	await page.goto(`/users/${user.username}/panels/${panel.id}/fill`)
	const save = page.getByRole('button', { name: 'Save' })
	await expect(save).toBeDisabled()

	await page.getByRole('textbox', { name: 'Slot 1 label' }).fill('Kitchen')
	await page.getByRole('textbox', { name: 'Slot 2 label' }).fill('Garage')
	const size = page.getByRole('textbox', { name: 'Slot 2 size' })
	await size.fill('24')
	await save.click()
	await expect(page.getByText('24 isn’t a standard breaker size')).toBeVisible()
	await expect(size).toBeFocused()
	await size.fill('25')

	// The server can't be reached
	await page.context().setOffline(true)
	await save.click()
	await expect(page.getByText(/couldn’t save/i)).toBeVisible()
	await page.context().setOffline(false)

	// Leaving asks first
	page.once('dialog', (dialog) => dialog.dismiss())
	await page.getByRole('link', { name: 'Back to Main Panel' }).click()
	await expect(page).toHaveURL(/\/fill$/)

	await save.click()
	await expect(page.getByText('2 breakers saved')).toBeVisible()
	expect(
		await prisma.breaker.findMany({
			where: { panelId: panel.id },
			orderBy: { position: 'asc' },
		}),
	).toMatchObject([
		{ label: 'Kitchen', amperage: 15 },
		{ label: 'Garage', amperage: 25 },
	])
})

test('Users cannot fill in a panel they do not own', async ({
	page,
	login,
}) => {
	await login()
	const owner = await prisma.user.create({
		data: createUser(),
		select: { id: true, username: true },
	})
	try {
		const panel = await prisma.panel.create({
			data: { ...panelData, ownerId: owner.id },
		})
		const response = await page.goto(
			`/users/${owner.username}/panels/${panel.id}/fill`,
		)
		expect(response?.status()).toBe(404)
	} finally {
		await prisma.user.delete({ where: { id: owner.id } })
	}
})
