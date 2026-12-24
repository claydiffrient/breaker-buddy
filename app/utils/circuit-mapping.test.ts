import { describe, expect, test } from 'vite-plus/test'
import { mappingOrder, nextUnmapped } from './circuit-mapping.ts'

function breaker(slot: string, { type = 'SINGLE_POLE', mapped = false } = {}) {
	const [, position, subPosition] = /^(\d+)([AB]?)$/.exec(slot)!
	return {
		id: slot,
		position: Number(position),
		subPosition: subPosition ?? '',
		type,
		mappedAt: mapped ? new Date() : null,
		fixtures: [],
	}
}

describe('mappingOrder', () => {
	const breakers = [
		breaker('2'),
		breaker('1'),
		breaker('5B', { type: 'TANDEM_VERTICAL' }),
		breaker('5A', { type: 'TANDEM_VERTICAL' }),
		breaker('4', { type: 'SUBPANEL_FEEDER' }),
		breaker('3'),
	]

	test('goes down the odd side and then the even side, without feeders', () => {
		expect(mappingOrder(breakers, 'Odd | Even').map((b) => b.id)).toEqual([
			'1',
			'3',
			'5A',
			'5B',
			'2',
		])
	})

	test('follows slot numbers in a sequential panel', () => {
		expect(mappingOrder(breakers, 'Sequential').map((b) => b.id)).toEqual([
			'1',
			'2',
			'3',
			'5A',
			'5B',
		])
	})
})

describe('nextUnmapped', () => {
	test('comes back round for breakers that were skipped', () => {
		const ordered = [
			breaker('1'),
			breaker('3', { mapped: true }),
			breaker('5'),
			breaker('7', { mapped: true }),
		]
		expect(nextUnmapped(ordered)?.id).toBe('1')
		expect(nextUnmapped(ordered, '1')?.id).toBe('5')
		expect(nextUnmapped(ordered, '5')?.id).toBe('1')
	})

	test('a breaker someone has put fixtures on counts as mapped', () => {
		const ordered = [{ ...breaker('1'), fixtures: [{}] }, breaker('3')]
		expect(nextUnmapped(ordered)?.id).toBe('3')
		expect(nextUnmapped(ordered, '3')).toBeNull()
	})
})
