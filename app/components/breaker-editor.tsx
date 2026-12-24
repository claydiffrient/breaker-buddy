import { useCallback, useId, useRef, useState } from 'react'
import { Link, useBlocker, useFetcher } from 'react-router'
import {
	BREAKER_TYPE_LABELS,
	BREAKER_TYPES,
	breakerSlotName,
	isTandem,
	isTwoPole,
	secondPoleSlot,
} from '#app/utils/breaker-rules.ts'
import { type Photo } from '#app/utils/panel-photos.ts'
import { checkBreaker } from '#app/utils/load-checks.ts'
import { slotKey, type SlotSelection } from '#app/utils/panel-slots.ts'
import {
	BREAKER_AMPERAGES,
	BREAKER_LABEL_MAX,
	FIXTURE_NAME_MAX,
	NOTES_MAX,
	ROOM_NAME_MAX,
	type FormResult,
} from '#app/utils/panel-validation.ts'
import {
	type BreakerOption,
	DeleteFixtureDialog,
	FixtureFormDialog,
} from './fixture-dialogs.tsx'
import { ErrorList, Field, SelectField, TextareaField } from './forms.tsx'
import { MoveBreakerDialog, type ReadyPlan } from './move-breaker.tsx'
import { PanelPhotos } from './panel-photos.tsx'
import { type Breaker, slotElementId } from './panel-layout.tsx'
import { BreakerWarnings } from './panel-checks.tsx'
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
import { Icon } from './ui/icon.tsx'
import { Input } from './ui/input.tsx'
import { StatusButton } from './ui/status-button.tsx'

export interface SubpanelOption {
	id: string
	label: string
	panelAmperage: number
	/** id of the breaker that already feeds this panel, if any */
	fedById: string | null
}

export type EditableBreaker = Omit<Breaker, 'fixtures'> & {
	notes: string
	photos: Photo[]
	fixtures: Array<{
		id: string
		name: string
		watts: number | null
		room: { id: string; name: string } | null
	}>
}

/** Location state that says which pane, by `paneKey`, a page shows */
export type PaneState = { pane?: string } | null

interface BreakerEditorProps {
	/** This pane's own React key */
	paneKey: string
	selection: SlotSelection<EditableBreaker>
	/** The panel page, which breakers are saved to */
	panelHref: string
	defaultBreakerSize: number
	/** The panel's rating, which breaker sizes are checked against */
	panelAmperage: number
	/** The breakers and slots a breaker can move among, and their numbering */
	panel: {
		breakers: readonly EditableBreaker[]
		breakerCount: number
		layout: string
	}
	/** Moves the breaker to another slot; left out while a move is saving */
	onMove?: (plan: ReadyPlan) => void
	subpanelOptions: SubpanelOption[]
	/** Breakers a fixture can be moved to */
	breakerOptions: BreakerOption[]
	/** Rooms to suggest for a fixture */
	roomNames: string[]
	/** Move focus here when it opens, because the user just picked this slot */
	focusOnOpen: boolean
	onClose: () => void
}

const amperageOptions = BREAKER_AMPERAGES.map((amps) => ({
	value: String(amps),
	label: `${amps} amps`,
}))

const SAVED_MESSAGES: Record<string, string> = {
	create: 'Breaker added',
	update: 'Saved',
	delete: 'Breaker removed',
}

/**
 * Edits what is in one slot, beside the panel drawing. An empty slot shows the
 * form to add a breaker; once added, the same slot shows that breaker. Give it
 * a `key` per slot, kept when its breaker moves.
 */
