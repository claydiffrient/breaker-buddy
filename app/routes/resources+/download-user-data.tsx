import { requireUserId } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { getDomainUrl, getNoteImgSrc, getUserImgSrc } from '#app/utils/misc.tsx'
import { panelPhotoSrc } from '#app/utils/panel-photos.ts'
import { type Route } from './+types/download-user-data.ts'

const photoSelect = {
	id: true,
	caption: true,
	createdAt: true,
	updatedAt: true,
} as const

export async function loader({ request }: Route.LoaderArgs) {
	const userId = await requireUserId(request)
	const user = await prisma.user.findUniqueOrThrow({
		where: { id: userId },
		// this is one of the *few* instances where you can use "include" because
		// the goal is to literally get *everything*. Normally you should be
		// explicit with "select". We're using select for images because we don't
		// want to send back the entire blob of the image. We'll send a URL they can
		// use to download it instead.
		include: {
			image: {
				select: {
					id: true,
					createdAt: true,
					updatedAt: true,
					objectKey: true,
				},
			},
			notes: {
				include: {
					images: {
						select: {
							id: true,
							createdAt: true,
							updatedAt: true,
							objectKey: true,
						},
					},
				},
			},
			panels: {
				orderBy: { createdAt: 'asc' },
				include: {
					photos: { orderBy: { createdAt: 'asc' }, select: photoSelect },
					breakers: {
						orderBy: [{ position: 'asc' }, { subPosition: 'asc' }],
						include: {
							fixtures: { orderBy: { name: 'asc' } },
							photos: { orderBy: { createdAt: 'asc' }, select: photoSelect },
						},
					},
				},
			},
			rooms: { orderBy: { name: 'asc' } },
			unmappedFixtures: { orderBy: { name: 'asc' } },
			password: false, // <-- intentionally omit password
			sessions: true,
			roles: true,
		},
	})

	const domain = getDomainUrl(request)
	const withUrl = <T extends { id: string }>(photo: T) => ({
		...photo,
		url: domain + panelPhotoSrc(photo.id),
	})

	return Response.json({
		user: {
			...user,
			image: user.image
				? {
						...user.image,
						url: domain + getUserImgSrc(user.image.objectKey),
					}
				: null,
			notes: user.notes.map((note) => ({
				...note,
				images: note.images.map((image) => ({
					...image,
					url: domain + getNoteImgSrc(image.objectKey),
				})),
			})),
			panels: user.panels.map((panel) => ({
				...panel,
				photos: panel.photos.map(withUrl),
				breakers: panel.breakers.map((breaker) => ({
					...breaker,
					photos: breaker.photos.map(withUrl),
				})),
			})),
		},
	})
}
