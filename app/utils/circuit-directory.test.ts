import { expect, test } from 'vite-plus/test'
import { circuitDirectoryRows } from './circuit-directory.ts'

function breaker(
	position: number,
	overrides: Partial<{
		positionEnd: number
		subPosition: string
		type: string
	}> = {},
) {
	return {
		position,
		positionEnd: null,
		subPosition: '',
		type: 'SINGLE_POLE',
		...overrides,
	}
}

test('pairs odd and even slots, and joins a 2-pole breaker down its column', () => {
	const kitchen = breaker(2)
	const dryer = breaker(1, { type: 'DOUBLE_POLE', positionEnd: 3 })
	expect(
		circuitDirectoryRows({
			breakerCount: 6,
			layout: 'Odd | Even',
			breakers: [dryer, kitchen],
		}),
	).toEqual([
		[
			{ slot: 1, circuit: { kind: 'breaker', breaker: dryer, rowSpan: 2 } },
			{ slot: 2, circuit: { kind: 'breaker', breaker: kitchen, rowSpan: 1 } },
		],
		[
			{ slot: 3, circuit: null },
			{ slot: 4, circuit: { kind: 'empty' } },
		],
		[
			{ slot: 5, circuit: { kind: 'empty' } },
			{ slot: 6, circuit: { kind: 'empty' } },
		],
	])
})

test('lists a sequential panel one slot per row', () => {
	const range = breaker(2, { type: 'DOUBLE_POLE', positionEnd: 3 })
	expect(
		circuitDirectoryRows({
			breakerCount: 4,
			layout: 'Sequential',
			breakers: [range],
		}),
	).toEqual([
		[{ slot: 1, circuit: { kind: 'empty' } }],
		[{ slot: 2, circuit: { kind: 'breaker', breaker: range, rowSpan: 2 } }],
		[{ slot: 3, circuit: null }],
		[{ slot: 4, circuit: { kind: 'empty' } }],
	])
})

test('keeps both tandem halves in order, including an empty one', () => {
	const half = breaker(1, { type: 'TANDEM_VERTICAL', subPosition: 'B' })
	const [row] = circuitDirectoryRows({
		breakerCount: 2,
		layout: 'Odd | Even',
		breakers: [half],
	})
	expect(row![0]!.circuit).toEqual({
		kind: 'tandem',
		halves: [
			{ half: 'A', breaker: null },
			{ half: 'B', breaker: half },
		],
	})
})

test('points a second pole that is not directly below back to its first slot', () => {
	const odd = breaker(1, { type: 'DOUBLE_POLE', positionEnd: 2 })
	const [row] = circuitDirectoryRows({
		breakerCount: 2,
		layout: 'Odd | Even',
		breakers: [odd],
	})
	expect(row).toEqual([
		{ slot: 1, circuit: { kind: 'breaker', breaker: odd, rowSpan: 1 } },
		{ slot: 2, circuit: { kind: 'second-pole', firstSlot: 1 } },
	])
})
