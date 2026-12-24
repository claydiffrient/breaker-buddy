import { type MovePlan } from '#app/utils/breaker-moves.ts'
import {
	breakerProtection,
	isInUse,
	isTandem,
} from '#app/utils/breaker-rules.ts'
import { cn } from '#app/utils/misc.tsx'
import { Icon } from './ui/icon.tsx'
import {
	slotKey,
	slotPlace,
	type SlotSelection as PanelSlotSelection,
} from '#app/utils/panel-slots.ts'
import { useBreakerDrag } from './breaker-drag.tsx'

export interface Breaker {
	id: string
	position: number
	positionEnd: number | null
	amperage: number
	label: string | null
	isOccupied: boolean
	gfci: boolean
	afci: boolean
	type: string
	subPosition: string
	subpanel: { id: string; label: string } | null
	fixtures?: readonly unknown[]
	/** Leave out where notes and photos aren't shown */
	notes?: string
	photos?: readonly unknown[]
}

interface Panel {
	id: string
	label: string
	breakerCount: number
	/** Slot numbering: "Odd | Even" (two lines) or "Sequential" (one line) */
	layout: string
	/** Whether the lines of slots run down the panel or across it */
	orientation: string
	breakers: Breaker[]
}

/** What was clicked: a slot, or one half of a tandem slot. */
export type SlotSelection = PanelSlotSelection<Breaker>

interface PanelLayoutProps {
	panel: Panel
	/** Leave out for a read-only layout whose slots aren't buttons */
	onSelect?: (selection: SlotSelection) => void
	/** Lets breakers be dragged to other slots; called with the finished move */
	onMove?: (plan: Extract<MovePlan<Breaker>, { ok: true }>) => void
	/** The key (see `slotKey`) of the slot that is open for editing */
	selectedSlot?: string
	/** Read-only layouts: where a breaker's slot links to, e.g. its details */
	getBreakerHref?: (breaker: Breaker) => string
	/** Ids of breakers with a size warning, which are marked in the drawing */
	warnedBreakerIds?: ReadonlySet<string>
	className?: string
}

/** The id of a slot's element in the drawing, for focus and scrolling. */
export function slotElementId(key: string) {
	return `slot-${key}`
}

function describe(breaker: Breaker | undefined, warned: boolean) {
	if (!breaker) return 'empty'
	return [
		`${breaker.amperage}A`,
		breaker.label,
		breakerProtection(breaker)?.long,
		breaker.subpanel ? `feeds ${breaker.subpanel.label}` : null,
		isInUse(breaker) ? 'in use' : 'not in use',
		breaker.notes ? 'has notes' : null,
		breaker.photos?.length ? 'has photos' : null,
		warned ? 'has a warning' : null,
	]
		.filter(Boolean)
		.join(', ')
}

/**
 * The panel as it looks with its door open: every breaker in its slot, with
 * its label, size, and a stripe for GFCI/AFCI breakers and subpanel feeders.
 */
