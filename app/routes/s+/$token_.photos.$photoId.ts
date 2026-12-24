import { prisma } from '#app/utils/db.server.ts'
import { photoResponse } from '#app/utils/photo-storage.server.ts'
import { isShareToken } from '#app/utils/share.ts'
import { type Route } from './+types/$token_.photos.$photoId.ts'

/**
 * A photo on a share page, for anyone with the link, while the owner is
 * showing photos and notes there.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
	const shared = { shareToken: params.token, shareDetails: true }
	const photo = isShareToken(params.token)
		? await prisma.panelPhoto.findFirst({
				where: {
					id: params.photoId,
					OR: [{ panel: shared }, { breaker: { panel: shared } }],
				},
				select: { objectKey: true },
			})
		: null
	if (!photo) throw new Response('Photo not found', { status: 404 })
	return photoResponse(request, photo.objectKey, {
		// Short, so photos stop loading soon after the owner hides them
		'Cache-Control': 'private, max-age=300',
		'X-Robots-Tag': 'noindex',
	})
}
