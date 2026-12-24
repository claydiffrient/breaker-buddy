import { Link } from 'react-router'
import { breakerSlotName } from '#app/utils/breaker-rules.ts'
import { slotKey } from '#app/utils/panel-slots.ts'

interface ListedBreaker {
	position: number
	positionEnd: number | null
	subPosition: string
	amperage: number
}

/** Where a breaker opens for viewing and editing: its slot in its panel. */
export function breakerPath(
	username: string,
	panelId: string,
	breaker: { position: number; subPosition: string },
) {
	return `/users/${username}/panels/${panelId}?slot=${slotKey(breaker)}`
}

/** A small breaker, as in the panel drawing, that says which one to look for. */
export function BreakerTag({ breaker }: { breaker: ListedBreaker }) {
	return (
		<span className="bg-breaker text-breaker-foreground inline-flex shrink-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-sm font-semibold whitespace-nowrap tabular-nums">
			{breakerSlotName(breaker)}{' '}
			<span className="bg-breaker-size text-breaker-size-foreground rounded-sm px-1.5 text-xs leading-5 font-bold">
				{breaker.amperage}A
			</span>
		</span>
	)
}

/** A card holding rows of links, for breakers, fixtures, rooms and the like. */
export function LinkList({ children }: { children: React.ReactNode }) {
	return (
		<ul className="bg-card divide-y overflow-hidden rounded-lg border">
			{children}
		</ul>
	)
}

export function LinkRow({
	to,
	title,
	details,
	breaker,
}: {
	to: string
	title: React.ReactNode
	details?: React.ReactNode
	/** Shows which breaker the row is about */
	breaker?: ListedBreaker
}) {
	return (
		<li>
			<Link
				to={to}
				className="hover:bg-accent focus-visible:ring-ring flex items-center justify-between gap-4 px-4 py-3 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
			>
				<span className="min-w-0 wrap-anywhere">
					<span className="font-semibold">{title}</span>{' '}
					{details ? (
						<span className="text-muted-foreground block text-sm">
							{details}
						</span>
					) : null}
				</span>
				{breaker ? (
					<BreakerTag breaker={breaker} />
				) : (
					<span aria-hidden className="text-muted-foreground">
						→
					</span>
				)}
			</Link>
		</li>
	)
}
