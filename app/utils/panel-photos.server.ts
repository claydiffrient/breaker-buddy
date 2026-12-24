/**
 * Adding, captioning and deleting photos of a user's panels and breakers.
 * Like panels.server.ts, each function checks ownership and returns a
 * `ServiceResult`.
 */
import { prisma } from './db.server.ts'
import { PHOTO_MAX_COUNT } from './panel-photos.ts'
import { PhotoCaptionSchema } from './panel-validation.ts'
import { fail, invalidField, ok, type ServiceResult } from './panels.server.ts'
import { deletePhotoFiles, storePhoto } from './photo-storage.server.ts'

export type PhotoTarget = { panelId: string } | { breakerId: string }

/** Matches the photos on a user's panels and on those panels' breakers. */
export function ownedPhotoWhere(userId: string) {
	return {
		OR: [
			{ panel: { ownerId: userId } },
			{ breaker: { panel: { ownerId: userId } } },
		],
	}
}

export async function addPhoto(
	userId: string,
	target: PhotoTarget,
	file: File,
): Promise<ServiceResult<{ id: string }>> {
	const owned =
		'panelId' in target
			? await prisma.panel.findFirst({
					where: { id: target.panelId, ownerId: userId },
					select: { _count: { select: { photos: true } } },
				})
			: await prisma.breaker.findFirst({
					where: { id: target.breakerId, panel: { ownerId: userId } },
					select: { _count: { select: { photos: true } } },
				})
	if (!owned) {
		return fail(
			'panelId' in target ? 'Panel not found' : 'Breaker not found',
			404,
		)
	}
	if (owned._count.photos >= PHOTO_MAX_COUNT) {
		return fail(
			`Only ${PHOTO_MAX_COUNT} photos fit here; delete one first`,
			409,
		)
	}

	const objectKey = await storePhoto(userId, file)
	if (!objectKey) {
		return fail('That file can’t be read. Use a JPEG, PNG or WebP photo.', 400)
	}
	try {
		const photo = await prisma.panelPhoto.create({
			data: { ...target, objectKey },
			select: { id: true },
		})
		return ok(photo)
	} catch (error) {
		await deletePhotoFiles([{ objectKey }])
		throw error
	}
}

export async function updatePhotoCaption(
	userId: string,
	{ photoId, caption }: { photoId: string; caption: unknown },
): Promise<ServiceResult> {
	const parsedCaption = PhotoCaptionSchema.safeParse(caption)
	if (!parsedCaption.success) {
		return invalidField('caption', parsedCaption.error)
	}
	const { count } = await prisma.panelPhoto.updateMany({
		where: { id: photoId, ...ownedPhotoWhere(userId) },
		data: { caption: parsedCaption.data },
	})
	if (count === 0) return fail('Photo not found', 404)
	return ok(null)
}

export async function deletePhoto(
	userId: string,
	photoId: string,
): Promise<ServiceResult> {
	const photo = await prisma.panelPhoto.findFirst({
		where: { id: photoId, ...ownedPhotoWhere(userId) },
		select: { id: true, objectKey: true },
	})
	if (!photo) return fail('Photo not found', 404)
	await prisma.panelPhoto.deleteMany({ where: { id: photo.id } })
	await deletePhotoFiles([photo])
	return ok(null)
}