export function BreakerEditor({
	selection,
	paneKey,
	focusOnOpen,
	onClose,
	...props
}: BreakerEditorProps) {
	const { breaker } = selection
	const fetcher = useFetcher<FormResult>()
	// What the unsaved changes are to: they're gone if another breaker is moved
	// into this slot, but stay if this breaker moves
	const editing = breaker?.id ?? 'new'
	const [dirtyId, setDirtyId] = useState<string | null>(null)
	const dirty = dirtyId === editing
	const [lastIntent, setLastIntent] = useState<string | null>(null)
	// What to focus the next time the form mounts, as a selector
	const focusNext = useRef(focusOnOpen ? 'input[name="label"]' : null)

	const slotId = slotElementId(slotKey(selection))

	const focusOnMount = useCallback(
		(node: HTMLElement | null) => {
			const selector = focusNext.current
			if (!node || !selector) return
			focusNext.current = null
			// On small screens this covers the bottom of the drawing, so bring the
			// slot to the top
			if (window.matchMedia('(width < 64rem)').matches) {
				document
					.getElementById(slotId)
					?.scrollIntoView({ block: 'start', inline: 'nearest' })
			}
			// Focusing a text field on a touch screen opens the keyboard over the
			// panel, so focus the heading there
			const touch = window.matchMedia('(pointer: coarse)').matches
			const target =
				(touch ? null : node.querySelector<HTMLElement>(selector)) ??
				node.querySelector<HTMLElement>('h2')
			target?.focus({ preventScroll: true })
		},
		[slotId],
	)

	const unsaved =
		dirty || (fetcher.state === 'idle' && fetcher.data?.status === 'error')
	useBlocker(
		({ currentLocation, nextLocation }) =>
			unsaved &&
			currentLocation.key !== nextLocation.key &&
			// Following a breaker to its new slot keeps this pane, and its form
			(nextLocation.state as PaneState)?.pane !== paneKey &&
			!window.confirm('Leave without saving your changes to this breaker?'),
	)

	const saved =
		fetcher.state === 'idle' &&
		fetcher.data?.status === 'success' &&
		!dirty &&
		lastIntent
			? SAVED_MESSAGES[lastIntent]
			: null

	return (
		<div
			// A slot that gains or loses its breaker gets a fresh form
			key={editing}
			ref={focusOnMount}
			className="p-5 lg:p-6"
		>
			<EditorBody
				{...props}
				selection={selection}
				fetcher={fetcher}
				onClose={onClose}
				onChange={() => setDirtyId(editing)}
				onSubmit={(intent) => {
					setDirtyId(null)
					setLastIntent(intent)
					focusNext.current = intent === 'create' ? 'input[name="name"]' : 'h2'
				}}
			/>
			<p role="status" className="text-muted-foreground mt-4 text-sm">
				{saved}
			</p>
		</div>
	)
}

