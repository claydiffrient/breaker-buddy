import { prisma } from '#app/utils/db.server.ts'
import {
	createPanel,
	createUser,
	expect,
	test,
} from '#tests/playwright-utils.ts'

test('Owners can open a printable circuit directory from a panel', async ({
	page,
	login,
}) => {
	const user = await login()
	const subpanel = await prisma.panel.create({
		data: { ...createPanel(), label: 'Garage Panel', ownerId: user.id },
	})
	const panel = await prisma.panel.create({
		data: {
			...createPanel(),
			label: 'Main Panel',
			location: 'Basement',
			breakerCount: 8,
			ownerId: user.id,
			breakers: {
				create: [
					{
						position: 1,
						amperage: 20,
						label: 'Kitchen',
						gfci: true,
						fixtures: { create: [{ name: 'Fridge' }, { name: 'Disposal' }] },
					},
					{
						position: 2,
						positionEnd: 4,
						poles: 2,
						type: 'SUBPANEL_FEEDER',
						amperage: 60,
						subpanelId: subpanel.id,
					},
				],
			},
		},
	})
	await page.goto(`/users/${user.username}/panels/${panel.id}`)
	await page.getByRole('link', { name: /print directory/i }).click()

	await expect(page).toHaveURL(new RegExp(`/panels/${panel.id}/directory$`))
	const table = page.getByRole('table', {
		name: 'Circuit directory for Main Panel',
	})
	await expect(
		table.getByRole('cell', { name: 'Kitchen (GFCI): Disposal, Fridge 20' }),
	).toBeVisible()
	await expect(
		table.getByRole('cell', { name: 'Feeds Garage Panel 60' }),
	).toBeVisible()
	// Slots 3 and 5 to 8; slot 4 belongs to the feeder
	await expect(table.getByRole('cell', { name: 'Empty' })).toHaveCount(5)

	// On paper only the sheet is left, without the app around it
	await page.emulateMedia({ media: 'print' })
	await expect(table).toBeVisible()
	await expect(page.getByRole('button', { name: 'Print' })).toBeHidden()
	await expect(page.getByRole('link', { name: /back to/i })).toBeHidden()
})

test('Only a shared panel’s directory has a QR code', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: { ...createPanel(), label: 'Attic Panel', ownerId: user.id },
	})
	const url = `/users/${user.username}/panels/${panel.id}/directory`
	const qrCode = page.getByRole('img', { name: 'QR code for Attic Panel' })

	await page.goto(url)
	await expect(page.getByRole('heading', { name: 'Attic Panel' })).toBeVisible()
	await expect(qrCode).toHaveCount(0)

	await prisma.panel.update({
		where: { id: panel.id },
		data: { shareToken: 'atticatticatticattic00' },
	})
	await page.goto(url)
	await expect(qrCode).toBeVisible()
})

test('Users cannot print the directory of a panel they do not own', async ({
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
			data: { ...createPanel(), ownerId: owner.id },
		})
		const response = await page.goto(
			`/users/${owner.username}/panels/${panel.id}/directory`,
		)
		expect(response?.status()).toBe(404)
	} finally {
		await prisma.user.delete({ where: { id: owner.id } })
	}
})
