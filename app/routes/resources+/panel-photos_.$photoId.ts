import { requireUserId } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { ownedPhotoWhere } from '#app/utils/panel-photos.server.ts'
import { photoResponse } from '#app/utils/photo-storage.server.ts'
import { type Route } from './+types/panel-photos_.$photoId.ts'

/** A photo, for the owner of the panel it's on. */
export async function loader({ request, params }: Route.LoaderArgs) {
	const userId = await requireUserId(request)
	const photo = await prisma.panelPhoto.findFirst({
		where: { id: params.photoId, ...ownedPhotoWhere(userId) },
		select: { objectKey: true },
	})
	if (!photo) throw new Response('Photo not found', { status: 404 })
	return photoResponse(request, photo.objectKey, {
		// A photo's image never changes
		'Cache-Control': 'private, max-age=31536000, immutable',
	})
}
