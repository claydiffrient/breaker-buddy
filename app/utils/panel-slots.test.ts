import { expect, test } from 'vite-plus/test'
import { findSlot, slotKey, slotPlace } from './panel-slots.ts'

const single = {
	position: 1,
	positionEnd: null,
	subPosition: '',
	type: 'SINGLE_POLE',
}
const double = {
	position: 2,
	positionEnd: 4,
	subPosition: '',
	type: 'DOUBLE_POLE',
}
const tandemB = {
	position: 5,
	positionEnd: null,
	subPosition: 'B',
	type: 'TANDEM_VERTICAL',
}
const panel = { breakerCount: 8, breakers: [single, double, tandemB] }

test('finds the breaker in a slot, including by its second pole', () => {
	expect(findSlot('1', panel)?.breaker).toBe(single)
	expect(findSlot('2', panel)?.breaker).toBe(double)
	expect(findSlot('4', panel)).toEqual({
		position: 2,
		subPosition: '',
		breaker: double,
	})
})

test('finds tandem halves, filled or empty', () => {
	expect(findSlot('5B', panel)?.breaker).toBe(tandemB)
	expect(findSlot('5', panel)?.breaker).toBe(tandemB)
	expect(findSlot('5A', panel)).toEqual({
		position: 5,
		subPosition: 'A',
		partner: tandemB,
	})
})

test('an empty slot has no breaker, and a stray half is dropped', () => {
	expect(findSlot('3', panel)).toEqual({ position: 3, subPosition: '' })
	expect(findSlot('3A', panel)).toEqual({ position: 3, subPosition: '' })
	expect(findSlot('1A', panel)?.breaker).toBe(single)
})

test.each([null, '', '0', '9', '-1', '1C', 'abc', '1 '])(
	'rejects %j, which is not a slot in the panel',
	(key) => {
		expect(findSlot(key, panel)).toBeNull()
	},
)

test('slot keys are the slot number and tandem half', () => {
	expect(slotKey({ position: 5, subPosition: '' })).toBe('5')
	expect(slotKey(tandemB)).toBe('5B')
})

test('places odd and even slots in two lines and sequential slots in one', () => {
	expect(slotPlace(5, 'Odd | Even')).toEqual({ line: 1, index: 3 })
	expect(slotPlace(6, 'Odd | Even')).toEqual({ line: 2, index: 3 })
	expect(slotPlace(6, 'Sequential')).toEqual({ line: 1, index: 6 })
})
