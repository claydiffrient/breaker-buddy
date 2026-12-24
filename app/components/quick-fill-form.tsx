import { useCallback, useRef, useState } from 'react'
import { Form, useBeforeUnload, useBlocker, useFetcher } from 'react-router'
import {
	BREAKER_TYPE_LABELS,
	breakerSlotName,
	isBreakerType,
	isTandem,
	type BreakerType,
} from '#app/utils/breaker-rules.ts'
import { cn } from '#app/utils/misc.tsx'
import { slotPlace } from '#app/utils/panel-slots.ts'
import {
	BREAKER_LABEL_MAX,
	type FormResult,
} from '#app/utils/panel-validation.ts'
import {
	lineErrors,
	lineInput,
	quickFillSlots,
	type LineValues,
	type Protection,
	type QuickFillBreaker,
	type QuickFillDraft,
	type QuickFillLine,
	type QuickFillPanel,
} from '#app/utils/quick-fill.ts'
import { ErrorList } from './forms.tsx'
import { StatusButton } from './ui/status-button.tsx'

type FillBreaker = QuickFillBreaker & { subpanel: { label: string } | null }
type Line = QuickFillLine<FillBreaker>

// Short, and each starts with its own letter so one key picks it
const TYPE_OPTIONS: Array<{ value: BreakerType; label: string }> = [
	{ value: 'SINGLE_POLE', label: 'Single' },
	{ value: 'DOUBLE_POLE', label: 'Double' },
	{ value: 'TANDEM_HORIZONTAL', label: BREAKER_TYPE_LABELS.TANDEM_HORIZONTAL },
	{ value: 'TANDEM_VERTICAL', label: BREAKER_TYPE_LABELS.TANDEM_VERTICAL },
]

const PROTECTION_OPTIONS: Array<{ value: Protection; label: string }> = [
	{ value: '', label: 'No GFCI' },
	{ value: 'gfci', label: 'GFCI' },
	{ value: 'afci', label: 'AFCI' },
	{ value: 'both', label: 'Dual (both)' },
]

const NO_CHANGES: QuickFillDraft = { types: {}, values: {} }

/** The fields of a line that focus can move to, as `data-field` values. */
type FieldName = 'label' | 'amperage' | 'type' | 'protection'

/**
 * Moves from one line to the same field of another, in the order they are on
 * the page. Returns false at the first and last line.
 */
function focusLine(from: HTMLElement, field: FieldName, step: 1 | -1) {
	const fields = [
		...(from
			.closest('form')
			?.querySelectorAll<HTMLElement>(`[data-field="${field}"]`) ?? []),
	]
	const line = from.closest('[data-line]')
	const index = fields.findIndex((el) => el.closest('[data-line]') === line)
	const target = fields[index + step]
	if (!target) return false
	target.focus()
	if (target instanceof HTMLInputElement) target.select()
	return true
}

/** The first empty line, so typing can start as soon as the page opens. */
function focusFirstEmpty(form: HTMLFormElement | null) {
	// On a touch screen this would open the keyboard over the page
	if (!form || window.matchMedia('(pointer: coarse)').matches) return
	const labels = form.querySelectorAll<HTMLInputElement>('[data-field="label"]')
	const target = [...labels].find((input) => !input.dataset.existing)
	target?.focus({ preventScroll: target === labels[0] })
}

/**
 * The panel drawing with every slot open for typing. Nothing is saved until
 * the form is submitted, and then all of it is or none of it.
 */
