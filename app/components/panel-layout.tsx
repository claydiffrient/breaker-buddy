import {
	breakerProtection,
	isInUse,
	isTandem,
} from '#app/utils/breaker-rules.ts'
import { cn } from '#app/utils/misc.tsx'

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
}

interface Panel {
	id: string
	label: string
	breakerCount: number
	defaultBreakerSize: number
	/** Slot numbering: "Odd | Even" (two columns) or "Sequential" (one line) */
	layout: string
	/** How a "Sequential" panel's line is drawn: a row or a column */
	orientation: string
	breakers: Breaker[]
}

/** What was clicked: a slot, or one half of a tandem slot. */
export interface SlotSelection {
	position: number
	subPosition: string
	breaker?: Breaker
	/** The other half of a tandem slot, when adding the second half */
	partner?: Breaker
}

interface PanelLayoutProps {
	panel: Panel
	/** Leave out for a read-only layout whose slots aren't buttons */
	onSelect?: (selection: SlotSelection) => void
	/** Read-only layouts: where a breaker's slot links to, e.g. its details */
	getBreakerHref?: (breaker: Breaker) => string
	className?: string
}

const ROW_HEIGHT = 'h-12'

function describe(breaker: Breaker | undefined) {
	if (!breaker) return 'empty'
	return [
		`${breaker.amperage}A`,
		breaker.label,
		breakerProtection(breaker)?.long,
		breaker.subpanel ? `feeds ${breaker.subpanel.label}` : null,
		isInUse(breaker) ? 'in use' : 'not in use',
	]
		.filter(Boolean)
		.join(', ')
}

function slotClasses(breaker: Breaker | undefined) {
	if (!breaker)
		return 'border-dashed border-gray-500 bg-gray-700/60 text-gray-300'
	if (breaker.type === 'SUBPANEL_FEEDER') {
		return 'border-amber-600 bg-amber-500 text-amber-950'
	}
	return isInUse(breaker)
		? 'border-red-600 bg-red-500 text-white'
		: 'border-gray-600 bg-gray-500 text-white'
}

function slotHoverClasses(breaker: Breaker | undefined) {
	if (!breaker) return 'hover:bg-gray-600 focus:ring-gray-500'
	if (breaker.type === 'SUBPANEL_FEEDER') {
		return 'hover:bg-amber-400 focus:ring-amber-500'
	}
	return isInUse(breaker)
		? 'hover:bg-red-600 focus:ring-red-500'
		: 'hover:bg-gray-600 focus:ring-gray-500'
}

