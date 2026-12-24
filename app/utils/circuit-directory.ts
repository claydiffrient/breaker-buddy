import { isTandem } from './breaker-rules.ts'

/**
 * Lays a panel's breakers out as the rows of a printed circuit directory, the
 * paper chart on the inside of a panel door.
 */

interface DirectoryBreaker {
	position: number
	positionEnd: number | null
	subPosition: string
	type: string
}

export interface DirectorySlot<Breaker> {
	slot: number
	/**
	 * What the slot's circuit cell holds, or null when the cell above already
	 * covers this slot (the second pole of a 2-pole breaker).
	 */
	circuit: DirectoryCircuit<Breaker> | null
}

export type DirectoryCircuit<Breaker> =
	| { kind: 'empty' }
	| { kind: 'breaker'; breaker: Breaker; rowSpan: 1 | 2 }
	/** Halves A and B, either of which may still be empty */
	| { kind: 'tandem'; halves: { half: 'A' | 'B'; breaker: Breaker | null }[] }
	/** A second pole that isn't directly below the first */
	| { kind: 'second-pole'; firstSlot: number }

/**
 * One entry per printed row, holding that row's slots from left to right:
 * an odd and an even slot for "Odd | Even" panels, or a single slot for
 * "Sequential" ones.
 */
export function circuitDirectoryRows<Breaker extends DirectoryBreaker>(panel: {
	breakerCount: number
	layout: string
	breakers: readonly Breaker[]
}): DirectorySlot<Breaker>[][] {
	const columns = panel.layout === 'Sequential' ? 1 : 2

	const circuitFor = (slot: number): DirectoryCircuit<Breaker> | null => {
		const starting = panel.breakers.filter((b) => b.position === slot)
		const whole = starting.find((b) => !isTandem(b.type))
		if (whole) {
			// The slot below is one row down in the same column
			const joined = whole.positionEnd === slot + columns
			return { kind: 'breaker', breaker: whole, rowSpan: joined ? 2 : 1 }
		}
		if (starting.length > 0) {
			return {
				kind: 'tandem',
				halves: (['A', 'B'] as const).map((half) => ({
					half,
					breaker: starting.find((b) => b.subPosition === half) ?? null,
				})),
			}
		}
		const spanning = panel.breakers.find((b) => b.positionEnd === slot)
		if (spanning) {
			return spanning.position + columns === slot
				? null
				: { kind: 'second-pole', firstSlot: spanning.position }
		}
		return { kind: 'empty' }
	}

	const rows: DirectorySlot<Breaker>[][] = []
	for (let first = 1; first <= panel.breakerCount; first += columns) {
		const row: DirectorySlot<Breaker>[] = []
		for (
			let slot = first;
			slot < first + columns && slot <= panel.breakerCount;
			slot++
		) {
			row.push({ slot, circuit: circuitFor(slot) })
		}
		rows.push(row)
	}
	return rows
}
