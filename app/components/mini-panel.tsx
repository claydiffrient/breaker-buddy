import { cn } from '#app/utils/misc.tsx'
import { findSlot, slotPlace } from '#app/utils/panel-slots.ts'

/** A thumbnail of a panel: which slots are filled, and its feeders. */
export function MiniPanel({
	panel,
	className,
}: {
	panel: {
		breakerCount: number
		layout: string
		orientation: string
		breakers: Array<{
			position: number
			positionEnd: number | null
			subPosition: string
			type: string
			gfci: boolean
			afci: boolean
		}>
	}
	className?: string
}) {
	const upright = panel.orientation === 'horizontal'
	return (
		<div
			aria-hidden
			className={cn(
				'border-panel-border bg-panel grid gap-0.5 rounded-md border-2 p-1.5',
				className,
			)}
			style={{ gridAutoColumns: 'minmax(0, 1fr)', gridAutoRows: '1fr' }}
		>
			{Array.from({ length: panel.breakerCount }, (_, i) => i + 1).map(
				(position) => {
					const { line, index } = slotPlace(position, panel.layout)
					const breaker = findSlot(String(position), panel)?.breaker
					return (
						<span
							key={position}
							className={cn(
								'rounded-xs',
								!breaker
									? 'bg-foreground/10'
									: breaker.type === 'SUBPANEL_FEEDER'
										? 'bg-feeder'
										: breaker.gfci || breaker.afci
											? 'bg-protection'
											: 'bg-breaker',
							)}
							style={
								upright
									? { gridRow: line, gridColumn: index }
									: { gridColumn: line, gridRow: index }
							}
						/>
					)
				},
			)}
		</div>
	)
}
