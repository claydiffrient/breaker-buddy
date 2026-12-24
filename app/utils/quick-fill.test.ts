import { describe, expect, test } from 'vite-plus/test'
import {
	lineErrors,
	parseAmperage,
	quickFillSlots,
	type LineValues,
	type QuickFillBreaker,
	type QuickFillDraft,
} from './quick-fill.ts'

const panel = {
	breakerCount: 6,
	layout: 'Odd | Even',
	defaultBreakerSize: 20,
	breakers: [] as QuickFillBreaker[],
}

function typed(values: Partial<LineValues>): LineValues {
	return { label: '', amperage: '', protection: '', ...values }
}

function fill(draft: Partial<QuickFillDraft>, on = panel) {
	const slots = quickFillSlots(on, { types: {}, values: {}, ...draft })
	const lines = slots.flatMap((slot) => slot.lines)
	return {
		keys: lines.map((line) => line.key),
		changed: lines.filter((line) => line.changed).map((line) => line.key),
		errors: Object.fromEntries(
			[...lineErrors(on, lines)].map(([key, { field }]) => [key, field]),
		),
	}
}

test('lines run down the odd slots and then the even ones', () => {
	expect(fill({}).keys).toEqual(['1', '3', '5', '2', '4', '6'])
	expect(fill({}, { ...panel, layout: 'Sequential' }).keys).toEqual([
		'1',
		'2',
		'3',
		'4',
		'5',
		'6',
	])
})

test('a slot counts as filled once anything is entered in it', () => {
	const { changed } = fill({
		values: {
			'1': typed({ label: 'Kitchen' }),
			'3': typed({ amperage: '15' }),
			'2': typed({ label: '  ' }),
		},
	})
	expect(changed).toEqual(['1', '3'])
})

describe('a new 2-pole breaker', () => {
	const double = { 1: 'DOUBLE_POLE' } as const

	test('takes over the empty slot below it', () => {
		const result = fill({ types: double })
		expect(result.keys).toEqual(['1', '5', '2', '4', '6'])
		expect(result.errors).toEqual({})
	})

	test('keeps what was typed in the slot below, and reports the clash', () => {
		const result = fill({
			types: double,
			values: { '3': typed({ label: 'Lights' }) },
		})
		expect(result.keys).toContain('3')
		expect(result.errors).toEqual({ '1': 'type' })
	})

	test('can’t run past the end of the panel', () => {
		expect(fill({ types: { 5: 'DOUBLE_POLE' } }).errors).toEqual({
			'5': 'type',
		})
	})
})

test('a tandem splits a slot in two and keeps what was typed', () => {
	const result = fill({
		types: { 1: 'TANDEM_VERTICAL' },
		values: { '1': typed({ label: 'Hall' }) },
	})
	expect(result.keys.slice(0, 3)).toEqual(['1', '1B', '3'])
	expect(result.changed).toEqual(['1'])
})

test('an existing breaker is only changed when its values differ', () => {
	const on = {
		...panel,
		breakers: [
			{
				id: 'a',
				position: 1,
				positionEnd: null,
				subPosition: '',
				type: 'SINGLE_POLE',
				label: 'Kitchen',
				amperage: 15,
				gfci: false,
				afci: false,
			},
		],
	}
	const kitchen = typed({ label: 'Kitchen', amperage: '15' })
	expect(fill({ values: { '1': kitchen } }, on).changed).toEqual([])
	// A cleared size falls back to the size it has
	expect(
		fill({ values: { '1': { ...kitchen, amperage: '' } } }, on).changed,
	).toEqual([])
	expect(
		fill({ values: { '1': { ...kitchen, amperage: '20' } } }, on).changed,
	).toEqual(['1'])
})

test('sizes can be typed with or without the A', () => {
	expect(parseAmperage(' 20A ')).toBe(20)
	expect(parseAmperage('100')).toBe(100)
	expect(parseAmperage('24')).toBeNull()
	expect(parseAmperage('')).toBeNull()
})
