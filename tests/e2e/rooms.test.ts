import { prisma } from '#app/utils/db.server.ts'
import { createPanel, expect, test } from '#tests/playwright-utils.ts'

test('Users can put fixtures in a room and see its breakers', async ({
	page,
	login,
}) => {
	const user = await login()
	const main = await prisma.panel.create({
		data: {
			...createPanel(),
			label: 'Main',
			breakerCount: 20,
			ownerId: user.id,
			breakers: {
				create: [
					{ position: 1, amperage: 20, label: 'Counter' },
					{
						position: 2,
						amperage: 15,
						label: 'Hall',
						fixtures: { create: { name: 'Hall light' } },
					},
				],
			},
		},
		include: { breakers: { orderBy: { position: 'asc' } } },
	})
	await prisma.panel.create({
		data: {
			...createPanel(),
			label: 'Garage',
			breakerCount: 20,
			ownerId: user.id,
			breakers: {
				create: {
					position: 4,
					amperage: 40,
					label: 'Range',
					fixtures: { create: { name: 'Oven' } },
				},
			},
		},
	})

	// Naming a new room on a fixture creates the room
	await page.goto(
		`/users/${user.username}/panels/${main.id}/breakers/${main.breakers[0]!.id}`,
	)
	await page.getByRole('button', { name: 'Add Fixture' }).click()
	let dialog = page.getByRole('dialog', { name: 'Add Fixture' })
	await dialog.getByRole('textbox', { name: 'Fixture Name' }).fill('Toaster')
	await dialog.getByRole('combobox', { name: 'Room' }).fill('Kitchen')
	await dialog.getByRole('button', { name: 'Add Fixture' }).click()
	await expect(dialog).toBeHidden()
	await page.getByRole('link', { name: 'Kitchen', exact: true }).click()
	await expect(page.getByRole('heading', { name: 'Kitchen' })).toBeVisible()

	// Add a fixture from another panel, chosen from those without a room
	await page.getByRole('checkbox', { name: /Oven/ }).check()
	await page.getByRole('button', { name: 'Add to this room' }).click()
	await expect(page.getByRole('checkbox', { name: /Oven/ })).toHaveCount(0)
	await expect(
		page.getByRole('region', { name: 'Garage' }).getByRole('listitem'),
	).toContainText('Slot 4 · Range40A · Oven')
	await expect(
		page.getByRole('region', { name: 'Main' }).getByRole('listitem'),
	).toContainText('Slot 1 · Counter20A · Toaster')

	await page.getByRole('button', { name: 'Rename' }).click()
	dialog = page.getByRole('dialog', { name: 'Rename Room' })
	await dialog.getByRole('textbox', { name: 'Room Name' }).fill('Big kitchen')
	await dialog.getByRole('button', { name: 'Save Room' }).click()
	await expect(page.getByRole('heading', { name: 'Big kitchen' })).toBeVisible()

	await page.getByRole('link', { name: 'Back to rooms' }).click()
	const row = page.getByRole('link', { name: /Big kitchen/ })
	await expect(row).toContainText('2 breakers · 2 fixtures')
	await row.click()

	// Deleting the room keeps its fixtures
	await page.getByRole('button', { name: 'Delete' }).click()
	await page
		.getByRole('dialog', { name: 'Delete Room' })
		.getByRole('button', { name: 'Delete Room' })
		.click()
	await expect(page).toHaveURL(`/users/${user.username}/rooms`)
	await expect(page.getByText('3 fixtures without a room.')).toBeVisible()
})

test('A room is only visible to its owner', async ({ page, login }) => {
	const user = await login()
	const other = await prisma.user.create({
		data: {
			email: `other-${user.id}@example.com`,
			username: `o${user.id.slice(-10)}`,
			rooms: { create: { name: 'Their kitchen' } },
		},
		include: { rooms: true },
	})
	try {
		const response = await page.goto(
			`/users/${user.username}/rooms/${other.rooms[0]!.id}`,
		)
		expect(response?.status()).toBe(404)
	} finally {
		await prisma.user.delete({ where: { id: other.id } })
	}
})
