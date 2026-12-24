import { describe, expect, test } from 'vite-plus/test'
import {
	checkBreaker,
	estimateLoad,
	type LoadBreaker,
	type LoadPanel,
	typicalWatts,
} from './load-checks.ts'

type Fixtures = Array<[name: string, watts?: number]>

function breaker(
	amperage: number,
	type: string,
	fixtures: Fixtures = [],
	subpanel: LoadBreaker['subpanel'] = null,
): LoadBreaker {
	return {
		id: `${type}-${amperage}`,
		position: 1,
		positionEnd: null,
		subPosition: '',
		type,
		amperage,
		label: null,
		subpanel,
		fixtures: fixtures.map(([name, watts = null]) => ({ name, watts })),
	}
}

function panel(
	id: string,
	panelAmperage: number,
	breakers: LoadBreaker[],
	floorArea: number | null = null,
): LoadPanel {
	return { id, label: id, panelAmperage, floorArea, breakers }
}

function titles(checked: LoadBreaker, subpanelAmperage?: number) {
	return checkBreaker({
		breaker: checked,
		panelAmperage: 200,
		subpanelAmperage,
	}).map((warning) => warning.title)
}

describe('checkBreaker', () => {
	const garage = { id: 'garage', label: 'Garage' }

	test.each([
		[200, 100, ['200A feeder on a 100A panel']],
		[100, 100, []],
		[60, 100, []],
	])('a %iA feeder on a %iA subpanel', (feeder, subpanel, expected) => {
		expect(
			titles(breaker(feeder, 'SUBPANEL_FEEDER', [], garage), subpanel),
		).toEqual(expected)
	})

	test('a breaker bigger than the panel it is in', () => {
		expect(titles(breaker(225, 'DOUBLE_POLE'))).toEqual([
			'225A breaker in a 200A panel',
		])
		expect(titles(breaker(200, 'DOUBLE_POLE'))).toEqual([])
	})

	test('a load bigger than its breaker, at the breaker’s voltage', () => {
		const heater: Fixtures = [['Space heater', 2500]]
		expect(titles(breaker(20, 'SINGLE_POLE', heater))).toEqual([
			'Space heater needs more than 20A',
		])
		expect(titles(breaker(20, 'DOUBLE_POLE', heater))).toEqual([])
	})

	test.each<[string, number, number, string[]]>([
		// 32A for hours needs a 40A circuit
		['EV charger', 7680, 40, []],
		['EV charger', 7680, 35, ['35A is small for EV charger']],
		['Water heater', 4500, 25, []],
		['Water heater', 4500, 20, ['20A is small for Water heater']],
		// Only a tank runs for hours
		['Tankless water heater', 4500, 20, []],
	])('%s of %i W on a %iA breaker', (name, watts, amps, expected) => {
		expect(titles(breaker(amps, 'DOUBLE_POLE', [[name, watts]]))).toEqual(
			expected,
		)
	})

	test.each<[number, number, boolean]>([
		// 12 kW counts as 8 kW, which fits 40A but not 30A
		[12000, 40, true],
		[12000, 30, false],
		// 16 kW counts as 9.6 kW, exactly 40A; 17 kW as 10 kW
		[16000, 40, true],
		[17000, 40, false],
	])('a %i W range on a %iA breaker fits: %s', (watts, amps, fits) => {
		expect(titles(breaker(amps, 'DOUBLE_POLE', [['Range', watts]]))).toEqual(
			fits ? [] : [`Range needs more than ${amps}A`],
		)
	})

	test('fixtures that only add up to too much are a note', () => {
		const warnings = checkBreaker({
			breaker: breaker(20, 'SINGLE_POLE', [
				['Toaster', 1400],
				['Kettle', 1500],
				['Dishwasher'],
			]),
			panelAmperage: 200,
		})
		expect(warnings).toEqual([
			expect.objectContaining({
				level: 'note',
				title: 'Could trip if everything runs at once',
			}),
		])
	})

	test('lights on a breaker over 20A', () => {
		expect(titles(breaker(30, 'SINGLE_POLE', [['Porch light']]))).toEqual([
			'Lighting on a 30A breaker',
		])
		expect(titles(breaker(20, 'SINGLE_POLE', [['Porch light']]))).toEqual([])
	})

	test('typical sizes never cause a warning', () => {
		expect(titles(breaker(15, 'DOUBLE_POLE', [['Range']]))).toEqual([])
	})
})

