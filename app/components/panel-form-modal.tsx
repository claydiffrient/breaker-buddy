import { useId, useState } from 'react'
import { useFetcher } from 'react-router'
import {
	BREAKER_COUNT_MAX,
	DEFAULT_BREAKER_SIZES,
	FLOOR_AREA_MAX,
	LAYOUTS,
	PANEL_AMPERAGES,
	PANEL_LABEL_MAX,
	PANEL_LOCATION_MAX,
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
import { StatusButton } from './ui/status-button.tsx'

export interface PanelFormValues {
	label: string
	location: string
	orientation: string
	breakerCount: number
	layout: string
	panelAmperage: number
	defaultBreakerSize: number
	floorArea: number | null
}

/**
 * Creates a panel (posting to the panel list, which redirects to the new
 * panel), or edits one when `panel` is given (posting to the panel's page).
 */
export function PanelFormModal({
	panel,
	action,
	trigger,
}: {
	panel?: PanelFormValues
	action?: string
	trigger: React.ReactNode
}) {
	const [open, setOpen] = useState(false)
	const fetcher = useFetcher<FormResult>()
	const [dataAtOpen, setDataAtOpen] = useState<FormResult | undefined>()
	// Only results from submissions made since this dialog opened count
	const result = fetcher.data !== dataAtOpen ? fetcher.data : undefined
	const errors = result?.status === 'error' ? result : undefined
	const isEditing = !!panel
	const floorAreaHelpId = useId()
	// Close once a submission from this dialog succeeds
	const dialogOpen =
		open && !(fetcher.state === 'idle' && result?.status === 'success')

	const orientationOptions = [
		{ value: 'vertical', label: 'Vertical' },
		{ value: 'horizontal', label: 'Horizontal' },
	]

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
		<Dialog
			open={dialogOpen}
			onOpenChange={(next) => {
				if (next) setDataAtOpen(fetcher.data)
				setOpen(next)
			}}
		>
			<DialogTrigger asChild>{trigger}</DialogTrigger>
			<DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[500px]">
				<DialogHeader>
					<DialogTitle>
						{isEditing ? 'Edit Panel' : 'Add New Panel'}
					</DialogTitle>
					<DialogDescription>
						{isEditing
							? 'Change the panel’s name, location or specifications.'
							: 'Create a new electrical panel. Fill in all the required information below.'}
					</DialogDescription>
				</DialogHeader>
				<fetcher.Form method="post" action={action} className="space-y-4">
					{isEditing ? (
						<input type="hidden" name="intent" value="update-panel" />
					) : null}
					<Field
						labelProps={{ children: 'Name' }}
						inputProps={{
							name: 'label',
							placeholder: 'e.g., Main Panel, Garage Panel',
							required: true,
							maxLength: PANEL_LABEL_MAX,
							defaultValue: panel?.label,
						}}
						errors={errors?.fieldErrors.label}
					/>

					<Field
						labelProps={{ children: 'Location (Optional)' }}
						inputProps={{
							name: 'location',
							placeholder: 'e.g., Basement utility room, Garage',
							maxLength: PANEL_LOCATION_MAX,
							defaultValue: panel?.location,
						}}
						errors={errors?.fieldErrors.location}
					/>

					<SelectField
						labelProps={{ children: 'Orientation' }}
						selectProps={{
							name: 'orientation',
							defaultValue: panel ? String(panel.orientation) : 'vertical',
						}}
						errors={errors?.fieldErrors.orientation}
						options={orientationOptions}
						placeholder="Select orientation"
					/>

					<Field
						labelProps={{ children: 'Breaker Count' }}
						inputProps={{
							name: 'breakerCount',
							type: 'number',
							min: 1,
							max: BREAKER_COUNT_MAX,
							required: true,
							defaultValue: panel?.breakerCount ?? 20,
						}}
						errors={errors?.fieldErrors.breakerCount}
					/>

					<SelectField
						labelProps={{ children: 'Layout' }}
						selectProps={{
							name: 'layout',
							defaultValue: panel ? String(panel.layout) : 'Odd | Even',
						}}
						errors={errors?.fieldErrors.layout}
						options={layoutOptions}
						placeholder="Select layout"
					/>

					<SelectField
						labelProps={{ children: 'Panel Amperage' }}
						selectProps={{
							name: 'panelAmperage',
							defaultValue: panel ? String(panel.panelAmperage) : '200',
						}}
						errors={errors?.fieldErrors.panelAmperage}
						options={panelAmperageOptions}
						placeholder="Select panel amperage"
					/>

					<SelectField
						labelProps={{ children: 'Default Breaker Size' }}
						selectProps={{
							name: 'defaultBreakerSize',
							defaultValue: panel ? String(panel.defaultBreakerSize) : '20',
						}}
						errors={errors?.fieldErrors.defaultBreakerSize}
						options={defaultBreakerSizeOptions}
						placeholder="Select default breaker size"
					/>

					<div>
						<Field
							labelProps={{ children: 'Home floor area in sq ft (optional)' }}
							inputProps={{
								name: 'floorArea',
								type: 'number',
								min: 1,
								max: FLOOR_AREA_MAX,
								placeholder: 'e.g., 1800',
								defaultValue: panel?.floorArea ?? '',
								// An error takes the place of the help text
								...(errors?.fieldErrors.floorArea
									? {}
									: { 'aria-describedby': floorAreaHelpId }),
							}}
							errors={errors?.fieldErrors.floorArea}
						/>
						{errors?.fieldErrors.floorArea ? null : (
							<p
								id={floorAreaHelpId}
								className="text-muted-foreground -mt-6 text-xs"
							>
								Only for a home’s main panel. It’s used to estimate the load.
							</p>
						)}
					</div>

					<ErrorList errors={errors?.formErrors} />

					<DialogFooter>
						<Button
							type="button"
							variant="outline"
							onClick={() => setOpen(false)}
						>
							Cancel
						</Button>
						<StatusButton
							type="submit"
							status={fetcher.state === 'idle' ? 'idle' : 'pending'}
							disabled={fetcher.state !== 'idle'}
						>
							{isEditing ? 'Save Changes' : 'Create Panel'}
						</StatusButton>
					</DialogFooter>
				</fetcher.Form>
			</DialogContent>
		</Dialog>
	)
}
