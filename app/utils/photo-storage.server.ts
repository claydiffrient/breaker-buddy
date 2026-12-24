/**
 * The image files behind panel and breaker photos. Each photo is stored twice,
 * resized once when it's uploaded, so showing one costs a small server only a
 * file read. They go wherever other uploads go (see storage.server.ts).
 */
import { createId } from '@paralleldrive/cuid2'
import sharp from 'sharp'
import { type PhotoSize } from './panel-photos.ts'
import {
	deleteFromStorage,
	readFromStorage,
	saveToStorage,
} from './storage.server.ts'

// Enough to zoom in and read a breaker's label
const FULL_SIZE = 2400
const THUMB_SIZE = 480
const INPUT_FORMATS = ['jpeg', 'png', 'webp']

function sizeKey(objectKey: string, size: PhotoSize) {
	return size === 'thumb'
		? objectKey.replace(/\.jpg$/, '-thumb.jpg')
		: objectKey
}

/**
 * Resizes and stores an uploaded photo, and returns its object key, or null if
 * the file isn't an image we can read. Re-encoding also drops the photo's
 * metadata, which on a phone includes where it was taken.
 */
export async function storePhoto(userId: string, file: File) {
	const input = Buffer.from(await file.arrayBuffer())
	let full: Buffer
	let thumb: Buffer
	try {
		const { format } = await sharp(input).metadata()
		if (!format || !INPUT_FORMATS.includes(format)) return null
		full = await resize(input, FULL_SIZE)
		thumb = await resize(full, THUMB_SIZE)
	} catch {
		// Not an image, or a damaged one
		return null
	}

	const objectKey = `users/${userId}/panel-photos/${createId()}.jpg`
	try {
		await saveToStorage(objectKey, toFile(full))
		await saveToStorage(sizeKey(objectKey, 'thumb'), toFile(thumb))
	} catch (error) {
		await deletePhotoFiles([{ objectKey }])
		throw error
	}
	return objectKey
}

function resize(input: Buffer, size: number) {
	return sharp(input)
		.rotate() // upright, following the orientation the camera recorded
		.resize(size, size, { fit: 'inside', withoutEnlargement: true })
		.flatten({ background: '#fff' })
		.jpeg({ quality: 82 })
		.toBuffer()
}

function toFile(image: Buffer) {
	return new File([new Uint8Array(image)], 'photo.jpg', { type: 'image/jpeg' })
}

/** The response for a photo the caller has checked this request may see. */
export async function photoResponse(
	request: Request,
	objectKey: string,
	headers: Record<string, string>,
) {
	const size =
		new URL(request.url).searchParams.get('size') === 'thumb' ? 'thumb' : 'full'
	const image = await readFromStorage(sizeKey(objectKey, size))
	if (!image) throw new Response('Photo not found', { status: 404 })
	return new Response(image, {
		headers: {
			'Content-Type': 'image/jpeg',
			'Content-Length': String(image.byteLength),
			'X-Content-Type-Options': 'nosniff',
			...headers,
		},
	})
}

/**
 * Deletes the files of photos whose records are already gone. A file that
 * can't be deleted is logged and left behind, since nothing points to it.
 */
export async function deletePhotoFiles(photos: { objectKey: string }[]) {
	const keys = photos.flatMap(({ objectKey }) => [
		objectKey,
		sizeKey(objectKey, 'thumb'),
	])
	for (const result of await Promise.allSettled(keys.map(deleteFromStorage))) {
		if (result.status === 'rejected') {
			console.error('Could not delete a photo file', result.reason)
		}
	}
}
