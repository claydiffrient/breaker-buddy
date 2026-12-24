import { slotPlace } from './panel-slots.ts'

/**
 * The order circuit mapping walks a panel in: down (or along) one line of
 * slots and then the other, so the next breaker is beside the last. Subpanel
 * feeders are left out, because what they power is mapped in their own panel.
 */
export function mappingOrder<
	B extends { position: number; subPosition: string; type: string },
>(breakers: readonly B[], layout: string): B[] {
	return breakers
		.filter((breaker) => breaker.type !== 'SUBPANEL_FEEDER')
		.sort((a, b) => {
			const placeA = slotPlace(a.position, layout)
			const placeB = slotPlace(b.position, layout)
			return (
				placeA.line - placeB.line ||
				placeA.index - placeB.index ||
				a.subPosition.localeCompare(b.subPosition)
			)
		})
}

/**
 * Whether it's known what a breaker powers: circuit mapping has checked it, or
 * someone has put fixtures on it.
 */
export function isMapped(breaker: {
	mappedAt: Date | null
	fixtures: readonly unknown[]
}) {
	return breaker.mappedAt !== null || breaker.fixtures.length > 0
}

/**
 * The next breaker to switch off: the first unmapped one after `currentId`,
 * going back round to the start for any that were skipped. Null when no other
 * breaker is left.
 */
export function nextUnmapped<
	B extends {
		id: string
		mappedAt: Date | null
		fixtures: readonly unknown[]
	},
>(ordered: readonly B[], currentId?: string): B | null {
	const start = ordered.findIndex((breaker) => breaker.id === currentId) + 1
	return (
		[...ordered.slice(start), ...ordered.slice(0, start)].find(
			(breaker) => breaker.id !== currentId && !isMapped(breaker),
		) ?? null
	)
}

/** Fixtures under their room's name, rooms in order and "no room" last. */
export function groupByRoom<F extends { room: { name: string } | null }>(
	fixtures: readonly F[],
) {
	const groups = new Map<string, F[]>()
	for (const fixture of fixtures) {
		const room = fixture.room?.name ?? ''
		groups.set(room, [...(groups.get(room) ?? []), fixture])
	}
	return [...groups]
		.map(([room, items]) => ({ room, fixtures: items }))
		.sort(
			(a, b) =>
				Number(a.room === '') - Number(b.room === '') ||
				a.room.localeCompare(b.room),
		)
}