function EditorBody({
	selection,
	panelHref,
	defaultBreakerSize,
	panelAmperage,
	panel,
	onMove,
	subpanelOptions,
	breakerOptions,
	roomNames,
	fetcher,
	onChange,
	onSubmit,
	onClose,
}: Omit<BreakerEditorProps, 'focusOnOpen' | 'paneKey'> & {
	fetcher: ReturnType<typeof useFetcher<FormResult>>
	onChange: () => void
	onSubmit: (intent: string) => void
}) {
	const { breaker, partner, position } = selection
	// Adding the second half of a tandem fixes its type and half
	const addingTandemHalf = !breaker && !!partner
	const [type, setType] = useState<string>(
		breaker?.type ?? partner?.type ?? 'SINGLE_POLE',
	)
	const [amperage, setAmperage] = useState(
		String(breaker?.amperage ?? defaultBreakerSize),
	)
	const pendingIntent =
		fetcher.state === 'idle' ? undefined : fetcher.formData?.get('intent')
	const errors =
		fetcher.state === 'idle' && fetcher.data?.status === 'error'
			? fetcher.data
			: undefined

	const where = breaker
		? breakerSlotName(breaker)
		: breakerSlotName({
				position,
				positionEnd: isTwoPole(type)
					? secondPoleSlot(position, panel.layout)
					: null,
				subPosition: selection.subPosition,
			})
	const title = breaker
		? (breaker.label ?? breaker.subpanel?.label ?? 'Unlabeled breaker')
		: 'Add breaker'

	// A panel already fed by another breaker can't be chosen
	const feedable = subpanelOptions.filter(
		(option) => !option.fedById || option.fedById === breaker?.id,
	)
	const [subpanelId, setSubpanelId] = useState(
		breaker?.subpanel?.id ?? feedable[0]?.id,
	)
	// Checked as the form is filled in, so a mismatch shows before saving
	const subpanel =
		type === 'SUBPANEL_FEEDER'
			? (feedable.find((option) => option.id === subpanelId) ?? null)
			: null
	const warnings = checkBreaker({
		breaker: {
			type,
			amperage: Number(amperage),
			subpanel,
			fixtures: breaker?.fixtures ?? [],
		},
		panelAmperage,
		subpanelAmperage: subpanel?.panelAmperage,
	})

	return (
		<>
			<div className="mb-5 flex items-start justify-between gap-4">
				<div className="min-w-0">
					<p className="text-muted-foreground text-sm">{where}</p>
					<h2
						tabIndex={-1}
						className="text-xl font-bold wrap-anywhere outline-none"
					>
						{title}
					</h2>
				</div>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					className="-mt-1 -mr-2 shrink-0"
					onClick={onClose}
				>
					<Icon name="cross-1">
						<span className="sr-only">Close</span>
					</Icon>
				</Button>
			</div>

			<fetcher.Form
				method="post"
				action={panelHref}
				onChange={onChange}
				onSubmit={() => onSubmit(breaker ? 'update' : 'create')}
			>
				{breaker ? (
					<input type="hidden" name="breakerId" value={breaker.id} />
				) : (
					<input type="hidden" name="position" value={position} />
				)}

				<Field
					labelProps={{ children: 'Label' }}
					inputProps={{
						name: 'label',
						placeholder: 'e.g., Kitchen outlets',
						defaultValue: breaker?.label ?? '',
						maxLength: BREAKER_LABEL_MAX,
						autoComplete: 'off',
					}}
					errors={errors?.fieldErrors.label}
				/>

				<SelectField
					labelProps={{ children: 'Size' }}
					selectProps={{
						name: 'amperage',
						defaultValue: amperage,
						onValueChange: setAmperage,
					}}
					options={amperageOptions}
					placeholder="Select a size"
					errors={errors?.fieldErrors.amperage}
				/>

				<fieldset className="mb-6">
					<legend className="text-sm font-medium">Protection</legend>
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
						labelProps={{ children: 'Breaker type' }}
						selectProps={{
							name: 'type',
							defaultValue: type,
							onValueChange: setType,
						}}
						options={BREAKER_TYPES.map((value) => ({
							value,
							label: BREAKER_TYPE_LABELS[value],
						}))}
						errors={errors?.fieldErrors.type}
					/>
				)}

				{isTandem(type) && !addingTandemHalf ? (
					<SelectField
						// Remount so the default follows a type change, or a swap of the
						// two halves
						key={`half-${type}-${breaker?.subPosition}`}
						labelProps={{ children: 'Tandem half' }}
						selectProps={{
							name: 'subPosition',
							defaultValue:
								breaker?.subPosition || selection.subPosition || 'A',
						}}
						options={[
							{ value: 'A', label: 'A' },
							{ value: 'B', label: 'B' },
						]}
						errors={errors?.fieldErrors.subPosition}
					/>
				) : null}

				{type === 'SUBPANEL_FEEDER' ? (
					feedable.length > 0 ? (
						<SelectField
							labelProps={{ children: 'Feeds panel' }}
							selectProps={{
								name: 'subpanelId',
								defaultValue: subpanelId,
								onValueChange: setSubpanelId,
							}}
							options={feedable.map((option) => ({
								value: option.id,
								label: option.label,
							}))}
							errors={errors?.fieldErrors.subpanelId}
						/>
					) : (
						<p className="text-muted-foreground pb-6 text-sm">
							Create the subpanel first: a feeder needs another of your panels
							to feed.
						</p>
					)
				) : null}

				{type === 'SUBPANEL_FEEDER' || breaker?.fixtures.length ? (
					// What it supplies already makes it in use
					<input type="hidden" name="isOccupied" value="on" />
				) : (
					<div className="mb-6">
						<Checkbox
							name="isOccupied"
							label="In use (clear for a spare)"
							defaultChecked={breaker?.isOccupied ?? true}
						/>
					</div>
				)}

				<TextareaField
					labelProps={{ children: 'Notes' }}
					textareaProps={{
						id: 'breaker-notes',
						name: 'notes',
						placeholder: 'e.g., Shared neutral with slot 7',
						defaultValue: breaker?.notes ?? '',
						maxLength: NOTES_MAX,
					}}
					errors={errors?.fieldErrors.notes}
				/>

				<ErrorList
					errors={[
						...(errors?.formErrors ?? []),
						...(errors?.fieldErrors.position ?? []),
						...(errors?.fieldErrors.breakerId ?? []),
					]}
				/>

				<BreakerWarnings warnings={warnings} className="mb-4" />

				<StatusButton
					type="submit"
					name="intent"
					value={breaker ? 'update' : 'create'}
					className="mt-2 w-full"
					status={
						pendingIntent === 'create' || pendingIntent === 'update'
							? 'pending'
							: 'idle'
					}
					disabled={fetcher.state !== 'idle'}
				>
					{breaker ? 'Save' : 'Add breaker'}
				</StatusButton>
			</fetcher.Form>

			{breaker?.subpanel ? (
				<p className="mt-6 text-sm">
					<Link
						to={`../${breaker.subpanel.id}`}
						relative="path"
						className="text-primary font-semibold hover:underline"
					>
						Feeds {breaker.subpanel.label} →
					</Link>
				</p>
			) : breaker ? (
				<Fixtures
					breaker={breaker}
					action={`${panelHref}/breakers/${breaker.id}`}
					breakerOptions={breakerOptions}
					roomNames={roomNames}
				/>
			) : null}

			{breaker ? (
				<PanelPhotos
					target={{ breakerId: breaker.id }}
					photos={breaker.photos}
					className="mt-8"
				/>
			) : null}

			{breaker ? (
				<div className="mt-6 flex flex-wrap gap-2 border-t pt-4">
					<MoveBreakerDialog
						breaker={breaker}
						panel={panel}
						disabled={!onMove || fetcher.state !== 'idle'}
						onMove={(plan) => onMove?.(plan)}
					/>
					<Dialog>
						<DialogTrigger asChild>
							<Button
								variant="outline"
								size="sm"
								disabled={fetcher.state !== 'idle'}
							>
								Remove breaker
							</Button>
						</DialogTrigger>
						<DialogContent className="sm:max-w-[400px]">
							<DialogHeader>
								<DialogTitle>Remove this breaker?</DialogTitle>
								<DialogDescription>{removalWarning(breaker)}</DialogDescription>
							</DialogHeader>
							<ErrorList errors={errors?.formErrors} />
							<fetcher.Form
								method="post"
								action={panelHref}
								onSubmit={() => onSubmit('delete')}
							>
								<input type="hidden" name="breakerId" value={breaker.id} />
								<DialogFooter className="gap-2">
									<DialogClose asChild>
										<Button type="button" variant="outline">
											Keep breaker
										</Button>
									</DialogClose>
									<StatusButton
										type="submit"
										name="intent"
										value="delete"
										variant="destructive"
										status={pendingIntent === 'delete' ? 'pending' : 'idle'}
										disabled={fetcher.state !== 'idle'}
									>
										Remove breaker
									</StatusButton>
								</DialogFooter>
							</fetcher.Form>
						</DialogContent>
					</Dialog>
				</div>
			) : null}
		</>
	)
}

