import { ROOM_NAME_MAX } from '#app/utils/panel-validation.ts'
import { useDialogFetcher } from './fixture-dialogs.tsx'
import { ErrorList, Field } from './forms.tsx'
import { Button } from './ui/button.tsx'
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from './ui/dialog.tsx'
import { StatusButton } from './ui/status-button.tsx'

/** Adds a room, or renames one when `room` is given. */
export function RoomFormDialog({
	room,
	trigger,
}: {
	room?: { name: string }
	trigger: React.ReactNode
}) {
	const { fetcher, dialogOpen, onOpenChange, errors } = useDialogFetcher()
	return (
		<Dialog open={dialogOpen} onOpenChange={onOpenChange}>
			<DialogTrigger asChild>{trigger}</DialogTrigger>
			<DialogContent className="sm:max-w-[420px]">
				<DialogHeader>
					<DialogTitle>{room ? 'Rename Room' : 'Add Room'}</DialogTitle>
					<DialogDescription>
						{room
							? 'Its fixtures stay in the room.'
							: 'You can choose its fixtures next.'}
					</DialogDescription>
				</DialogHeader>
				<fetcher.Form method="post" className="space-y-2">
					<input
						type="hidden"
						name="intent"
						value={room ? 'rename-room' : 'create-room'}
					/>
					<Field
						labelProps={{ children: 'Room Name' }}
						inputProps={{
							name: 'name',
							placeholder: 'e.g., Kitchen',
							required: true,
							maxLength: ROOM_NAME_MAX,
							defaultValue: room?.name,
							autoComplete: 'off',
						}}
						errors={errors?.fieldErrors.name}
					/>
					<ErrorList errors={errors?.formErrors} />
					<DialogFooter className="gap-2">
						<DialogClose asChild>
							<Button type="button" variant="outline">
								Cancel
							</Button>
						</DialogClose>
						<StatusButton
							type="submit"
							status={fetcher.state === 'idle' ? 'idle' : 'pending'}
							disabled={fetcher.state !== 'idle'}
						>
							{room ? 'Save Room' : 'Add Room'}
						</StatusButton>
					</DialogFooter>
				</fetcher.Form>
			</DialogContent>
		</Dialog>
	)
}

export function DeleteRoomDialog({
	room,
	trigger,
}: {
	room: { name: string }
	trigger: React.ReactNode
}) {
	const { fetcher, dialogOpen, onOpenChange, errors } = useDialogFetcher()
	return (
		<Dialog open={dialogOpen} onOpenChange={onOpenChange}>
			<DialogTrigger asChild>{trigger}</DialogTrigger>
			<DialogContent className="sm:max-w-[400px]">
				<DialogHeader>
					<DialogTitle>Delete Room</DialogTitle>
					<DialogDescription>
						Delete “{room.name}”? Its fixtures stay on their breakers, without a
						room.
					</DialogDescription>
				</DialogHeader>
				<ErrorList errors={errors?.formErrors} />
				<fetcher.Form method="post">
					<DialogFooter className="gap-2">
						<DialogClose asChild>
							<Button type="button" variant="outline">
								Cancel
							</Button>
						</DialogClose>
						<StatusButton
							type="submit"
							name="intent"
							value="delete-room"
							variant="destructive"
							status={fetcher.state === 'idle' ? 'idle' : 'pending'}
							disabled={fetcher.state !== 'idle'}
						>
							Delete Room
						</StatusButton>
					</DialogFooter>
				</fetcher.Form>
			</DialogContent>
		</Dialog>
	)
}
