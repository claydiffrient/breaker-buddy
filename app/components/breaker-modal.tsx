import { useState } from 'react'
import { Form } from 'react-router'
import { Button } from './ui/button.tsx'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from './ui/dialog.tsx'
import { Field, SelectField } from './forms.tsx'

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
	position: number
	breaker?: Breaker
	defaultBreakerSize: number
}

export function BreakerModal({ 
	open, 
	onOpenChange, 
	position, 
	breaker, 
	defaultBreakerSize 
}: BreakerModalProps) {
	const isEditing = !!breaker
	const isOccupied = breaker?.isOccupied || false

	const amperageOptions = [
		{ value: '15', label: '15 Amps' },
		{ value: '20', label: '20 Amps' },
		{ value: '25', label: '25 Amps' },
		{ value: '30', label: '30 Amps' },
		{ value: '40', label: '40 Amps' },
		{ value: '50', label: '50 Amps' },
		{ value: '60', label: '60 Amps' },
		{ value: '70', label: '70 Amps' },
		{ value: '80', label: '80 Amps' },
		{ value: '90', label: '90 Amps' },
		{ value: '100', label: '100 Amps' },
	]

	const getTitle = () => {
		if (isEditing) {
			return isOccupied ? `Edit Breaker at Position ${position}` : `Add Breaker at Position ${position}`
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
					<DialogDescription>
						{getDescription()}
					</DialogDescription>
				</DialogHeader>

				<Form method="post" className="space-y-4">
					<input type="hidden" name="position" value={position} />
					<input type="hidden" name="breakerId" value={breaker?.id || ''} />
					
					<Field
						labelProps={{ children: 'Breaker Label (Optional)' }}
						inputProps={{
							name: 'label',
							placeholder: 'e.g., Kitchen Outlets, Living Room Lights',
							defaultValue: breaker?.label || '',
						}}
					/>

					<SelectField
						labelProps={{ children: 'Amperage Rating' }}
						selectProps={{
							name: 'amperage',
							defaultValue: breaker?.amperage?.toString() || defaultBreakerSize.toString(),
						}}
						options={amperageOptions}
						placeholder="Select amperage"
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

					<DialogFooter className="gap-2">
						{isEditing && isOccupied && (
							<Button
								type="submit"
								name="intent"
								value="delete"
								variant="destructive"
								size="sm"
							>
								Remove Breaker
							</Button>
						)}
						<Button
							type="button"
							variant="outline"
							onClick={() => onOpenChange(false)}
						>
							Cancel
						</Button>
						<Button 
							type="submit" 
							name="intent" 
							value={isEditing ? "update" : "create"}
						>
							{isEditing ? 'Update' : 'Add'} Breaker
						</Button>
					</DialogFooter>
				</Form>
			</DialogContent>
		</Dialog>
	)
}
