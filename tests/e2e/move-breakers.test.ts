import { type Locator, type Page } from '@playwright/test'
import { prisma } from '#app/utils/db.server.ts'
import { createPanel, expect, test } from '#tests/playwright-utils.ts'

async function insertPanel(ownerId: string, breakerCount = 12) {
	return prisma.panel.create({
		data: {
			...createPanel(),
			breakerCount,
			orientation: 'vertical',
			layout: 'Odd | Even',
			ownerId,
			breakers: {
				create: [
					{
						label: 'Kitchen',
						position: 1,
						amperage: 20,
						isOccupied: true,
						fixtures: { create: { name: 'Toaster' } },
					},
					{
						label: 'Dryer',
						type: 'DOUBLE_POLE',
						poles: 2,
						position: 5,
						positionEnd: 7,
						amperage: 30,
						isOccupied: true,
					},
				],
			},
		},
		select: { id: true },
	})
}

function slot(page: Page, name: RegExp) {
	return page.getByRole('button', { name })
}

async function center(locator: Locator) {
	const box = (await locator.boundingBox())!
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function dragOver(page: Page, from: Locator, to: Locator) {
	const start = await center(from)
	const end = await center(to)
	await page.mouse.move(start.x, start.y)
	await page.mouse.down()
	await page.mouse.move(end.x, end.y, { steps: 8 })
}

function places(panelId: string) {
	return prisma.breaker.findMany({
		where: { panelId },
		orderBy: { position: 'asc' },
		select: { label: true, position: true, positionEnd: true },
	})
}

test('Breakers can be dragged to an empty slot, swapped and put back', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await insertPanel(user.id)
	await page.goto(`/users/${user.username}/panels/${panel.id}`)
	const ghost = page.getByTestId('dragged-breaker')

	await dragOver(page, slot(page, /^Slot 1: /), slot(page, /^Slot 2: /))
	await expect(ghost).toContainText('Move to slot 2')
	await page.mouse.up()
	await expect(ghost).toBeHidden()
	await expect(slot(page, /^Slot 2: /)).toHaveAccessibleName(
		'Slot 2: 20A, Kitchen, in use',
	)
	await expect(page.getByText('Moved Kitchen to slot 2')).toBeVisible()
	// Letting go isn't a click, so no slot opens
	await expect(page).not.toHaveURL(/slot=/)

	await dragOver(page, slot(page, /^Slot 2: /), slot(page, /^Slot 5: /))
	await expect(ghost).toContainText('Swap with Dryer')
	await page.mouse.up()
	await expect(page.getByText('Swapped Kitchen with Dryer')).toBeVisible()
	expect(await places(panel.id)).toEqual([
		{ label: 'Dryer', position: 2, positionEnd: 4 },
		{ label: 'Kitchen', position: 5, positionEnd: null },
	])

	await page.getByRole('button', { name: 'Undo' }).click()
	await expect(page.getByText('Move undone')).toBeVisible()
	expect(await places(panel.id)).toEqual([
		{ label: 'Kitchen', position: 2, positionEnd: null },
		{ label: 'Dryer', position: 5, positionEnd: 7 },
	])
	const kitchen = await prisma.breaker.findFirstOrThrow({
		where: { panelId: panel.id, label: 'Kitchen' },
		select: { fixtures: { select: { name: true } } },
	})
	expect(kitchen.fixtures).toEqual([{ name: 'Toaster' }])
})

test('A drag that doesn’t fit or is cancelled moves nothing', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await insertPanel(user.id)
	await page.goto(`/users/${user.username}/panels/${panel.id}`)
	const before = await places(panel.id)
	const ghost = page.getByTestId('dragged-breaker')

	// Slot 11 is the last on its side, so there's no second slot
	await dragOver(page, slot(page, /^Slot 5: /), slot(page, /^Slot 11: /))
	await expect(ghost).toContainText('needs two slots')
	await page.mouse.up()
	await expect(ghost).toBeHidden()

	await dragOver(page, slot(page, /^Slot 1: /), slot(page, /^Slot 2: /))
	await expect(ghost).toBeVisible()
	await page.keyboard.press('Escape')
	await expect(ghost).toBeHidden()
	await page.mouse.up()

	// A press without a drag still opens the slot
	await slot(page, /^Slot 1: /).click()
	await expect(page).toHaveURL(/slot=1$/)
	expect(await places(panel.id)).toEqual(before)
})

