import { useState } from 'react'
import { useFetcher } from 'react-router'
import {
	FIXTURE_NAME_MAX,
	type FormResult,
} from '#app/utils/panel-validation.ts'
import { ErrorList, Field, SelectField } from './forms.tsx'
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

export interface BreakerOption {
	id: string
	label: string
}

/** A fetcher whose result only counts once the dialog has been reopened. */
function useDialogFetcher() {
	const fetcher = useFetcher<FormResult>()
	const [open, setOpen] = useState(false)
	const [dataAtOpen, setDataAtOpen] = useState<FormResult | undefined>()
	const result = fetcher.data !== dataAtOpen ? fetcher.data : undefined
	const dialogOpen =
		open && !(fetcher.state === 'idle' && result?.status === 'success')
	const onOpenChange = (next: boolean) => {
		if (next) setDataAtOpen(fetcher.data)
		setOpen(next)
	}
	const errors = result?.status === 'error' ? result : undefined
	return { fetcher, dialogOpen, onOpenChange, errors }
}

/**
 * Adds a fixture to the current breaker, or edits one (rename, or move it to
 * another breaker) when `fixture` is given.
 */
export function FixtureFormDialog({
	fixture,
	breakerId,
	breakerOptions,
	action,
	trigger,
}: {
	fixture?: { id: string; name: string }
	breakerId: string
	breakerOptions: BreakerOption[]
	/** The breaker's own route, when used on another page */
	action?: string
	trigger: React.ReactNode
}) {
	const { fetcher, dialogOpen, onOpenChange, errors } = useDialogFetcher()
	const isEditing = !!fixture

	return (
		<Dialog open={dialogOpen} onOpenChange={onOpenChange}>
			<DialogTrigger asChild>{trigger}</DialogTrigger>
			<DialogContent className="sm:max-w-[420px]">
				<DialogHeader>
					<DialogTitle>
						{isEditing ? 'Edit Fixture' : 'Add Fixture'}
					</DialogTitle>
					<DialogDescription>
						{isEditing
							? 'Rename the fixture or move it to another breaker.'
							: 'Name something this breaker powers.'}
					</DialogDescription>
				</DialogHeader>
				<fetcher.Form method="post" action={action} className="space-y-2">
					<input
						type="hidden"
						name="intent"
						value={isEditing ? 'update-fixture' : 'create-fixture'}
					/>
					{fixture ? (
						<input type="hidden" name="fixtureId" value={fixture.id} />
					) : null}
					<Field
						labelProps={{ children: 'Fixture Name' }}
						inputProps={{
							name: 'name',
							placeholder: 'e.g., Porch light, Dishwasher',
							required: true,
							maxLength: FIXTURE_NAME_MAX,
							defaultValue: fixture?.name,
						}}
						errors={errors?.fieldErrors.name}
					/>
					{isEditing ? (
						<SelectField
							labelProps={{ children: 'Breaker' }}
							selectProps={{ name: 'breakerId', defaultValue: breakerId }}
							options={breakerOptions.map((option) => ({
								value: option.id,
								label: option.label,
							}))}
							errors={errors?.fieldErrors.breakerId}
						/>
					) : null}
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
							{isEditing ? 'Save Fixture' : 'Add Fixture'}
						</StatusButton>
					</DialogFooter>
				</fetcher.Form>
			</DialogContent>
		</Dialog>
	)
}

export function DeleteFixtureDialog({
	fixture,
	action,
	trigger,
}: {
	fixture: { id: string; name: string }
	/** The breaker's own route, when used on another page */
	action?: string
	trigger: React.ReactNode
}) {
	const { fetcher, dialogOpen, onOpenChange, errors } = useDialogFetcher()
	return (
		<Dialog open={dialogOpen} onOpenChange={onOpenChange}>
			<DialogTrigger asChild>{trigger}</DialogTrigger>
			<DialogContent className="sm:max-w-[400px]">
				<DialogHeader>
					<DialogTitle>Delete Fixture</DialogTitle>
					<DialogDescription>
						Delete “{fixture.name}”? This can’t be undone.
					</DialogDescription>
				</DialogHeader>
				<ErrorList errors={errors?.formErrors} />
				<fetcher.Form method="post" action={action}>
					<input type="hidden" name="fixtureId" value={fixture.id} />
					<DialogFooter className="gap-2">
						<DialogClose asChild>
							<Button type="button" variant="outline">
								Cancel
							</Button>
						</DialogClose>
						<StatusButton
							type="submit"
							name="intent"
							value="delete-fixture"
							variant="destructive"
							status={fetcher.state === 'idle' ? 'idle' : 'pending'}
							disabled={fetcher.state !== 'idle'}
						>
							Delete Fixture
						</StatusButton>
					</DialogFooter>
				</fetcher.Form>
			</DialogContent>
		</Dialog>
	)
}
