import { cn } from '#app/utils/misc.tsx'

export interface Breaker {
	id: string
	position: number
	amperage: number
	label: string | null
	isOccupied: boolean
}

interface Panel {
	id: string
	label: string
	orientation: string
	rows: number
	breakerCount: number
	layout: string
	defaultBreakerSize: number
	breakers: Breaker[]
}

interface PanelLayoutProps {
	panel: Panel
	onBreakerClick?: (position: number, breaker?: Breaker) => void
	className?: string
}

export function PanelLayout({
	panel,
	onBreakerClick,
	className,
}: PanelLayoutProps) {
	// Create a map of breakers by position for quick lookup
	const breakersByPosition = new Map<number, Breaker>()
	panel.breakers.forEach((breaker) => {
		breakersByPosition.set(breaker.position, breaker)
	})

	// Calculate panel layout - electrical panels are typically arranged in pairs
	const totalSlots = panel.breakerCount

	// Generate all positions
	const leftPositions = []
	const rightPositions = []

	// Electrical panels typically have odd numbers on left, even on right
	for (let i = 1; i <= totalSlots; i++) {
		if (i % 2 === 1) {
			leftPositions.push(i)
		} else {
			rightPositions.push(i)
		}
	}

	const renderBreakerSlot = (position: number, side: 'left' | 'right') => {
		const breaker = breakersByPosition.get(position)
		const isOccupied = breaker?.isOccupied || false
		const amperage = breaker?.amperage ?? panel.defaultBreakerSize
		const description = breaker
			? [
					`${breaker.amperage}A`,
					breaker.label,
					isOccupied ? 'occupied' : 'not occupied',
				]
					.filter(Boolean)
					.join(', ')
			: 'empty'

		return (
			<div key={position} className="flex items-center gap-2">
				{/* Amperage label on left side */}
				{side === 'left' && (
					<div className="text-muted-foreground w-8 text-center text-xs font-medium">
						{amperage}A
					</div>
				)}

				{/* Breaker slot */}
				<button
					type="button"
					aria-label={`Slot ${position}: ${description}`}
					title={breaker?.label ?? undefined}
					onClick={() => onBreakerClick?.(position, breaker)}
					className={cn(
						'relative flex h-12 w-16 items-center justify-center rounded border-2 text-sm font-bold text-white transition-all duration-200',
						'hover:scale-105 focus:ring-2 focus:ring-offset-2 focus:outline-none',
						isOccupied
							? 'border-red-600 bg-red-500 hover:bg-red-600 focus:ring-red-500'
							: 'border-gray-600 bg-gray-500 hover:bg-gray-600 focus:ring-gray-500',
					)}
				>
					{isOccupied ? position : '[EMPTY]'}
				</button>

				{/* Bus bar (blue area) */}
				<div className="h-12 flex-1 rounded border border-blue-700 bg-blue-600"></div>

				{/* Amperage label on right side */}
				{side === 'right' && (
					<div className="text-muted-foreground w-8 text-center text-xs font-medium">
						{amperage}A
					</div>
				)}
			</div>
		)
	}

	return (
		<div className={cn('space-y-4', className)}>
			<div className="flex items-center justify-between">
				<h3 className="text-muted-foreground text-sm font-medium">
					Electrical Panel Layout ({panel.breakerCount} circuits)
				</h3>
				<div className="text-muted-foreground flex items-center gap-4 text-xs">
					<div className="flex items-center gap-1">
						<div className="h-3 w-3 rounded-sm bg-red-500"></div>
						<span>Occupied</span>
					</div>
					<div className="flex items-center gap-1">
						<div className="h-3 w-3 rounded-sm bg-gray-500"></div>
						<span>Empty</span>
					</div>
				</div>
			</div>

			{/* Panel container with dark background like real electrical panel */}
			<div className="rounded-lg border-2 border-slate-700 bg-slate-800 p-6">
				<div className="grid grid-cols-2 gap-4">
					{/* Left side (odd positions) */}
					<div className="space-y-2">
						{leftPositions.map((position) =>
							renderBreakerSlot(position, 'left'),
						)}
					</div>

					{/* Right side (even positions) */}
					<div className="space-y-2">
						{rightPositions.map((position) =>
							renderBreakerSlot(position, 'right'),
						)}
					</div>
				</div>
			</div>
		</div>
	)
}
