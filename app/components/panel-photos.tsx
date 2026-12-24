import { useId, useRef, useState } from 'react'
import { useFetcher } from 'react-router'
import { useDoubleCheck } from '#app/utils/misc.tsx'
import {
	panelPhotoSrc,
	PHOTO_ACCEPT,
	PHOTO_MAX_BYTES,
	PHOTO_MAX_COUNT,
	PHOTO_TOO_LARGE_MESSAGE,
	type Photo,
} from '#app/utils/panel-photos.ts'
import {
	PHOTO_CAPTION_MAX,
	type FormResult,
} from '#app/utils/panel-validation.ts'
import { ErrorList, Field } from './forms.tsx'
import { Button } from './ui/button.tsx'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from './ui/dialog.tsx'
import { Icon } from './ui/icon.tsx'
import { StatusButton } from './ui/status-button.tsx'

const PHOTOS_ACTION = '/resources/panel-photos'

/** The photos of a panel or of one breaker, with a button to add another. */
export function PanelPhotos({
	target,
	photos,
	className,
}: {
	target: { panelId: string } | { breakerId: string }
	photos: Photo[]
	className?: string
}) {
	const fetcher = useFetcher<FormResult>()
	const inputRef = useRef<HTMLInputElement>(null)
	const headingId = useId()
	const [tooLarge, setTooLarge] = useState(false)
	const uploading = fetcher.state !== 'idle'
	const ofPanel = 'panelId' in target
	const Heading = ofPanel ? 'h2' : 'h3'
	const errors = tooLarge
		? [PHOTO_TOO_LARGE_MESSAGE]
		: !uploading && fetcher.data?.status === 'error'
			? fetcher.data.formErrors
			: []

	function upload(input: HTMLInputElement) {
		const file = input.files?.[0]
		// Cleared so that choosing the same photo again counts as a change
		input.value = ''
		if (!file) return
		setTooLarge(file.size > PHOTO_MAX_BYTES)
		if (file.size > PHOTO_MAX_BYTES) return
		const formData = new FormData()
		formData.set('intent', 'add-photo')
		for (const [name, id] of Object.entries(target)) formData.set(name, id)
		formData.set('photo', file)
		void fetcher.submit(formData, {
			method: 'post',
			action: PHOTOS_ACTION,
			encType: 'multipart/form-data',
		})
	}

	return (
		<section aria-labelledby={headingId} className={className}>
			<Heading
				id={headingId}
				className={
					ofPanel ? 'mb-2 text-lg font-semibold' : 'mb-2 text-sm font-medium'
				}
			>
				{ofPanel ? 'Panel photos' : 'Photos'}
			</Heading>
			{photos.length > 0 ? (
				<ul className="mb-3 grid grid-cols-3 gap-2">
					{photos.map((photo, index) => (
						<li key={photo.id}>
							<PhotoDialog
								photo={photo}
								name={photo.caption || `Photo ${index + 1}`}
							/>
						</li>
					))}
				</ul>
			) : null}
			<input
				ref={inputRef}
				type="file"
				accept={PHOTO_ACCEPT}
				aria-label={ofPanel ? 'Panel photo file' : 'Breaker photo file'}
				className="hidden"
				onChange={(event) => upload(event.currentTarget)}
			/>
			{photos.length < PHOTO_MAX_COUNT ? (
				<StatusButton
					type="button"
					variant="outline"
					size="sm"
					status={uploading ? 'pending' : 'idle'}
					disabled={uploading}
					onClick={() => inputRef.current?.click()}
				>
					<Icon name="camera">{uploading ? 'Adding photo' : 'Add photo'}</Icon>
				</StatusButton>
			) : null}
			<div role="alert" className="mt-2">
				<ErrorList errors={errors} />
			</div>
		</section>
	)
}

/** A thumbnail that opens the photo, where it can be captioned or deleted. */
function PhotoDialog({ photo, name }: { photo: Photo; name: string }) {
	const captionFetcher = useFetcher<FormResult>()
	const deleteFetcher = useFetcher<FormResult>()
	const deleteCheck = useDoubleCheck()
	const captionId = useId()
	const [dirty, setDirty] = useState(false)
	const saving = captionFetcher.state !== 'idle'
	const captionErrors =
		!saving && captionFetcher.data?.status === 'error'
			? [
					...captionFetcher.data.formErrors,
					...(captionFetcher.data.fieldErrors.caption ?? []),
				]
			: []
	const saved = !saving && !dirty && captionFetcher.data?.status === 'success'

	return (
		<Dialog>
			<DialogTrigger asChild>
				<button
					type="button"
					className="focus-visible:ring-ring block w-full rounded-md focus-visible:ring-4 focus-visible:outline-none"
				>
					<img
						src={panelPhotoSrc(photo.id, 'thumb')}
						alt={`View ${name}`}
						loading="lazy"
						className="bg-muted aspect-square w-full rounded-md object-cover"
					/>
				</button>
			</DialogTrigger>
			<DialogContent className="sm:max-w-3xl">
				<DialogHeader>
					<DialogTitle className="pr-6 wrap-anywhere">{name}</DialogTitle>
					<DialogDescription>
						<a
							href={panelPhotoSrc(photo.id)}
							target="_blank"
							rel="noreferrer"
							className="underline"
						>
							Open full size
						</a>
					</DialogDescription>
				</DialogHeader>
				<img
					src={panelPhotoSrc(photo.id)}
					alt={name}
					className="bg-muted mx-auto max-h-[60dvh] min-h-24 max-w-full rounded-md object-contain"
				/>
				<captionFetcher.Form
					method="post"
					action={PHOTOS_ACTION}
					encType="multipart/form-data"
					onChange={() => setDirty(true)}
					onSubmit={() => setDirty(false)}
				>
					<input type="hidden" name="photoId" value={photo.id} />
					<Field
						labelProps={{ children: 'Caption' }}
						inputProps={{
							id: captionId,
							name: 'caption',
							defaultValue: photo.caption,
							maxLength: PHOTO_CAPTION_MAX,
							placeholder: 'e.g., Inside of the panel door',
							autoComplete: 'off',
						}}
						errors={captionErrors}
					/>
					<div className="flex items-center gap-3">
						<StatusButton
							type="submit"
							name="intent"
							value="caption-photo"
							size="sm"
							status={saving ? 'pending' : 'idle'}
							disabled={saving}
						>
							Save caption
						</StatusButton>
						<p role="status" className="text-muted-foreground text-sm">
							{saved ? 'Saved' : ''}
						</p>
					</div>
				</captionFetcher.Form>
				<deleteFetcher.Form
					method="post"
					action={PHOTOS_ACTION}
					encType="multipart/form-data"
					className="border-t pt-4"
				>
					<input type="hidden" name="photoId" value={photo.id} />
					<Button
						{...deleteCheck.getButtonProps({
							type: 'submit',
							name: 'intent',
							value: 'delete-photo',
						})}
						variant={deleteCheck.doubleCheck ? 'destructive' : 'outline'}
						size="sm"
						disabled={deleteFetcher.state !== 'idle'}
					>
						<Icon name="trash">
							{deleteCheck.doubleCheck ? 'Delete for good?' : 'Delete photo'}
						</Icon>
					</Button>
					<ErrorList
						errors={
							deleteFetcher.data?.status === 'error'
								? deleteFetcher.data.formErrors
								: []
						}
					/>
				</deleteFetcher.Form>
			</DialogContent>
		</Dialog>
	)
}
