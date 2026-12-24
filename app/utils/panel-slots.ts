import { isTandem } from './breaker-rules.ts'

export interface SlottedBreaker {
	position: number
	positionEnd: number | null
	subPosition: string
	type: string
}

/** A slot in a panel, or one half of a tandem slot, and what is in it. */
export interface SlotSelection<B extends SlottedBreaker = SlottedBreaker> {
	position: number
	subPosition: string
	breaker?: B
	/** The other half of a tandem slot, when adding the second half */
	partner?: B
}

/** "5" or "5A": how a slot is written in the panel page's `slot` parameter. */
export function slotKey(slot: { position: number; subPosition: string }) {
	return `${slot.position}${slot.subPosition}`
}

/**
 * Finds what a `slot` parameter points at. A 2-pole breaker is found by either
 * of its slots, and a tandem slot named without a half gives the half that is
 * filled. Returns null for anything that isn't a slot in this panel.
 */
export function findSlot<B extends SlottedBreaker>(
	key: string | null,
	panel: { breakerCount: number; breakers: readonly B[] },
): SlotSelection<B> | null {
	const match = /^(\d{1,3})([AB]?)$/.exec(key ?? '')
	if (!match) return null
	const position = Number(match[1])
	const half = match[2] ?? ''
	if (position < 1 || position > panel.breakerCount) return null

	const here = panel.breakers.filter(
		(b) => b.position === position || b.positionEnd === position,
	)
	const whole = here.find((b) => !isTandem(b.type))
	if (whole) {
		return { position: whole.position, subPosition: '', breaker: whole }
	}
	if (here.length === 0) return { position, subPosition: '' }

	const breaker = half ? here.find((b) => b.subPosition === half) : here[0]
	return breaker
		? { position, subPosition: breaker.subPosition, breaker }
		: { position, subPosition: half, partner: here[0] }
}

/**
 * Where a slot is drawn: which line of slots it is in, and how far along.
 * "Odd | Even" panels have two lines side by side, with odd slots in the
 * first; "Sequential" panels have one.
 */
export function slotPlace(position: number, layout: string) {
	return layout === 'Sequential'
		? { line: 1, index: position }
		: { line: position % 2 === 1 ? 1 : 2, index: Math.ceil(position / 2) }
}
