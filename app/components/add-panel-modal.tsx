import { useState } from 'react'
import { Form, useActionData } from 'react-router'
import {
	BREAKER_COUNTS,
	DEFAULT_BREAKER_SIZES,
	LAYOUTS,
	PANEL_AMPERAGES,
	PANEL_LABEL_MAX,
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
	DialogTrigger,
} from './ui/dialog.tsx'
import { Icon } from './ui/icon.tsx'

export function AddPanelModal() {
	const [open, setOpen] = useState(false)
	const actionData = useActionData<FormResult>()
	const errors = actionData?.status === 'error' ? actionData : undefined

	const orientationOptions = [
		{ value: 'vertical', label: 'Vertical' },
		{ value: 'horizontal', label: 'Horizontal' },
	]

	const rowsOptions = [
		{ value: '1', label: '1 Row' },
		{ value: '2', label: '2 Rows' },
	]

	const breakerCountOptions = BREAKER_COUNTS.map((count) => ({
		value: String(count),
		label: String(count),
	}))

	const panelAmperageOptions = PANEL_AMPERAGES.map((amps) => ({
		value: String(amps),
		label: `${amps} Amps`,
	}))

	const defaultBreakerSizeOptions = DEFAULT_BREAKER_SIZES.map((amps) => ({
		value: String(amps),
		label: `${amps} Amps`,
	}))

	const layoutOptions = LAYOUTS.map((layout) => ({
		value: layout,
		label: layout,
	}))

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
							maxLength: PANEL_LABEL_MAX,
						}}
						errors={errors?.fieldErrors.label}
					/>

					<SelectField
						labelProps={{ children: 'Orientation' }}
						selectProps={{
							name: 'orientation',
							defaultValue: 'vertical',
						}}
						errors={errors?.fieldErrors.orientation}
						options={orientationOptions}
						placeholder="Select orientation"
					/>

					<SelectField
						labelProps={{ children: 'Rows' }}
						selectProps={{
							name: 'rows',
							defaultValue: '2',
						}}
						errors={errors?.fieldErrors.rows}
						options={rowsOptions}
						placeholder="Select number of rows"
					/>

					<SelectField
						labelProps={{ children: 'Breaker Count' }}
						selectProps={{
							name: 'breakerCount',
							defaultValue: '20',
						}}
						errors={errors?.fieldErrors.breakerCount}
						options={breakerCountOptions}
						placeholder="Select breaker count"
					/>

					<SelectField
						labelProps={{ children: 'Layout' }}
						selectProps={{
							name: 'layout',
							defaultValue: 'Odd | Even',
						}}
						errors={errors?.fieldErrors.layout}
						options={layoutOptions}
						placeholder="Select layout"
					/>

					<SelectField
						labelProps={{ children: 'Panel Amperage' }}
						selectProps={{
							name: 'panelAmperage',
							defaultValue: '200',
						}}
						errors={errors?.fieldErrors.panelAmperage}
						options={panelAmperageOptions}
						placeholder="Select panel amperage"
					/>

					<SelectField
						labelProps={{ children: 'Default Breaker Size' }}
						selectProps={{
							name: 'defaultBreakerSize',
							defaultValue: '20',
						}}
						errors={errors?.fieldErrors.defaultBreakerSize}
						options={defaultBreakerSizeOptions}
						placeholder="Select default breaker size"
					/>

					<ErrorList errors={errors?.formErrors} />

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