export function QuickFillForm({
	panel,
}: {
	panel: QuickFillPanel<FillBreaker>
}) {
	const fetcher = useFetcher<FormResult>()
	const [draft, setDraft] = useState(NO_CHANGES)
	// What was last sent, to drop a line's error once the line is edited
	const [sent, setSent] = useState(NO_CHANGES)
	// Lines whose size has been left, so an error doesn't show mid-number
	const [leftSizes, setLeftSizes] = useState<ReadonlySet<string>>(new Set())
	const formRef = useRef<HTMLFormElement | null>(null)
	const setForm = useCallback((form: HTMLFormElement | null) => {
		formRef.current = form
		focusFirstEmpty(form)
	}, [])

	const slots = quickFillSlots(panel, draft)
	const lines = slots.flatMap((slot) => slot.lines)
	const changed = lines.filter((line) => line.changed)
	const added = changed.filter((line) => !line.breaker).length
	const edited = changed.length - added
	const saving = fetcher.state !== 'idle'
	const errors = lineErrors(panel, lines)
	const failure =
		!saving && fetcher.data?.status === 'error' ? fetcher.data : undefined

	const errorFor = (line: Line) => {
		const error = errors.get(line.key)
		if (error && (error.field === 'type' || leftSizes.has(line.key))) {
			return error.message
		}
		const untouched =
			draft.values[line.key] === sent.values[line.key] &&
			draft.types[line.position] === sent.types[line.position]
		return untouched ? failure?.fieldErrors[line.key]?.[0] : undefined
	}

	const unsaved = changed.length > 0 && !saving
	useBlocker(
		({ currentLocation, nextLocation }) =>
			unsaved &&
			currentLocation.pathname !== nextLocation.pathname &&
			!window.confirm('Leave without saving what you typed?'),
	)
	useBeforeUnload(
		useCallback(
			(event) => {
				if (unsaved) event.preventDefault()
			},
			[unsaved],
		),
	)

	const setValues = (line: Line, values: Partial<LineValues>) =>
		setDraft((current) => ({
			...current,
			values: {
				...current.values,
				[line.key]: { ...line.values, ...values },
			},
		}))
	const setType = (line: Line, type: string) => {
		if (!isBreakerType(type)) return
		setDraft((current) => ({
			...current,
			types: { ...current.types, [line.position]: type },
		}))
	}

	function save() {
		if (saving || changed.length === 0) return
		const [firstError] = errors
		if (firstError) {
			const [key, { field }] = firstError
			setLeftSizes(new Set(errors.keys()))
			formRef.current
				?.querySelector<HTMLElement>(
					`[data-line="${key}"] [data-field="${field}"]`,
				)
				?.focus()
			return
		}
		setSent(draft)
		void fetcher.submit(
			// Through JSON to leave out what is undefined
			JSON.stringify({ lines: changed.map(lineInput) }),
			{ method: 'post', encType: 'application/json' },
		)
	}

	function handleKeyDown(event: React.KeyboardEvent<HTMLFormElement>) {
		const target = event.target as HTMLElement
		const field = target.dataset.field as FieldName | undefined
		// Enter also confirms a word in some languages' keyboards
		if (!field || event.nativeEvent.isComposing) return
		if (event.key === 'Enter') {
			event.preventDefault()
			if (event.ctrlKey || event.metaKey) save()
			else if (!focusLine(target, 'label', event.shiftKey ? -1 : 1)) {
				if (!event.shiftKey) {
					formRef.current
						?.querySelector<HTMLElement>('button[type="submit"]')
						?.focus()
				}
			}
		} else if (
			target instanceof HTMLInputElement &&
			(event.key === 'ArrowDown' || event.key === 'ArrowUp')
		) {
			event.preventDefault()
			focusLine(target, field, event.key === 'ArrowDown' ? 1 : -1)
		}
	}

	const sequential = panel.layout === 'Sequential'
	const step = sequential ? 1 : 2

	const summary = [
		added ? `${added} new` : null,
		edited ? `${edited} changed` : null,
	]
		.filter(Boolean)
		.join(', ')

	return (
		// A router form looks its route up when the page opens. Otherwise that
		// happens on the first save, and fails without a connection.
		<Form
			method="post"
			ref={setForm}
			aria-label="Breakers"
			onKeyDown={handleKeyDown}
			onSubmit={(event) => {
				event.preventDefault()
				save()
			}}
		>
			<div
				className={cn(
					'border-panel-border bg-panel grid grid-cols-1 gap-1.5 rounded-xl border-2 p-2.5 sm:p-4',
					!sequential &&
						'xl:auto-rows-[minmax(3rem,auto)] xl:grid-cols-2 xl:gap-x-4',
				)}
			>
				{slots.map(({ position, lines, secondPoleOf }) => {
					const joined = secondPoleOf === position - step
					const heading =
						!sequential && position <= 2 ? (
							<h2
								key={`heading-${position}`}
								className="text-slot-foreground px-1 pt-1 text-sm font-semibold xl:hidden"
							>
								{position === 1 ? 'Odd slots' : 'Even slots'}
							</h2>
						) : null
					if (joined) return heading
					const { line: column, index } = slotPlace(position, panel.layout)
					const end = lines[0]?.positionEnd
					const spans =
						end === position + step &&
						slots.some(
							(slot) => slot.position === end && slot.secondPoleOf === position,
						)
					return [
						heading,
						<div
							key={position}
							className={cn(
								'flex min-w-0 flex-col gap-1',
								// Side by side, as in the panel, where there is room
								!sequential && 'xl:[grid-area:var(--place)]',
							)}
							style={
								{
									'--place': `${index} / ${column} / span ${spans ? 2 : 1}`,
								} as React.CSSProperties
							}
						>
							{secondPoleOf === undefined ? (
								lines.map((line) => (
									<FillLine
										key={line.key}
										line={line}
										error={errorFor(line)}
										onValues={(values) => setValues(line, values)}
										onType={(type) => setType(line, type)}
										onLeaveSize={() =>
											setLeftSizes((keys) => new Set(keys).add(line.key))
										}
									/>
								))
							) : (
								<p className="bg-breaker text-breaker-muted flex min-h-12 flex-1 items-center rounded-md px-3 text-sm">
									{position}: pole 2 of slot {secondPoleOf}
								</p>
							)}
						</div>,
					]
				})}
			</div>

			<div className="bg-background sticky bottom-0 z-30 mt-3 border-t py-3 max-sm:bottom-[calc(3.5rem+env(safe-area-inset-bottom))]">
				{failure?.formErrors.length ? (
					<div role="alert" className="mb-2">
						<ErrorList errors={failure.formErrors} />
					</div>
				) : null}
				<div className="flex items-center justify-between gap-4">
					<p role="status" className="text-muted-foreground text-sm">
						{failure && Object.keys(failure.fieldErrors).length > 0
							? 'Nothing was saved yet. Fix the marked slots first.'
							: summary || 'Nothing to save yet'}
					</p>
					<StatusButton
						type="submit"
						status={saving ? 'pending' : 'idle'}
						disabled={saving || changed.length === 0}
						// Keeps the size being typed from losing focus first: its error would
						// move this button out from under the click
						onMouseDown={(event) => event.preventDefault()}
					>
						Save
					</StatusButton>
				</div>
			</div>
		</Form>
	)
}

