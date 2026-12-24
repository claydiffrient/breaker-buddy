import { type Locator, type Page } from '@playwright/test'
import { prisma } from '#app/utils/db.server.ts'
import {
	createPanel,
	createUser,
	expect,
	test,
} from '#tests/playwright-utils.ts'

const PHOTO = 'tests/fixtures/images/kody-notes/cute-koala.png'
const TOKEN = 'photosphotosphotosphot'

async function createPanelWithBreaker(ownerId: string, shareToken?: string) {
	const panel = await prisma.panel.create({
		data: {
			...createPanel(),
			label: 'Garage Panel',
			breakerCount: 20,
			ownerId,
			shareToken,
			breakers: { create: { position: 5, amperage: 20, label: 'Kitchen' } },
		},
		select: { id: true, breakers: { select: { id: true } } },
	})
	return { panelId: panel.id, breakerId: panel.breakers[0]!.id }
}

async function addPhoto(page: Page, section: Locator, input: string) {
	await page.getByLabel(input).setInputFiles(PHOTO)
	const thumbnail = section.getByRole('button', { name: 'View Photo 1' })
	await expect(thumbnail).toBeVisible()
	await expectLoaded(thumbnail.getByRole('img'))
	return thumbnail
}

async function expectLoaded(image: Locator) {
	await expect
		.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
		.toBeGreaterThan(0)
}

test('Owners can add notes and photos to a panel and a breaker', async ({
	page,
	login,
}) => {
	const user = await login()
	const { panelId, breakerId } = await createPanelWithBreaker(user.id)
	await page.goto(`/users/${user.username}/panels/${panelId}`)

	await page.getByLabel('Panel notes').fill('Main shutoff is\noutside')
	await page.getByRole('button', { name: 'Save notes' }).click()
	await expect(page.getByText('Saved')).toBeVisible()
	expect(
		await prisma.panel.findUniqueOrThrow({ where: { id: panelId } }),
	).toMatchObject({ notes: 'Main shutoff is\noutside' })

	const panelPhotos = page.getByRole('region', { name: 'Panel photos' })
	const thumbnail = await addPhoto(page, panelPhotos, 'Panel photo file')

	// The caption names the photo
	await thumbnail.click()
	const dialog = page.getByRole('dialog')
	await expectLoaded(dialog.getByRole('img', { name: 'Photo 1' }))
	await dialog.getByLabel('Caption').fill('Panel door')
	await dialog.getByRole('button', { name: 'Save caption' }).click()
	await expect(
		dialog.getByRole('heading', { name: 'Panel door' }),
	).toBeVisible()
	await dialog.getByRole('button', { name: 'Close' }).click()

	// A breaker's go in its pane, and the drawing says they're there
	await page.getByRole('button', { name: /^Slot 5: / }).click()
	const pane = page.getByRole('complementary', { name: 'Selected slot' })
	await pane.getByLabel('Notes').fill('Shared neutral with slot 7')
	await pane.getByRole('button', { name: 'Save', exact: true }).click()
	await expect(pane.getByText('Saved')).toBeVisible()
	await addPhoto(
		page,
		pane.getByRole('region', { name: 'Photos' }),
		'Breaker photo file',
	)
	await expect(
		page.getByRole('button', { name: /^Slot 5: .*has notes, has photos$/ }),
	).toBeVisible()

	// Everything is still there on the next visit
	await page.reload()
	await expect(pane.getByLabel('Notes')).toHaveValue(
		'Shared neutral with slot 7',
	)
	await expect(
		panelPhotos.getByRole('button', { name: 'View Panel door' }),
	).toBeVisible()

	// Deleting asks for a second click
	await pane.getByRole('button', { name: 'View Photo 1' }).click()
	await dialog.getByRole('button', { name: 'Delete photo' }).click()
	await dialog.getByRole('button', { name: 'Delete for good?' }).click()
	await expect(dialog).toHaveCount(0)
	expect(await prisma.panelPhoto.count({ where: { breakerId } })).toBe(0)
})

test('A file that isn’t a photo is refused with a reason', async ({
	page,
	login,
}) => {
	const user = await login()
	const { panelId } = await createPanelWithBreaker(user.id)
	await page.goto(`/users/${user.username}/panels/${panelId}`)
	await page.getByLabel('Panel photo file').setInputFiles({
		name: 'photo.jpg',
		mimeType: 'image/jpeg',
		buffer: Buffer.from('not a photo'),
	})
	await expect(page.getByText(/can’t be read/)).toBeVisible()
	expect(await prisma.panelPhoto.count({ where: { panelId } })).toBe(0)
})