export function PanelLayout({
	panel,
	onSelect,
	onMove,
	selectedSlot,
	getBreakerHref,
	warnedBreakerIds,
	className,
}: PanelLayoutProps) {
	const { containerProps, slotClassName, ghost } = useBreakerDrag({
		panel,
		onMove,
	})
	const sequential = panel.layout === 'Sequential'
	// Slots of a horizontal panel run across it, as tall, upright breakers
	const upright = panel.orientation === 'horizontal'

	// Breakers by the slot they start in, and the slots covered by a 2-pole
	// breaker's second pole
	const byStart = new Map<number, Breaker[]>()
	const secondPoleOf = new Map<number, Breaker>()
	for (const breaker of panel.breakers) {
		byStart.set(breaker.position, [
			...(byStart.get(breaker.position) ?? []),
			breaker,
		])
		if (breaker.positionEnd != null) {
			secondPoleOf.set(breaker.positionEnd, breaker)
		}
	}
	// The slot a 2-pole breaker's second pole normally takes is the next one in
	// its line, and is drawn joined to the first
	const joinedEnd = (breaker: Breaker) =>
		breaker.positionEnd === breaker.position + (sequential ? 1 : 2)

	const isWarned = (breaker: Breaker | undefined) =>
		!!breaker && !!warnedBreakerIds?.has(breaker.id)

	const stripeColor = (breaker: Breaker) =>
		breaker.subpanel
			? 'bg-feeder'
			: breakerProtection(breaker)
				? 'bg-protection'
				: null

	const slotElement = (
		selection: SlotSelection,
		className: string,
		content: React.ReactNode,
	) => {
		const { breaker } = selection
		const key = slotKey(selection)
		const name = `Slot ${key}`
		const description = describe(breaker, isWarned(breaker))
		const interactive = !!onSelect || !!(breaker && getBreakerHref)
		const classes = cn(
			'relative flex min-w-0 flex-1 overflow-hidden rounded-md text-left text-sm',
			upright
				? 'flex-col items-center gap-1 px-1 py-2 text-center'
				: 'items-center gap-1.5 px-2 py-1 max-sm:text-[0.8125rem] sm:gap-3 sm:px-3',
			breaker
				? 'bg-breaker text-breaker-foreground'
				: 'border-panel-border text-slot-foreground border-2 border-dashed',
			interactive &&
				'focus-visible:ring-ring focus-visible:ring-offset-panel transition-colors focus-visible:ring-4 focus-visible:ring-offset-2 focus-visible:outline-none',
			interactive &&
				(breaker ? 'hover:bg-breaker-hover' : 'hover:bg-foreground/5'),
			selectedSlot === key &&
				'ring-ring ring-offset-panel ring-4 ring-offset-2',
			className,
			breaker && stripeColor(breaker) && !upright && 'pl-3 sm:pl-4',
			slotClassName(key, breaker, selection.position),
		)
		if (onSelect) {
			return (
				<button
					key={key}
					id={slotElementId(key)}
					type="button"
					data-panel-slot={key}
					data-breaker={breaker?.id}
					aria-label={`${name}: ${description}`}
					aria-pressed={selectedSlot === key}
					title={breaker?.label ?? undefined}
					onClick={() => onSelect(selection)}
					className={cn(classes, 'scroll-m-4')}
				>
					{content}
				</button>
			)
		}
		const inner = (
			<>
				<span className="sr-only">{`${name}: ${description}`}</span>
				<span aria-hidden className="contents">
					{content}
				</span>
			</>
		)
		return breaker && getBreakerHref ? (
			<a key={key} href={getBreakerHref(breaker)} className={classes}>
				{inner}
			</a>
		) : (
			<div key={key} className={classes}>
				{inner}
			</div>
		)
	}

	const slotNumber = (label: string, muted: string, narrow: boolean) => (
		<span
			className={cn(
				'shrink-0 text-xs tabular-nums',
				!upright && !narrow && 'min-w-4 sm:min-w-9 sm:text-sm',
				muted,
			)}
		>
			{label}
		</span>
	)

	/** `narrow` is for half a slot's width, where the size goes on line two. */
	const breakerContent = (
		breaker: Breaker,
		slotLabel: string,
		narrow = false,
	) => {
		const protection = breakerProtection(breaker)
		const label = breaker.label ?? breaker.subpanel?.label
		const stripe = stripeColor(breaker)
		const detail = [
			narrow ? `${breaker.amperage}A` : null,
			protection?.short,
			breaker.subpanel && breaker.label ? `→ ${breaker.subpanel.label}` : null,
			isInUse(breaker) ? null : 'Not in use',
			breaker.notes ? 'Notes' : null,
			breaker.photos?.length ? 'Photo' : null,
		]
			.filter(Boolean)
			.join(' · ')
		return (
			<>
				{stripe ? (
					<span
						aria-hidden
						className={cn(
							'absolute',
							upright ? 'inset-x-0 top-0 h-1.5' : 'inset-y-0 left-0 w-1.5',
							stripe,
						)}
					/>
				) : null}
				{slotNumber(slotLabel, 'text-breaker-muted', narrow)}
				<span className={cn('min-w-0 flex-1', upright && 'w-full')}>
					<span
						className={cn(
							'leading-tight font-semibold wrap-break-word max-sm:hyphens-auto',
							upright ? 'line-clamp-4 text-xs' : 'line-clamp-2',
							!label && 'text-breaker-muted font-normal',
						)}
					>
						{isWarned(breaker) ? (
							<Icon
								name="exclamation-triangle"
								className="text-feeder mr-1 inline size-3.5 align-[-0.125em]"
							/>
						) : null}
						{label ?? 'Unlabeled'}
						{breaker.subpanel && !breaker.label ? ' →' : ''}
					</span>
					{detail ? (
						<span
							className={cn(
								'text-breaker-muted text-xs leading-tight',
								upright ? 'line-clamp-2' : 'block truncate',
							)}
						>
							{detail}
						</span>
					) : null}
				</span>
				{narrow ? null : (
					<span className="bg-breaker-size text-breaker-size-foreground shrink-0 rounded-sm px-1.5 py-0.5 text-xs font-bold tabular-nums">
						{breaker.amperage}
					</span>
				)}
			</>
		)
	}

	const emptyContent = (slotLabel: string, narrow = false) => (
		<>
			{slotNumber(slotLabel, '', narrow)}
			<span className={cn('leading-tight', upright ? 'text-xs' : 'truncate')}>
				{onSelect ? (narrow ? 'Add' : 'Add breaker') : 'Empty'}
			</span>
		</>
	)

	const renderSlot = (position: number) => {
		const starting = byStart.get(position) ?? []
		const tandems = starting.filter((b) => isTandem(b.type))
		const whole = starting.find((b) => !isTandem(b.type))

		if (whole) {
			return slotElement(
				{ position, subPosition: '', breaker: whole },
				'',
				breakerContent(
					whole,
					whole.positionEnd != null
						? `${position}–${whole.positionEnd}`
						: `${position}`,
				),
			)
		}

		if (tandems.length > 0) {
			const stacked = tandems[0]!.type === 'TANDEM_VERTICAL'
			return (
				<div
					className={cn(
						'flex min-w-0 flex-1 gap-1',
						stacked ? 'flex-col' : 'flex-row',
					)}
				>
					{(['A', 'B'] as const).map((half) => {
						const breaker = tandems.find((b) => b.subPosition === half)
						const partner = tandems.find((b) => b.subPosition !== half)
						const narrow = !stacked || upright
						return slotElement(
							{ position, subPosition: half, breaker, partner },
							cn(
								stacked && !upright && 'min-h-9',
								narrow &&
									!upright &&
									'max-sm:flex-col max-sm:items-start max-sm:justify-center max-sm:gap-0 sm:gap-2 sm:px-2',
							),
							breaker
								? breakerContent(breaker, `${position}${half}`, narrow)
								: emptyContent(`${position}${half}`, narrow),
						)
					})}
				</div>
			)
		}

		const spanning = secondPoleOf.get(position)
		if (spanning) {
			// Drawn as one element with the slot where the breaker starts
			if (joinedEnd(spanning)) return null
			return slotElement(
				{ position: spanning.position, subPosition: '', breaker: spanning },
				'',
				<>
					{slotNumber(`${position}`, 'text-breaker-muted', false)}
					<span className="text-breaker-muted min-w-0 leading-tight">
						Pole 2 of {spanning.position}
					</span>
				</>,
			)
		}

		return slotElement(
			{ position, subPosition: '' },
			'',
			emptyContent(`${position}`),
		)
	}

	const lineCount = sequential ? 1 : 2
	const lineLength = Math.ceil(panel.breakerCount / lineCount)
	// In reading order: all of the first line, then all of the second
	const positions = Array.from({ length: panel.breakerCount }, (_, i) => i + 1)
	const ordered = sequential
		? positions
		: [
				...positions.filter((p) => p % 2 === 1),
				...positions.filter((p) => p % 2 === 0),
			]

	return (
		<div
			className={cn(
				'border-panel-border bg-panel rounded-xl border-2',
				!upright && sequential && 'max-w-xl',
				className,
			)}
		>
			{/* Narrow screens scroll a horizontal panel rather than squeeze it */}
			<div
				{...containerProps}
				className={cn('p-2.5 sm:p-4', upright && 'overflow-x-auto')}
			>
				<div
					className={cn(
						'grid',
						upright ? 'gap-x-1.5 gap-y-4' : 'gap-x-2.5 gap-y-1.5 sm:gap-x-4',
					)}
					style={
						upright
							? {
									gridTemplateColumns: `repeat(${lineLength}, minmax(5rem, 1fr))`,
									gridAutoRows: 'minmax(9.5rem, auto)',
								}
							: {
									gridTemplateColumns: `repeat(${lineCount}, minmax(0, 1fr))`,
									gridAutoRows: 'minmax(3rem, auto)',
								}
					}
				>
					{ordered.map((position) => {
						const slot = renderSlot(position)
						if (!slot) return null
						const { line, index } = slotPlace(position, panel.layout)
						const span = (byStart.get(position) ?? []).some(joinedEnd) ? 2 : 1
						const along = `${index} / span ${span}`
						return (
							<div
								key={position}
								className="flex min-w-0 items-stretch"
								style={
									upright
										? { gridRow: line, gridColumn: along }
										: { gridColumn: line, gridRow: along }
								}
							>
								{slot}
							</div>
						)
					})}
				</div>
			</div>
			{ghost}
		</div>
	)
}

/** What the stripes on the breakers mean. */
export function PanelLegend({ className }: { className?: string }) {
	return (
		<ul
			className={cn(
				'text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs',
				className,
			)}
		>
			<li className="flex items-center gap-1.5">
				<span aria-hidden className="bg-protection h-3 w-1.5 rounded-xs" />
				GFCI or AFCI
			</li>
			<li className="flex items-center gap-1.5">
				<span aria-hidden className="bg-feeder h-3 w-1.5 rounded-xs" />
				Feeds another panel
			</li>
		</ul>
	)
}