function FillLine({
	line,
	error,
	onValues,
	onType,
	onLeaveSize,
}: {
	line: Line
	error: string | undefined
	onValues: (values: Partial<LineValues>) => void
	onType: (type: string) => void
	onLeaveSize: () => void
}) {
	const { breaker, values } = line
	const filled = !!breaker || line.changed
	const name = breakerSlotName(line)
	const errorId = error ? `line-${line.key}-error` : undefined
	const slotLabel =
		line.positionEnd != null
			? `${line.position}–${line.positionEnd}`
			: `${line.position}${line.subPosition}`

	// The scroll margin keeps a focused field clear of the bar with Save in it
	const fieldClass =
		'min-w-0 scroll-mb-28 rounded-sm bg-transparent text-base outline-none max-sm:scroll-mb-44 focus-visible:ring-2 focus-visible:ring-current sm:text-sm'
	const selectClass = cn(
		fieldClass,
		'[&>option]:bg-card [&>option]:text-card-foreground h-9 truncate px-1',
	)
	const shared = {
		'aria-invalid': error ? true : undefined,
		'aria-describedby': errorId,
	}

	return (
		<div data-line={line.key} className="flex flex-1 flex-col gap-1">
			<div
				className={cn(
					'grid min-h-12 flex-1 grid-cols-[2.75rem_minmax(0,1fr)_minmax(0,1fr)_3rem] items-center gap-x-2 rounded-md px-2 py-1 sm:grid-cols-[2.75rem_minmax(0,1fr)_6.25rem_5.75rem_3rem] sm:px-3',
					filled
						? 'bg-breaker text-breaker-foreground'
						: 'border-panel-border text-slot-foreground border-2 border-dashed',
					'focus-within:ring-ring focus-within:ring-offset-panel focus-within:ring-2 focus-within:ring-offset-2',
				)}
			>
				<span
					aria-hidden
					className={cn(
						'text-xs tabular-nums sm:text-sm',
						filled && 'text-breaker-muted',
					)}
				>
					{slotLabel}
				</span>
				{/* The size is reached second from the keyboard and drawn last, where
				    it is in the panel */}
				<input
					{...shared}
					data-field="label"
					data-existing={breaker ? '' : undefined}
					aria-label={`${name} label`}
					value={values.label}
					onChange={(event) => onValues({ label: event.target.value })}
					maxLength={BREAKER_LABEL_MAX}
					placeholder={
						breaker?.subpanel
							? breaker.subpanel.label
							: filled
								? 'Unlabeled'
								: 'Empty'
					}
					autoComplete="off"
					enterKeyHint="next"
					className={cn(
						fieldClass,
						'col-span-2 h-9 px-1 font-semibold placeholder:font-normal sm:col-span-1',
						filled
							? 'placeholder:text-breaker-muted'
							: 'placeholder:text-slot-foreground',
					)}
				/>
				<input
					{...shared}
					data-field="amperage"
					aria-label={`${name} size in amps`}
					value={values.amperage}
					onChange={(event) => onValues({ amperage: event.target.value })}
					onBlur={onLeaveSize}
					inputMode="numeric"
					maxLength={5}
					placeholder={String(line.defaultAmperage)}
					autoComplete="off"
					enterKeyHint="next"
					className={cn(
						'h-8 w-12 min-w-0 scroll-mb-28 rounded-sm text-center text-base font-bold tabular-nums outline-none max-sm:scroll-mb-44 sm:order-last sm:text-sm',
						filled
							? 'bg-breaker-size text-breaker-size-foreground placeholder:text-breaker-size-foreground focus-visible:ring-ring focus-visible:ring-2 focus-visible:ring-offset-1'
							: 'placeholder:text-slot-foreground bg-transparent placeholder:font-normal focus-visible:ring-2 focus-visible:ring-current',
					)}
				/>
				{line.canChangeType && line.subPosition !== 'B' ? (
					<select
						{...shared}
						data-field="type"
						aria-label={`${name} type`}
						value={line.type}
						onChange={(event) => onType(event.target.value)}
						className={cn(selectClass, 'max-sm:col-start-2')}
					>
						{TYPE_OPTIONS.map(({ value, label }) => (
							<option key={value} value={value}>
								{label}
							</option>
						))}
					</select>
				) : (
					<span className="text-breaker-muted truncate px-1 text-sm max-sm:col-start-2">
						{breaker ? existingType(breaker) : null}
					</span>
				)}
				<select
					data-field="protection"
					aria-label={`${name} protection`}
					value={values.protection}
					onChange={(event) =>
						onValues({ protection: event.target.value as Protection })
					}
					className={cn(
						selectClass,
						'max-sm:col-span-2',
						!values.protection && filled && 'text-breaker-muted',
					)}
				>
					{PROTECTION_OPTIONS.map(({ value, label }) => (
						<option key={value} value={value}>
							{label}
						</option>
					))}
				</select>
			</div>
			{error ? (
				<p
					id={errorId}
					className="bg-card text-foreground-destructive rounded-md px-3 py-1 text-sm"
				>
					{error}
				</p>
			) : null}
		</div>
	)
}

function existingType(breaker: FillBreaker) {
	if (breaker.subpanel || breaker.type === 'SUBPANEL_FEEDER') return 'Feeder'
	if (isTandem(breaker.type)) return 'Tandem'
	return breaker.type === 'DOUBLE_POLE' ? 'Double' : 'Single'
}
