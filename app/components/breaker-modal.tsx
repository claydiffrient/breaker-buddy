import { useState } from 'react'
import { type FetcherWithComponents, Link } from 'react-router'
import {
	BREAKER_TYPE_LABELS,
	BREAKER_TYPES,
	isTandem,
	isTwoPole,
	secondPoleSlot,
} from '#app/utils/breaker-rules.ts'
import {
	BREAKER_AMPERAGES,
	BREAKER_LABEL_MAX,
	type FormResult,
} from '#app/utils/panel-validation.ts'
import { ErrorList, Field, SelectField } from './forms.tsx'
import { type Breaker, type SlotSelection } from './panel-layout.tsx'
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

export interface SubpanelOption {
	id: string
	label: string
	/** id of the breaker that already feeds this panel, if any */
	fedById: string | null
}

interface BreakerModalProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	fetcher: FetcherWithComponents<FormResult>
	result?: Extract<FormResult, { status: 'error' }>
	selection: SlotSelection
	defaultBreakerSize: number
	/** The panel's slot numbering, which decides a 2-pole's second slot */
	panelLayout: string
	subpanelOptions: SubpanelOption[]
	/** The breaker's own page, where its fixtures are managed */
	breakerHref?: string
	/** Fixtures on the breaker, which removing it deletes too */
	fixtureCount?: number
}

const amperageOptions = BREAKER_AMPERAGES.map((amps) => ({
	value: String(amps),
	label: `${amps} Amps`,
}))

function slotName(
	breaker: Pick<Breaker, 'position' | 'positionEnd' | 'subPosition'>,
) {
	return breaker.positionEnd != null
		? `Slots ${breaker.position}–${breaker.positionEnd}`
		: `Slot ${breaker.position}${breaker.subPosition}`
}

