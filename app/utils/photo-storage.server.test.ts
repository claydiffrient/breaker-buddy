import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

// The self-hosted setup: no S3 settings, so files go under UPLOADS_DIR. The
// module reads its settings when it loads, so load it after setting them.
let uploadsDir: string
let storage: typeof import('./photo-storage.server.ts')

beforeEach(async () => {
	uploadsDir = await mkdtemp(path.join(tmpdir(), 'uploads-'))
	vi.stubEnv('AWS_ENDPOINT_URL_S3', '')
	vi.stubEnv('UPLOADS_DIR', uploadsDir)
	vi.resetModules()
	storage = await import('./photo-storage.server.ts')
})

afterEach(async () => {
	vi.unstubAllEnvs()
	await rm(uploadsDir, { recursive: true })
})

async function load(objectKey: string, search = '') {
	const response = await storage.photoResponse(
		new Request(`http://localhost/photo${search}`),
		objectKey,
		{},
	)
	return sharp(await response.arrayBuffer()).metadata()
}

test('stores a phone photo resized, upright and without its metadata', async () => {
	// Orientation 6: the camera was turned, so the picture is really 3000 x 4000
	const photo = await sharp({
		create: { width: 4000, height: 3000, channels: 3, background: '#888' },
	})
		.withExif({
			IFD0: { Make: 'Phone' },
			IFD3: { GPSLatitude: '40/1 0/1 0/1' },
		})
		.withMetadata({ orientation: 6 })
		.jpeg()
		.toBuffer()
	expect((await sharp(photo).metadata()).exif).toBeDefined()

	const key = await storage.storePhoto(
		'user1',
		new File([new Uint8Array(photo)], 'IMG_1.jpg'),
	)

	const full = await load(key!)
	expect(full).toMatchObject({ format: 'jpeg', width: 1800, height: 2400 })
	expect(full.exif).toBeUndefined()
	expect(await load(key!, '?size=thumb')).toMatchObject({
		width: 360,
		height: 480,
	})
})

test('deleting a photo removes both of its files', async () => {
	const photo = await sharp({
		create: { width: 10, height: 10, channels: 3, background: '#888' },
	})
		.png()
		.toBuffer()
	const objectKey = await storage.storePhoto(
		'user1',
		new File([new Uint8Array(photo)], 'a.png'),
	)
	const folder = path.join(uploadsDir, path.dirname(objectKey!))
	expect(await readdir(folder)).toHaveLength(2)

	await storage.deletePhotoFiles([{ objectKey: objectKey! }])

	expect(await readdir(folder)).toEqual([])
	await expect(load(objectKey!)).rejects.toMatchObject({ status: 404 })
})

test.each([
	['text named like a photo', 'not a photo'],
	['SVG', '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'],
])('refuses %s', async (_, content) => {
	expect(
		await storage.storePhoto('user1', new File([content], 'photo.jpg')),
	).toBeNull()
	expect(await readdir(uploadsDir)).toEqual([])
})