test('Share pages show photos and notes only while the owner allows it', async ({
	page,
	browser,
	login,
}) => {
	const user = await login()
	const { panelId, breakerId } = await createPanelWithBreaker(user.id, TOKEN)
	await prisma.panel.update({
		where: { id: panelId },
		data: { notes: 'Key is under the mat' },
	})
	await prisma.breaker.update({
		where: { id: breakerId },
		data: { notes: 'Shared neutral' },
	})
	await page.goto(`/users/${user.username}/panels/${panelId}?slot=5`)
	const pane = page.getByRole('complementary', { name: 'Selected slot' })
	await addPhoto(
		page,
		pane.getByRole('region', { name: 'Photos' }),
		'Breaker photo file',
	)
	const { id: photoId } = await prisma.panelPhoto.findFirstOrThrow({
		where: { breakerId },
	})
	const photoPath = `/s/${TOKEN}/photos/${photoId}`

	const visitor = await browser.newContext()
	try {
		const visitorPage = await visitor.newPage()
		await visitorPage.goto(`/s/${TOKEN}`)
		await expect(
			visitorPage.getByRole('heading', { name: 'Garage Panel' }),
		).toBeVisible()
		// Not in what the page was sent, either
		const html = await visitorPage.content()
		expect(html).not.toContain('under the mat')
		expect(html).not.toContain('Shared neutral')
		expect(html).not.toContain(photoId)
		expect((await visitor.request.get(photoPath)).status()).toBe(404)

		await page.getByRole('button', { name: /^shared$/i }).click()
		const toggle = page.getByRole('checkbox', { name: 'Show photos and notes' })
		await expect(toggle).not.toBeChecked()
		await toggle.click()
		await expect(toggle).toBeEnabled()
		await expect(toggle).toBeChecked()

		await visitorPage.reload()
		await expect(visitorPage.getByText('Key is under the mat')).toBeVisible()
		const breakers = visitorPage.getByRole('region', { name: 'Breakers' })
		await expect(breakers.getByText('Shared neutral')).toBeVisible()
		await expectLoaded(breakers.getByRole('img'))
		expect((await visitor.request.get(photoPath)).status()).toBe(200)
		// The owner's address for the photo still needs a sign-in
		expect(
			(
				await visitor.request.get(`/resources/panel-photos/${photoId}`, {
					maxRedirects: 0,
				})
			).status(),
		).toBe(302)

		// Turning sharing off and on again starts private
		await page.getByRole('button', { name: /stop sharing/i }).click()
		await page.getByRole('button', { name: /^sure\?$/i }).click()
		await page.getByRole('button', { name: /create share link/i }).click()
		await expect(toggle).not.toBeChecked()
	} finally {
		await visitor.close()
	}
})

test('Users cannot see or change photos on panels they do not own', async ({
	page,
	login,
}) => {
	await login()
	const owner = await prisma.user.create({
		data: createUser(),
		select: { id: true },
	})
	try {
		const { panelId, breakerId } = await createPanelWithBreaker(owner.id)
		const photo = await prisma.panelPhoto.create({
			data: { breakerId, objectKey: `test/${breakerId}.jpg` },
		})
		const view = await page.request.get(`/resources/panel-photos/${photo.id}`)
		expect(view.status()).toBe(404)

		const file = {
			name: 'photo.png',
			mimeType: 'image/png',
			buffer: Buffer.from('x'),
		}
		const attempts: Array<Record<string, string | typeof file>> = [
			{ intent: 'add-photo', breakerId, photo: file },
			{ intent: 'add-photo', panelId, photo: file },
			{ intent: 'caption-photo', photoId: photo.id, caption: 'Mine' },
			{ intent: 'delete-photo', photoId: photo.id },
		]
		for (const multipart of attempts) {
			const response = await page.request.post('/resources/panel-photos', {
				multipart,
			})
			expect(response.status()).toBe(404)
		}
		expect(
			await prisma.panelPhoto.findMany({
				where: { OR: [{ breakerId }, { panelId }] },
			}),
		).toMatchObject([{ id: photo.id, caption: '' }])
	} finally {
		await prisma.user.delete({ where: { id: owner.id } })
	}
})
