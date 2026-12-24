import {
	MaxFileSizeExceededError,
	parseFormData,
} from '@mjackson/form-data-parser'
import { data } from 'react-router'
import { requireUserId } from '#app/utils/auth.server.ts'
import {
	PHOTO_MAX_BYTES,
	PHOTO_TOO_LARGE_MESSAGE,
} from '#app/utils/panel-photos.ts'
import {
	addPhoto,
	deletePhoto,
	updatePhotoCaption,
} from '#app/utils/panel-photos.server.ts'
import { type FormResult } from '#app/utils/panel-validation.ts'
import { fail, failureData } from '#app/utils/panels.server.ts'
import { type Route } from './+types/panel-photos.ts'

/** Adds, captions and deletes photos. Every form is multipart/form-data. */
export async function action({ request }: Route.ActionArgs) {
	const userId = await requireUserId(request)

	let formData: FormData
	try {
		formData = await parseFormData(request, {
			maxFileSize: PHOTO_MAX_BYTES,
			maxFiles: 1,
		})
	} catch (error) {
		if (error instanceof MaxFileSizeExceededError) {
			return failureData(fail(PHOTO_TOO_LARGE_MESSAGE, 413))
		}
		throw error
	}

	const result = await changePhoto(userId, formData)
	return result.ok
		? data({ status: 'success' } satisfies FormResult)
		: failureData(result)
}

async function changePhoto(userId: string, formData: FormData) {
	const text = (name: string) => {
		const value = formData.get(name)
		return typeof value === 'string' ? value : ''
	}
	switch (formData.get('intent')) {
		case 'add-photo': {
			const file = formData.get('photo')
			if (!(file instanceof File) || file.size === 0) {
				return fail('Choose a photo', 400)
			}
			const breakerId = text('breakerId')
			return addPhoto(
				userId,
				breakerId ? { breakerId } : { panelId: text('panelId') },
				file,
			)
		}
		case 'caption-photo':
			return updatePhotoCaption(userId, {
				photoId: text('photoId'),
				caption: text('caption'),
			})
		case 'delete-photo':
			return deletePhoto(userId, text('photoId'))
		default:
			return fail('Invalid intent', 400)
	}
}