function removalWarning(breaker: EditableBreaker) {
	const name = [breakerSlotName(breaker), breaker.label]
		.filter(Boolean)
		.join(' · ')
	const counted = (count: number, noun: string) =>
		count > 0 ? `${count} ${noun}${count === 1 ? '' : 's'}` : null
	const contents = [
		counted(breaker.fixtures.length, 'fixture'),
		counted(breaker.photos.length, 'photo'),
	]
		.filter(Boolean)
		.join(' and ')
	return `This deletes ${name}${contents ? ` and its ${contents}` : ''}. This can’t be undone.`
}

/** What a breaker powers, with a field to add to the list. */
function Fixtures({
	breaker,
	action,
	breakerOptions,
	roomNames,
}: {
	breaker: EditableBreaker
	/** The breaker's own route, which handles fixture changes */
	action: string
	breakerOptions: BreakerOption[]
	/** Rooms to suggest for a fixture */
	roomNames: string[]
}) {
	const fetcher = useFetcher<FormResult>()
	const roomListId = useId()
	const adding = fetcher.state === 'idle' ? null : fetcher.formData?.get('name')
	const errors =
		fetcher.state === 'idle' && fetcher.data?.status === 'error'
			? [...fetcher.data.formErrors, ...(fetcher.data.fieldErrors.name ?? [])]
			: []

	return (
		<section aria-labelledby="fixtures-heading" className="mt-8">
			<h3 id="fixtures-heading" className="mb-1 text-sm font-medium">
				What it powers
			</h3>
			<ul className="divide-y">
				{breaker.fixtures.map((fixture) => (
					<li
						key={fixture.id}
						className="flex items-center justify-between gap-2 py-1"
					>
						<span className="min-w-0 wrap-anywhere">
							{fixture.name}
							{fixture.watts ? (
								<span className="text-muted-foreground text-sm">
									{' '}
									· {fixture.watts.toLocaleString('en-US')} W
								</span>
							) : null}
							{fixture.room ? (
								<Link
									to={`../../rooms/${fixture.room.id}`}
									relative="path"
									className="text-muted-foreground block text-sm hover:underline"
								>
									{fixture.room.name}
								</Link>
							) : null}
						</span>
						<span className="text-muted-foreground flex shrink-0">
							<FixtureFormDialog
								fixture={fixture}
								breakerId={breaker.id}
								breakerOptions={breakerOptions}
								roomNames={roomNames}
								action={action}
								trigger={
									<Button variant="ghost" size="icon">
										<Icon name="pencil-1">
											<span className="sr-only">Edit {fixture.name}</span>
										</Icon>
									</Button>
								}
							/>
							<DeleteFixtureDialog
								fixture={fixture}
								action={action}
								trigger={
									<Button variant="ghost" size="icon">
										<Icon name="trash">
											<span className="sr-only">Delete {fixture.name}</span>
										</Icon>
									</Button>
								}
							/>
						</span>
					</li>
				))}
				{typeof adding === 'string' &&
				fetcher.state === 'submitting' &&
				adding.trim() ? (
					<li className="text-muted-foreground py-3">{adding}</li>
				) : null}
			</ul>
			<fetcher.Form
				method="post"
				action={action}
				className="mt-2 space-y-2"
				onSubmit={(event) => {
					// Clear the name once the form has been read, ready for the next
					// one, but keep the room: the next is often in the same one
					const input = event.currentTarget.elements.namedItem('name')
					setTimeout(() => {
						if (input instanceof HTMLInputElement) input.value = ''
					})
				}}
			>
				<input type="hidden" name="intent" value="create-fixture" />
				<label className="block">
					<span className="sr-only">Add something it powers</span>
					<Input
						name="name"
						placeholder="Add a light, outlet or appliance"
						required
						maxLength={FIXTURE_NAME_MAX}
						autoComplete="off"
					/>
				</label>
				<div className="flex gap-2">
					<label className="min-w-0 flex-1">
						<span className="sr-only">Room it is in (optional)</span>
						<Input
							name="room"
							placeholder="Room (optional)"
							maxLength={ROOM_NAME_MAX}
							list={roomListId}
							autoComplete="off"
						/>
					</label>
					<datalist id={roomListId}>
						{roomNames.map((name) => (
							<option key={name} value={name} />
						))}
					</datalist>
					<Button type="submit" variant="outline">
						Add
					</Button>
				</div>
			</fetcher.Form>
			<ErrorList errors={errors} />
		</section>
	)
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
		<label className="flex items-center gap-2 text-sm font-medium">
			<input
				type="checkbox"
				name={name}
				defaultChecked={defaultChecked}
				className="accent-primary size-4"
			/>
			{label}
		</label>
	)
}
