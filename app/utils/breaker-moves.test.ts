import { describe, expect, test } from 'vite-plus/test'
import {
	applyPlacements,
	checkPlacements,
	describePlan,
	type MovableBreaker,
	planMove,
} from './breaker-moves.ts'

function single(position: number, label: string): MovableBreaker {
	return {
		id: label,
		label,
		type: 'SINGLE_POLE',
		position,
		positionEnd: null,
		subPosition: '',
	}
}

function double(
	position: number,
	label: string,
	positionEnd = position + 2,
): MovableBreaker {
	return { ...single(position, label), type: 'DOUBLE_POLE', positionEnd }
}

function half(position: number, subPosition: string, label: string) {
	return { ...single(position, label), type: 'TANDEM_VERTICAL', subPosition }
}

/** Moves a breaker and lists where everything ends up, or gives the refusal. */
function move(
	breakers: MovableBreaker[],
	id: string,
	target: number | { position: number; subPosition: string },
	{ breakerCount = 12, layout = 'Odd | Even' } = {},
) {
	const panel = { breakers, breakerCount, layout }
	const plan = planMove(
		panel,
		id,
		typeof target === 'number' ? { position: target } : target,
	)
	if (!plan.ok) return plan.reason
	expect(checkPlacements(panel, plan.placements)).toBeNull()
	return Object.fromEntries(
		applyPlacements(breakers, plan.placements).map((b) => [
			b.label,
			b.positionEnd
				? `${b.position}-${b.positionEnd}`
				: `${b.position}${b.subPosition}`,
		]),
	)
}

describe('moving a single-pole breaker', () => {
	test('takes an empty slot', () => {
		expect(move([single(1, 'a')], 'a', 4)).toEqual({ a: '4' })
	})

	test('swaps with the breaker there and leaves the rest alone', () => {
		expect(
			move([single(1, 'a'), single(2, 'b'), single(3, 'c')], 'a', 3),
		).toEqual({ a: '3', b: '2', c: '1' })
	})

	test('sends a 2-pole breaker to its slot and the empty one after it', () => {
		expect(move([single(1, 'a'), double(5, 'd')], 'a', 5)).toEqual({
			a: '5',
			d: '1-3',
		})
		// Dropping on either pole is the same
		expect(move([single(1, 'a'), double(5, 'd')], 'a', 7)).toEqual({
			a: '5',
			d: '1-3',
		})
	})

	test('trades places with an adjacent 2-pole breaker', () => {
		const below = [double(3, 'd'), single(7, 'a'), single(9, 'b')]
		expect(move(below, 'a', 3)).toEqual({ a: '3', d: '5-7', b: '9' })
		const above = [single(3, 'a'), double(5, 'd')]
		expect(move(above, 'a', 5)).toEqual({ d: '3-5', a: '7' })
	})

	test('is refused when a 2-pole breaker there has nowhere to go', () => {
		const breakers = [
			double(1, 'd'),
			double(2, 'e'),
			single(6, 'a'),
			single(3 + 2, 'b'),
		]
		// 6 is the last even slot, and 4-6 and 2-4 both overlap e
		expect(move(breakers, 'a', 1, { breakerCount: 6 })).toBe(
			'There’s no room to move d',
		)
	})
})

describe('moving a 2-pole breaker', () => {
	test('swaps with the two breakers it covers, keeping their order', () => {
		expect(
			move([double(1, 'd'), single(5, 'a'), single(7, 'b')], 'd', 5),
		).toEqual({ d: '5-7', a: '1', b: '3' })
	})

	test('can shift by one, trading with the breaker below', () => {
		expect(move([double(1, 'd'), single(5, 'a')], 'd', 3)).toEqual({
			d: '3-5',
			a: '1',
		})
	})

	test('swaps with another 2-pole from either of its slots', () => {
		const breakers = [double(1, 'd'), double(6, 'e')]
		expect(move(breakers, 'd', 8)).toEqual({ d: '6-8', e: '1-3' })
	})

	test('takes the next slot in a sequential panel', () => {
		expect(
			move([double(1, 'd', 2), single(4, 'a')], 'd', 4, {
				layout: 'Sequential',
			}),
		).toEqual({ d: '4-5', a: '1' })
	})

	test('is refused past the end of the panel', () => {
		expect(move([double(1, 'd')], 'd', 11)).toBe(
			'A 2-pole breaker needs two slots, so it doesn’t fit there',
		)
	})

	test('is refused when a 2-pole breaker in the way has nowhere to go', () => {
		expect(
			move([double(1, 'd'), double(5, 'e'), double(9, 'f')], 'd', 7),
		).toEqual({ d: '5-7', e: '1-3', f: '9-11' })
		const breakers = [
			double(2, 'd'),
			single(5, 'a'),
			single(6, 'b'),
			double(7, 'e'),
		]
		expect(move(breakers, 'd', 5)).toMatch(/no room to move e/)
	})
})

describe('moving a tandem', () => {
	const tandem = [half(3, 'A', 'x'), half(3, 'B', 'y')]

	test('keeps both halves together', () => {
		expect(move(tandem, 'y', 6)).toEqual({ x: '6A', y: '6B' })
	})

	test('swaps as one with a whole breaker or another tandem', () => {
		expect(move([...tandem, single(6, 'a')], 'x', 6)).toEqual({
			x: '6A',
			y: '6B',
			a: '3',
		})
		expect(
			move([...tandem, half(5, 'A', 'z')], 'z', {
				position: 3,
				subPosition: 'B',
			}),
		).toEqual({ x: '5A', y: '5B', z: '3A' })
	})

	test('swaps its halves within the slot', () => {
		expect(move(tandem, 'x', { position: 3, subPosition: 'B' })).toEqual({
			x: '3B',
			y: '3A',
		})
		expect(move([tandem[0]!], 'x', { position: 3, subPosition: 'B' })).toEqual({
			x: '3B',
		})
	})
})

test('moves to the same slot, or outside the panel, are refused', () => {
	expect(move([single(1, 'a')], 'a', 1)).toBe(
		'The breaker is already in that slot',
	)
	expect(move([single(1, 'a')], 'a', 13)).toBe(
		'That slot is outside this panel',
	)
})

test('a plan says what it does', () => {
	const breakers = [
		{ ...double(1, 'd'), label: 'Dryer' },
		{ ...single(5, 'a'), label: 'Hall' },
		{ ...single(7, 'b'), label: null },
	]
	const describeMove = (position: number) =>
		describePlan(
			planMove({ breakers, breakerCount: 12, layout: 'Odd | Even' }, 'd', {
				position,
			}),
		)
	expect(describeMove(2)).toBe('Move to slots 2–4')
	expect(describeMove(5)).toBe('Swap with Hall and slot 7')
})
