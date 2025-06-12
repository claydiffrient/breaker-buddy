import { cn } from '#app/utils/misc.tsx'
import { Button } from './ui/button.tsx'
import { Icon } from './ui/icon.tsx'

interface Breaker {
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
	breakers: Breaker[]
}

interface PanelLayoutProps {
	panel: Panel
	onBreakerClick?: (position: number, breaker?: Breaker) => void
	className?: string
}

export function PanelLayout({ panel, onBreakerClick, className }: PanelLayoutProps) {
	// Create a map of breakers by position for quick lookup
	const breakersByPosition = new Map<number, Breaker>()
	panel.breakers.forEach(breaker => {
		breakersByPosition.set(breaker.position, breaker)
	})

	// Calculate grid layout based on panel configuration
	const isVertical = panel.orientation === 'vertical'
	const totalSlots = panel.breakerCount
	const rows = panel.rows
	const slotsPerRow = totalSlots / rows

	// Generate slot positions
	const slots = Array.from({ length: totalSlots }, (_, index) => {
		const position = index + 1
		const breaker = breakersByPosition.get(position)
		return { position, breaker }
	})

	// Arrange slots based on orientation and layout
	const arrangeSlots = () => {
		if (isVertical) {
			// Vertical layout: arrange in columns
			const columns = rows
			const slotsPerColumn = slotsPerRow
			const arrangedSlots = []

			for (let col = 0; col < columns; col++) {
				const columnSlots = []
				for (let row = 0; row < slotsPerColumn; row++) {
					const slotIndex = col * slotsPerColumn + row
					if (slotIndex < slots.length) {
						columnSlots.push(slots[slotIndex])
					}
				}
				arrangedSlots.push(columnSlots)
			}
			return arrangedSlots
		} else {
			// Horizontal layout: arrange in rows
			const arrangedSlots = []
			for (let row = 0; row < rows; row++) {
				const rowSlots = []
				for (let col = 0; col < slotsPerRow; col++) {
					const slotIndex = row * slotsPerRow + col
					if (slotIndex < slots.length) {
						rowSlots.push(slots[slotIndex])
					}
				}
				arrangedSlots.push(rowSlots)
			}
			return arrangedSlots
		}
	}

	const arrangedSlots = arrangeSlots()

	const renderSlot = (slot: { position: number; breaker?: Breaker }) => {
		const { position, breaker } = slot
		const isOccupied = breaker?.isOccupied || false
		const isEmpty = !breaker

		return (
			<Button
				key={position}
				variant={isOccupied ? "default" : "outline"}
				size="sm"
				className={cn(
					"h-12 w-16 flex flex-col items-center justify-center text-xs p-1 transition-colors",
					isEmpty && "border-dashed border-muted-foreground/30 hover:border-muted-foreground/50",
					isOccupied && "bg-primary text-primary-foreground",
					!isOccupied && !isEmpty && "bg-muted text-muted-foreground",
					onBreakerClick && "cursor-pointer hover:scale-105"
				)}
				onClick={() => onBreakerClick?.(position, breaker)}
				disabled={!onBreakerClick}
			>
				<span className="font-mono text-[10px] leading-none">
					{position}
				</span>
				{breaker ? (
					<>
						<span className="font-semibold text-[10px] leading-none">
							{breaker.amperage}A
						</span>
						{breaker.label && (
							<span className="text-[8px] leading-none truncate w-full text-center">
								{breaker.label}
							</span>
						)}
					</>
				) : (
					<Icon name="plus" className="size-3 opacity-50" />
				)}
			</Button>
		)
	}

	return (
		<div className={cn("space-y-4", className)}>
			<div className="flex items-center justify-between">
				<h3 className="text-sm font-medium text-muted-foreground">
					{panel.orientation} Panel Layout ({panel.breakerCount} slots, {panel.rows} row{panel.rows > 1 ? 's' : ''})
				</h3>
				<div className="flex items-center gap-2 text-xs text-muted-foreground">
					<div className="flex items-center gap-1">
						<div className="w-3 h-3 bg-primary rounded-sm"></div>
						<span>Occupied</span>
					</div>
					<div className="flex items-center gap-1">
						<div className="w-3 h-3 bg-muted rounded-sm"></div>
						<span>Empty</span>
					</div>
					<div className="flex items-center gap-1">
						<div className="w-3 h-3 border border-dashed border-muted-foreground/30 rounded-sm"></div>
						<span>Available</span>
					</div>
				</div>
			</div>

			<div className={cn(
				"grid gap-2 p-4 border rounded-lg bg-muted/20",
				isVertical ? "grid-flow-col" : "grid-flow-row"
			)}>
				{arrangedSlots.map((group, groupIndex) => (
					<div
						key={groupIndex}
						className={cn(
							"grid gap-1",
							isVertical ? "grid-rows-auto" : "grid-cols-auto"
						)}
					>
						{group.map(renderSlot)}
					</div>
				))}
			</div>
		</div>
	)
}