test.each([
	['Dryer', 'DOUBLE_POLE', 6000],
	['Dryer outlet', 'DOUBLE_POLE', 6000],
	['Dryer', 'SINGLE_POLE', null],
	['Gas dryer', 'DOUBLE_POLE', null],
	['Hair dryer', 'DOUBLE_POLE', null],
	['Range hood', 'DOUBLE_POLE', null],
	['Dishwasher', 'SINGLE_POLE', 2400],
	['Washer', 'SINGLE_POLE', 500],
	['Fridge light', 'SINGLE_POLE', null],
	['EV charger', 'DOUBLE_POLE', null],
	['Heat pump', 'DOUBLE_POLE', null],
	['Outlets', 'SINGLE_POLE', null],
])('the typical size of “%s” on a %s breaker is %s', (name, type, watts) => {
	expect(typicalWatts(name, type)).toBe(watts)
})

describe('estimateLoad', () => {
	const garage = { id: 'garage', label: 'Garage' }

	test('a home’s main panel uses floor area and allows for demand', () => {
		const main = panel(
			'main',
			200,
			[
				breaker(30, 'DOUBLE_POLE', [['Water heater', 4500]]),
				breaker(40, 'DOUBLE_POLE', [['Air conditioner', 4800]]),
				breaker(20, 'SINGLE_POLE', [
					['Dishwasher'],
					['Hall light'],
					['Outlets'],
					['Sump pump'],
				]),
				breaker(100, 'SUBPANEL_FEEDER', [], garage),
			],
			2000,
		)
		const sub = panel('garage', 100, [
			breaker(50, 'DOUBLE_POLE', [['EV charger', 8000]]),
		])
		// 6,000 + 4,500 + 4,500 + 2,400 + 8,000 × 1.25 = 27,400
		// 10,000 + 40% of 17,400 = 16,960, plus cooling 4,800 = 21,760 W
		expect(
			estimateLoad(
				'main',
				[main, sub],
				[{ name: 'Freezer' }, { name: 'Porch light' }],
			),
		).toEqual({
			method: 'home',
			amps: 91,
			limitAmps: 200,
			limitedBy: 'panel',
			enteredCount: 3,
			typical: [{ name: 'Dishwasher', watts: 2400 }],
			hvac: ['Air conditioner'],
			missing: ['Sump pump'],
			unmapped: ['Freezer'],
			needsFloorArea: false,
		})
	})

	test('a small home is counted in full', () => {
		// 1,500 + 4,500 W is under the 10,000 W counted in full
		expect(estimateLoad('main', [panel('main', 100, [], 500)])).toMatchObject({
			amps: 25,
		})
	})

	test('a subpanel adds up what is on it, against the smaller of its feeder and rating', () => {
		const main = panel('main', 200, [
			breaker(60, 'SUBPANEL_FEEDER', [], garage),
		])
		const sub = panel(
			'garage',
			100,
			[
				breaker(50, 'DOUBLE_POLE', [['EV charger', 9600]]),
				breaker(20, 'SINGLE_POLE', [['Outlets']]),
			],
			// Ignored: the floor-area method is for a whole home
			2000,
		)
		expect(estimateLoad('garage', [main, sub])).toMatchObject({
			method: 'connected',
			amps: 40,
			limitAmps: 60,
			limitedBy: 'feeder',
			missing: ['Outlets'],
			needsFloorArea: false,
		})
	})

	test('nothing to go on gives no estimate', () => {
		const main = panel('main', 200, [breaker(20, 'SINGLE_POLE', [['Outlets']])])
		expect(estimateLoad('main', [main])).toBeNull()
	})
})
