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
	DialogTrigger,
} from './ui/dialog.tsx'
import { Icon } from './ui/icon.tsx'
import { Field, SelectField } from './forms.tsx'

export function AddPanelModal() {
	const [open, setOpen] = useState(false)

	const orientationOptions = [
		{ value: 'vertical', label: 'Vertical' },
		{ value: 'horizontal', label: 'Horizontal' },
	]

	const rowsOptions = [
		{ value: '1', label: '1 Row' },
		{ value: '2', label: '2 Rows' },
	]

	const breakerCountOptions = [
		{ value: '2', label: '2' },
		{ value: '4', label: '4' },
		{ value: '6', label: '6' },
		{ value: '8', label: '8' },
		{ value: '10', label: '10' },
		{ value: '12', label: '12' },
		{ value: '16', label: '16' },
		{ value: '20', label: '20' },
		{ value: '24', label: '24' },
		{ value: '30', label: '30' },
		{ value: '40', label: '40' },
		{ value: '42', label: '42' },
	]

	const panelAmperageOptions = [
		{ value: '100', label: '100 Amps' },
		{ value: '125', label: '125 Amps' },
		{ value: '150', label: '150 Amps' },
		{ value: '200', label: '200 Amps' },
		{ value: '225', label: '225 Amps' },
		{ value: '400', label: '400 Amps' },
	]

	const defaultBreakerSizeOptions = [
		{ value: '15', label: '15 Amps' },
		{ value: '20', label: '20 Amps' },
		{ value: '25', label: '25 Amps' },
		{ value: '30', label: '30 Amps' },
		{ value: '40', label: '40 Amps' },
		{ value: '50', label: '50 Amps' },
		{ value: '60', label: '60 Amps' },
	]

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger asChild>
				<Button>
					<Icon name="plus" className="mr-2">
						Add Panel
					</Icon>
				</Button>
			</DialogTrigger>
			<DialogContent className="sm:max-w-[500px]">
				<DialogHeader>
					<DialogTitle>Add New Panel</DialogTitle>
					<DialogDescription>
						Create a new electrical panel. Fill in all the required information
						below.
					</DialogDescription>
				</DialogHeader>
				<Form method="post" className="space-y-4">
					<Field
						labelProps={{ children: 'Panel Label' }}
						inputProps={{
							name: 'label',
							placeholder: 'e.g., Main Panel, Garage Panel',
							required: true,
						}}
					/>

					<SelectField
						labelProps={{ children: 'Orientation' }}
						selectProps={{
							name: 'orientation',
							defaultValue: 'vertical',
						}}
						options={orientationOptions}
						placeholder="Select orientation"
					/>

					<SelectField
						labelProps={{ children: 'Rows' }}
						selectProps={{
							name: 'rows',
							defaultValue: '2',
						}}
						options={rowsOptions}
						placeholder="Select number of rows"
					/>

					<SelectField
						labelProps={{ children: 'Breaker Count' }}
						selectProps={{
							name: 'breakerCount',
							defaultValue: '20',
						}}
						options={breakerCountOptions}
						placeholder="Select breaker count"
					/>

					<SelectField
						labelProps={{ children: 'Layout' }}
						selectProps={{
							name: 'layout',
							defaultValue: 'Odd | Even',
						}}
						options={[{ value: 'Odd | Even', label: 'Odd | Even' }]}
						placeholder="Select layout"
					/>

					<SelectField
						labelProps={{ children: 'Panel Amperage' }}
						selectProps={{
							name: 'panelAmperage',
							defaultValue: '200',
						}}
						options={panelAmperageOptions}
						placeholder="Select panel amperage"
					/>

					<SelectField
						labelProps={{ children: 'Default Breaker Size' }}
						selectProps={{
							name: 'defaultBreakerSize',
							defaultValue: '20',
						}}
						options={defaultBreakerSizeOptions}
						placeholder="Select default breaker size"
					/>

					<DialogFooter>
						<Button
							type="button"
							variant="outline"
							onClick={() => setOpen(false)}
						>
							Cancel
						</Button>
						<Button type="submit">Create Panel</Button>
					</DialogFooter>
				</Form>
			</DialogContent>
		</Dialog>
	)
}
