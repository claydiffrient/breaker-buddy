/** Photos of panels and breakers: what the browser and server both need. */

export const PHOTO_MAX_BYTES = 20 * 1024 * 1024
export const PHOTO_MAX_COUNT = 12

/** Listing types, not image/*, makes iPhones convert HEIC photos to JPEG. */
export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp'

export const PHOTO_TOO_LARGE_MESSAGE = `Photos can be up to ${PHOTO_MAX_BYTES / 1024 / 1024} MB`

export type PhotoSize = 'full' | 'thumb'

export interface Photo {
	id: string
	caption: string
}

/** Where a photo's owner loads it from. */
export function panelPhotoSrc(photoId: string, size: PhotoSize = 'full') {
	return withSize(`/resources/panel-photos/${photoId}`, size)
}

/** Where visitors to a share page load a photo from. */
export function sharedPhotoSrc(
	shareToken: string,
	photoId: string,
	size: PhotoSize = 'full',
) {
	return withSize(`/s/${shareToken}/photos/${photoId}`, size)
}

function withSize(path: string, size: PhotoSize) {
	return size === 'thumb' ? `${path}?size=thumb` : path
}
