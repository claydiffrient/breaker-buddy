import { type FetcherWithComponents } from 'react-router'
import {
	BREAKER_AMPERAGES,
	BREAKER_LABEL_MAX,
	type FormResult,
} from '#app/utils/panel-validation.ts'
import { ErrorList, Field, SelectField } from './forms.tsx'
import { Button } from './ui/button.tsx'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from './ui/dialog.tsx'
import { StatusButton } from './ui/status-button.tsx'

interface Breaker {
	id: string
	position: number
	amperage: number
	label: string | null
	isOccupied: boolean
}

interface BreakerModalProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	fetcher: FetcherWithComponents<FormResult>
	result?: Extract<FormResult, { status: 'error' }>
	position: number
	breaker?: Breaker
	defaultBreakerSize: number
}

const amperageOptions = BREAKER_AMPERAGES.map((amps) => ({
	value: String(amps),
	label: `${amps} Amps`,
}))

export function BreakerModal({
	open,
	onOpenChange,
	fetcher,
	result,
	position,
	breaker,
	defaultBreakerSize,
}: BreakerModalProps) {
	const isEditing = !!breaker
	const isOccupied = breaker?.isOccupied || false
	const pendingIntent =
		fetcher.state === 'idle' ? undefined : fetcher.formData?.get('intent')

	const getTitle = () => {
		if (isEditing) {
			return isOccupied
				? `Edit Breaker at Position ${position}`
				: `Add Breaker at Position ${position}`
		}
		return `Add Breaker at Position ${position}`
	}

	const getDescription = () => {
		if (isEditing && isOccupied) {
			return 'Modify the breaker settings or remove it from this position.'
		}
		return 'Configure the breaker for this panel position.'
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-[400px]">
				<DialogHeader>
					<DialogTitle>{getTitle()}</DialogTitle>
					<DialogDescription>{getDescription()}</DialogDescription>
				</DialogHeader>

				<fetcher.Form method="post" className="space-y-4">
					{isEditing ? (
						<input type="hidden" name="breakerId" value={breaker.id} />
					) : (
						<input type="hidden" name="position" value={position} />
					)}

					<Field
						labelProps={{ children: 'Breaker Label (Optional)' }}
						inputProps={{
							name: 'label',
							placeholder: 'e.g., Kitchen Outlets, Living Room Lights',
							defaultValue: breaker?.label || '',
							maxLength: BREAKER_LABEL_MAX,
						}}
						errors={result?.fieldErrors.label}
					/>

					<SelectField
						labelProps={{ children: 'Amperage Rating' }}
						selectProps={{
							name: 'amperage',
							defaultValue:
								breaker?.amperage?.toString() || defaultBreakerSize.toString(),
						}}
						options={amperageOptions}
						placeholder="Select amperage"
						errors={result?.fieldErrors.amperage}
					/>

					<div className="flex items-center space-x-2">
						<input
							type="checkbox"
							id="isOccupied"
							name="isOccupied"
							defaultChecked={isOccupied}
							className="rounded border-gray-300"
						/>
						<label htmlFor="isOccupied" className="text-sm font-medium">
							Mark as occupied
						</label>
					</div>

					<ErrorList
						errors={[
							...(result?.formErrors ?? []),
							...(result?.fieldErrors.position ?? []),
							...(result?.fieldErrors.breakerId ?? []),
						]}
					/>

					<DialogFooter className="gap-2">
						{isEditing && isOccupied && (
							<StatusButton
								type="submit"
								name="intent"
								value="delete"
								variant="destructive"
								size="sm"
								status={pendingIntent === 'delete' ? 'pending' : 'idle'}
								disabled={fetcher.state !== 'idle'}
							>
								Remove Breaker
							</StatusButton>
						)}
						<Button
							type="button"
							variant="outline"
							onClick={() => onOpenChange(false)}
						>
							Cancel
						</Button>
						<StatusButton
							type="submit"
							name="intent"
							value={isEditing ? 'update' : 'create'}
							status={
								pendingIntent === 'create' || pendingIntent === 'update'
									? 'pending'
									: 'idle'
							}
							disabled={fetcher.state !== 'idle'}
						>
							{isEditing ? 'Update' : 'Add'} Breaker
						</StatusButton>
					</DialogFooter>
				</fetcher.Form>
			</DialogContent>
		</Dialog>
	)
}