export function PanelLayout({
	panel,
	onSelect,
	getBreakerHref,
	className,
}: PanelLayoutProps) {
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

	const sequential = panel.layout === 'Sequential'
	// The slot a 2-pole breaker's second pole normally takes is drawn joined
	// to the first: below it in "Odd | Even", next to it in "Sequential"
	const joinedEnd = (breaker: Breaker) =>
		breaker.positionEnd === breaker.position + (sequential ? 1 : 2)
	// A horizontal "Sequential" panel is one row of tall, upright breakers,
	// each with its slot number above its label
	const horizontal = panel.orientation === 'horizontal'
	const upright = sequential && horizontal
	const slotHeight = upright ? 'h-full' : ROW_HEIGHT
	const lines = (top: React.ReactNode, rest: React.ReactNode) =>
		upright ? (
			<>
				<span>{top}</span>
				<span className="line-clamp-4 wrap-anywhere">{rest}</span>
			</>
		) : (
			<span className="truncate">
				{top} · {rest}
			</span>
		)

	// Odd slots run down the left, even slots down the right
	const leftPositions: number[] = []
	const rightPositions: number[] = []
	for (let i = 1; i <= panel.breakerCount; i++) {
		;(i % 2 === 1 ? leftPositions : rightPositions).push(i)
	}

	const slotButton = (
		selection: SlotSelection,
		className: string,
		content: React.ReactNode,
	) => {
		const name = `Slot ${selection.position}${selection.subPosition}`
		const classes = cn(
			'relative flex min-w-0 flex-1 items-center justify-center gap-1 overflow-hidden rounded border-2 px-1 text-xs font-bold',
			upright && 'flex-col px-0.5 py-2 text-center',
			slotClasses(selection.breaker),
			className,
		)
		if (!onSelect) {
			const href =
				selection.breaker && getBreakerHref
					? getBreakerHref(selection.breaker)
					: undefined
			const inner = (
				<>
					<span className="sr-only">{`${name}: ${describe(selection.breaker)}`}</span>
					<span aria-hidden className="contents">
						{content}
					</span>
				</>
			)
			return href ? (
				<a
					href={href}
					className={cn(
						classes,
						'focus:ring-2 focus:ring-offset-2 focus:outline-none',
						slotHoverClasses(selection.breaker),
					)}
				>
					{inner}
				</a>
			) : (
				<div className={classes}>{inner}</div>
			)
		}
		return (
			<button
				type="button"
				aria-label={`${name}: ${describe(selection.breaker)}`}
				title={selection.breaker?.label ?? undefined}
				onClick={() => onSelect(selection)}
				className={cn(
					classes,
					'transition-colors focus:ring-2 focus:ring-offset-2 focus:outline-none',
					slotHoverClasses(selection.breaker),
				)}
			>
				{content}
			</button>
		)
	}

	const breakerContent = (breaker: Breaker, slotLabel: string) => {
		const protection = breakerProtection(breaker)
		return (
			<>
				{lines(
					slotLabel,
					<>
						{onSelect || !breaker.label
							? `${breaker.amperage}A`
							: breaker.label}
						{breaker.subpanel ? ` → ${breaker.subpanel.label}` : ''}
					</>,
				)}
				{protection ? (
					<span
						title={protection.long}
						className="shrink-0 rounded-sm bg-white/90 px-1 text-[0.625rem] leading-4 text-slate-900"
					>
						{protection.short}
					</span>
				) : null}
			</>
		)
	}

	const renderSlot = (position: number) => {
		const starting = byStart.get(position) ?? []
		const tandems = starting.filter((b) => isTandem(b.type))
		const whole = starting.find((b) => !isTandem(b.type))

		// Second pole of a breaker that starts in another slot
		const spanning = secondPoleOf.get(position)
		if (spanning && !whole && tandems.length === 0) {
			// Drawn as one element with the slot where the breaker starts
			if (joinedEnd(spanning)) return null
			return slotButton(
				{ position: spanning.position, subPosition: '', breaker: spanning },
				slotHeight,
				lines(position, `pole 2 of ${spanning.position}`),
			)
		}

		if (tandems.length > 0) {
			const vertical = tandems[0]!.type === 'TANDEM_VERTICAL'
			const halves = (['A', 'B'] as const).map((half) => {
				const breaker = tandems.find((b) => b.subPosition === half)
				const partner = tandems.find((b) => b.subPosition !== half)
				return slotButton(
					{ position, subPosition: half, breaker, partner },
					'',
					breaker ? (
						breakerContent(breaker, `${position}${half}`)
					) : upright ? (
						lines(`${position}${half}`, 'empty')
					) : (
						<span>{`${position}${half} empty`}</span>
					),
				)
			})
			return (
				<div
					className={cn(
						'flex min-w-0 flex-1 gap-0.5',
						slotHeight,
						vertical ? 'flex-col' : 'flex-row',
					)}
				>
					{halves}
				</div>
			)
		}

		if (whole) {
			const joined = joinedEnd(whole)
			return slotButton(
				{ position, subPosition: '', breaker: whole },
				// A joined breaker fills its two-slot wrapper
				joined ? '' : slotHeight,
				breakerContent(
					whole,
					whole.positionEnd != null
						? `${position}–${whole.positionEnd}`
						: `${position}`,
				),
			)
		}

		return slotButton(
			{ position, subPosition: '' },
			slotHeight,
			upright ? lines(position, 'empty') : <span>{position} · empty</span>,
		)
	}

	const renderColumn = (positions: number[], side: 'left' | 'right') => (
		<div className="grid min-w-0 auto-rows-[3rem] gap-2">
			{positions.map((position) => {
				const slot = renderSlot(position)
				if (!slot) return null
				const tall = (byStart.get(position) ?? []).some(joinedEnd)
				return (
					<div
						key={position}
						className={cn(
							'flex min-w-0 items-stretch gap-2',
							tall && 'row-span-2',
							side === 'right' && 'flex-row-reverse',
						)}
					>
						{slot}
						<div className="w-3 shrink-0 rounded-sm bg-blue-600" />
					</div>
				)
			})}
		</div>
	)

	// "Sequential": slots 1..N in one row or column, with the bus bar along it
	const renderLine = () => (
		<div className={cn(horizontal && 'overflow-x-auto')}>
			<div
				className={cn('flex gap-2', horizontal ? 'flex-col' : 'flex-row')}
				// Narrow screens scroll the row rather than squeeze its slots
				style={
					horizontal
						? { minWidth: `calc(${panel.breakerCount} * 4rem)` }
						: undefined
				}
			>
				<div
					className={cn(
						'grid min-w-0 flex-1 gap-2',
						upright ? 'auto-rows-[9rem]' : 'auto-rows-[3rem]',
					)}
					style={
						horizontal
							? {
									gridTemplateColumns: `repeat(${panel.breakerCount}, minmax(0, 1fr))`,
								}
							: undefined
					}
				>
					{Array.from({ length: panel.breakerCount }, (_, i) => i + 1).map(
						(position) => {
							const slot = renderSlot(position)
							if (!slot) return null
							const joined = (byStart.get(position) ?? []).some(joinedEnd)
							return (
								<div
									key={position}
									className={cn(
										'flex min-w-0 items-stretch',
										joined && (horizontal ? 'col-span-2' : 'row-span-2'),
									)}
								>
									{slot}
								</div>
							)
						},
					)}
				</div>
				<div
					className={cn(
						'shrink-0 rounded-sm bg-blue-600',
						horizontal ? 'h-3' : 'order-first w-3',
					)}
				/>
			</div>
		</div>
	)

	return (
		<div className={cn('space-y-4', className)}>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h3 className="text-muted-foreground text-sm font-medium">
					Electrical Panel Layout ({panel.breakerCount} slots)
				</h3>
				<div className="text-muted-foreground flex flex-wrap items-center gap-4 text-xs">
					<Legend className="bg-red-500" label="In use" />
					<Legend className="bg-gray-500" label="Not in use" />
					<Legend className="bg-amber-500" label="Feeder" />
					<Legend className="border border-dashed bg-gray-700" label="Empty" />
				</div>
			</div>

			{/* Dark background like a real panel; blue strips are the bus bars */}
			<div className="rounded-lg border-2 border-slate-700 bg-slate-800 p-3 sm:p-6">
				{sequential ? (
					renderLine()
				) : (
					<div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 sm:gap-4">
						{renderColumn(leftPositions, 'left')}
						{renderColumn(rightPositions, 'right')}
					</div>
				)}
			</div>
		</div>
	)
}

function Legend({ className, label }: { className: string; label: string }) {
	return (
		<div className="flex items-center gap-1">
			<div className={cn('h-3 w-3 rounded-sm', className)} />
			<span>{label}</span>
		</div>
	)
}