test('The open pane follows its breaker and keeps unsaved changes', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await insertPanel(user.id)
	await page.goto(`/users/${user.username}/panels/${panel.id}?slot=1`)
	const pane = page.getByRole('complementary', { name: 'Selected slot' })
	await pane.getByRole('textbox', { name: 'Label' }).fill('Kitchen outlets')

	await dragOver(page, slot(page, /^Slot 1: /), slot(page, /^Slot 9: /))
	await page.mouse.up()
	await expect(page).toHaveURL(/slot=9$/)
	await expect(page.getByText('Moved Kitchen to slot 9')).toBeVisible()
	await expect(pane.getByRole('textbox', { name: 'Label' })).toHaveValue(
		'Kitchen outlets',
	)
	await pane.getByRole('button', { name: 'Save' }).click()
	await expect(pane.getByRole('status')).toHaveText('Saved')
	await expect(slot(page, /^Slot 9: /)).toHaveAccessibleName(
		'Slot 9: 20A, Kitchen outlets, in use',
	)

	// The slot it left opens as its own, empty form
	await slot(page, /^Slot 1: /).click()
	await expect(pane.getByRole('heading', { level: 2 })).toHaveText(
		'Add breaker',
	)
})

test('Breakers can be moved without dragging', async ({ page, login }) => {
	const user = await login()
	const panel = await insertPanel(user.id)
	await page.goto(`/users/${user.username}/panels/${panel.id}?slot=1`)
	const pane = page.getByRole('complementary', { name: 'Selected slot' })

	await pane
		.getByRole('button', { name: 'Move breaker', exact: true })
		.press('Enter')
	const dialog = page.getByRole('dialog', { name: 'Move Kitchen' })
	await dialog.getByRole('combobox', { name: 'Move to' }).press('Enter')
	await expect(
		page.getByRole('option', { name: 'Slot 3: empty' }),
	).toBeVisible()
	await page
		.getByRole('option', { name: 'Slot 5: swap with Dryer' })
		.press('Enter')
	await dialog.getByRole('button', { name: 'Swap breakers' }).press('Enter')

	await expect(dialog).toBeHidden()
	await expect(page).toHaveURL(/slot=5$/)
	await expect(pane).toContainText('Slot 5')
	await expect(page.getByText('Swapped Kitchen with Dryer')).toBeVisible()
	expect(await places(panel.id)).toEqual([
		{ label: 'Dryer', position: 1, positionEnd: 3 },
		{ label: 'Kitchen', position: 5, positionEnd: null },
	])
})

test('A move that no longer fits is put back', async ({ page, login }) => {
	const user = await login()
	const panel = await insertPanel(user.id)
	await page.goto(`/users/${user.username}/panels/${panel.id}?slot=1`)
	await expect(slot(page, /^Slot 2: /)).toBeVisible()
	await prisma.breaker.create({
		data: { panelId: panel.id, position: 2, amperage: 15, label: 'New' },
	})

	await dragOver(page, slot(page, /^Slot 1: /), slot(page, /^Slot 2: /))
	await page.mouse.up()
	await expect(page.getByText('Slot 2 is already taken')).toBeVisible()
	await expect(page).toHaveURL(/slot=1$/)
	await expect(slot(page, /^Slot 1: /)).toHaveAccessibleName(/Kitchen/)
})

test.describe('on a touch screen', () => {
	test.use({ hasTouch: true, viewport: { width: 390, height: 700 } })

	test('holding a breaker drags it and swiping scrolls', async ({
		page,
		login,
	}) => {
		const user = await login()
		const panel = await insertPanel(user.id, 40)
		await page.goto(`/users/${user.username}/panels/${panel.id}`)
		const client = await page.context().newCDPSession(page)
		const touch = (type: string, point?: { x: number; y: number }) =>
			client.send('Input.dispatchTouchEvent', {
				type: type as 'touchStart',
				touchPoints: point ? [point] : [],
			})
		const from = await center(slot(page, /^Slot 1: /))
		const to = await center(slot(page, /^Slot 2: /))
		const ghost = page.getByTestId('dragged-breaker')

		await touch('touchStart', from)
		await expect(ghost).toBeVisible()
		await touch('touchMove', { x: (from.x + to.x) / 2, y: from.y + 5 })
		await touch('touchMove', to)
		await expect(ghost).toContainText('Move to slot 2')
		await touch('touchEnd')
		await expect(page.getByText('Moved Kitchen to slot 2')).toBeVisible()
		await expect(page).not.toHaveURL(/slot=/)

		await touch('touchStart', to)
		for (let step = 1; step <= 6; step++) {
			await touch('touchMove', { x: to.x, y: to.y - step * 30 })
		}
		await touch('touchEnd')
		await expect
			.poll(() => page.evaluate(() => window.scrollY))
			.toBeGreaterThan(0)
		await expect(ghost).toBeHidden()
	})
})