export function BreakerModal({
	open,
	onOpenChange,
	fetcher,
	result,
	selection,
	defaultBreakerSize,
	panelLayout,
	subpanelOptions,
	breakerHref,
	fixtureCount = 0,
}: BreakerModalProps) {
	const { breaker, partner, position } = selection
	const isEditing = !!breaker
	// Adding the second half of a tandem fixes its type and half
	const addingTandemHalf = !breaker && !!partner
	const [type, setType] = useState<string>(
		breaker?.type ?? partner?.type ?? 'SINGLE_POLE',
	)
	const [confirmingRemove, setConfirmingRemove] = useState(false)
	const pendingIntent =
		fetcher.state === 'idle' ? undefined : fetcher.formData?.get('intent')

	const where = breaker
		? slotName(breaker)
		: addingTandemHalf
			? `Slot ${position}${selection.subPosition}`
			: isTwoPole(type)
				? `Slots ${position}–${secondPoleSlot(position, panelLayout)}`
				: `Slot ${position}`
	const title = isEditing ? `Edit Breaker · ${where}` : `Add Breaker · ${where}`
	const description = isEditing
		? 'Change the breaker or remove it from the panel.'
		: 'Configure the breaker for this slot.'

	// A panel already fed by another breaker can't be chosen
	const feedable = subpanelOptions.filter(
		(option) => !option.fedById || option.fedById === breaker?.id,
	)

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[420px]">
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription>{description}</DialogDescription>
				</DialogHeader>

				<fetcher.Form method="post" className="space-y-2">
					{isEditing ? (
						<input type="hidden" name="breakerId" value={breaker.id} />
					) : (
						<input type="hidden" name="position" value={position} />
					)}

					{addingTandemHalf ? (
						<>
							<input type="hidden" name="type" value={partner.type} />
							<input
								type="hidden"
								name="subPosition"
								value={selection.subPosition}
							/>
						</>
					) : (
						<SelectField
							labelProps={{ children: 'Breaker Type' }}
							selectProps={{
								name: 'type',
								defaultValue: type,
								onValueChange: setType,
							}}
							options={BREAKER_TYPES.map((value) => ({
								value,
								label: BREAKER_TYPE_LABELS[value],
							}))}
							errors={result?.fieldErrors.type}
						/>
					)}

					{isTandem(type) && !addingTandemHalf ? (
						<SelectField
							// Remount so the default follows a type change
							key={`half-${type}`}
							labelProps={{ children: 'Tandem Half' }}
							selectProps={{
								name: 'subPosition',
								defaultValue:
									breaker?.subPosition || selection.subPosition || 'A',
							}}
							options={[
								{ value: 'A', label: 'A' },
								{ value: 'B', label: 'B' },
							]}
							errors={result?.fieldErrors.subPosition}
						/>
					) : null}

					{type === 'SUBPANEL_FEEDER' ? (
						feedable.length > 0 ? (
							<SelectField
								labelProps={{ children: 'Feeds Panel' }}
								selectProps={{
									name: 'subpanelId',
									defaultValue: breaker?.subpanel?.id ?? feedable[0]!.id,
								}}
								options={feedable.map((option) => ({
									value: option.id,
									label: option.label,
								}))}
								errors={result?.fieldErrors.subpanelId}
							/>
						) : (
							<p className="text-muted-foreground pb-4 text-sm">
								Create the subpanel first: a feeder needs another of your panels
								to feed.
							</p>
						)
					) : null}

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

					<fieldset className="pb-2">
						<legend className="text-sm font-medium">Protection</legend>
						<p className="text-muted-foreground text-xs">
							Check both for a dual-function breaker.
						</p>
						<div className="flex gap-6 pt-2">
							<Checkbox
								name="gfci"
								label="GFCI"
								defaultChecked={breaker?.gfci ?? false}
							/>
							<Checkbox
								name="afci"
								label="AFCI"
								defaultChecked={breaker?.afci ?? false}
							/>
						</div>
					</fieldset>

					{type === 'SUBPANEL_FEEDER' || fixtureCount > 0 ? (
						// What it supplies already makes it in use
						<input type="hidden" name="isOccupied" value="on" />
					) : (
						<div className="pb-4">
							<Checkbox
								name="isOccupied"
								label="In use (clear for a spare)"
								defaultChecked={breaker?.isOccupied ?? true}
							/>
						</div>
					)}

					{breakerHref && breaker?.type !== 'SUBPANEL_FEEDER' ? (
						<Link
							to={breakerHref}
							className="text-primary block pb-2 text-sm font-medium"
						>
							Manage fixtures →
						</Link>
					) : null}

					<ErrorList
						errors={[
							...(result?.formErrors ?? []),
							...(result?.fieldErrors.position ?? []),
							...(result?.fieldErrors.breakerId ?? []),
						]}
					/>

					<DialogFooter className="gap-2">
						{/* Never a submit button: pressing Enter in a field runs the
						    form's first one */}
						{isEditing && (
							<Button
								type="button"
								variant="destructive"
								size="sm"
								onClick={() => setConfirmingRemove(true)}
								disabled={fetcher.state !== 'idle'}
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

				{breaker ? (
					<Dialog open={confirmingRemove} onOpenChange={setConfirmingRemove}>
						<DialogContent className="sm:max-w-[400px]">
							<DialogHeader>
								<DialogTitle>Remove this breaker?</DialogTitle>
								<DialogDescription>
									{removalWarning(breaker, fixtureCount)}
								</DialogDescription>
							</DialogHeader>
							<ErrorList errors={result?.formErrors} />
							<fetcher.Form method="post">
								<input type="hidden" name="breakerId" value={breaker.id} />
								<DialogFooter className="gap-2">
									<Button
										type="button"
										variant="outline"
										onClick={() => setConfirmingRemove(false)}
									>
										Keep Breaker
									</Button>
									<StatusButton
										type="submit"
										name="intent"
										value="delete"
										variant="destructive"
										status={pendingIntent === 'delete' ? 'pending' : 'idle'}
										disabled={fetcher.state !== 'idle'}
									>
										Remove Breaker
									</StatusButton>
								</DialogFooter>
							</fetcher.Form>
						</DialogContent>
					</Dialog>
				) : null}
			</DialogContent>
		</Dialog>
	)
}

function removalWarning(breaker: Breaker, fixtureCount: number) {
	const name = breaker.label
		? `${slotName(breaker)} · ${breaker.label}`
		: slotName(breaker)
	const fixtures =
		fixtureCount > 0
			? ` and its ${fixtureCount} fixture${fixtureCount === 1 ? '' : 's'}`
			: ''
	return `This deletes ${name}${fixtures}. This can’t be undone.`
}

function Checkbox({
	name,
	label,
	defaultChecked,
}: {
	name: string
	label: string
	defaultChecked: boolean
}) {
	return (
		<div className="flex items-center space-x-2">
			<input
				type="checkbox"
				id={name}
				name={name}
				defaultChecked={defaultChecked}
				className="rounded border-gray-300"
			/>
			<label htmlFor={name} className="text-sm font-medium">
				{label}
			</label>
		</div>
	)
}
