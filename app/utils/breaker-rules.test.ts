import { describe, expect, test } from 'vite-plus/test'
import {
	breakerProtection,
	checkFeeder,
	checkFixtureBreaker,
	checkPanelDelete,
	checkPlacement,
	occupiedSlots,
	secondPoleSlot,
	type BreakerPlacement,
} from './breaker-rules.ts'

function single(position: number, id = `s${position}`): BreakerPlacement {
	return {
		id,
		type: 'SINGLE_POLE',
		position,
		positionEnd: null,
		subPosition: '',
	}
}

function doublePole(position: number, id = `d${position}`): BreakerPlacement {
	return {
		id,
		type: 'DOUBLE_POLE',
		position,
		positionEnd: secondPoleSlot(position, 'Odd | Even'),
		subPosition: '',
	}
}

function tandem(
	position: number,
	subPosition: 'A' | 'B',
	type = 'TANDEM_VERTICAL',
): BreakerPlacement {
	return {
		id: `t${position}${subPosition}`,
		type,
		position,
		positionEnd: null,
		subPosition,
	}
}

describe('checkPlacement', () => {
	test('a 2-pole breaker takes the next slot in a Sequential panel, and not the last slot', () => {
		const at = (position: number): BreakerPlacement => ({
			type: 'DOUBLE_POLE',
			position,
			positionEnd: secondPoleSlot(position, 'Sequential'),
			subPosition: '',
		})
		expect(occupiedSlots(at(5))).toEqual([5, 6])
		expect(
			checkPlacement({ breaker: at(5), others: [], breakerCount: 6 }),
		).toBeNull()
		expect(
			checkPlacement({ breaker: at(6), others: [], breakerCount: 6 }),
		).toBe('Breaker is outside this panel')
	})

	test('a 2-pole breaker covers the slot below it in an Odd | Even panel', () => {
		expect(occupiedSlots(doublePole(1))).toEqual([1, 3])
	})

	test('blocks a breaker on the second slot of a double pole', () => {
		expect(
			checkPlacement({
				breaker: single(3, 'new'),
				others: [doublePole(1)],
				breakerCount: 20,
			}),
		).toBe('Slot 3 is already taken by the breaker in slot 1')
	})

	test('blocks a double pole whose second slot is taken', () => {
		expect(
			checkPlacement({
				breaker: doublePole(1, 'new'),
				others: [single(3)],
				breakerCount: 20,
			}),
		).toBe('Slot 3 is already taken by the breaker in slot 3')
	})

	test('blocks a double pole that runs past the last slot', () => {
		expect(
			checkPlacement({
				breaker: doublePole(19, 'new'),
				others: [],
				breakerCount: 20,
			}),
		).toBe('Breaker is outside this panel')
	})

	test('allows the A and B halves of one tandem in a slot', () => {
		expect(
			checkPlacement({
				breaker: tandem(5, 'B'),
				others: [tandem(5, 'A')],
				breakerCount: 20,
			}),
		).toBeNull()
	})

	test('blocks a second A half, a mixed tandem, and a tandem beside a single pole', () => {
		expect(
			checkPlacement({
				breaker: { ...tandem(5, 'A'), id: 'new' },
				others: [tandem(5, 'A')],
				breakerCount: 20,
			}),
		).toBe('There is already a breaker in slot 5A')
		expect(
			checkPlacement({
				breaker: tandem(5, 'B', 'TANDEM_HORIZONTAL'),
				others: [tandem(5, 'A')],
				breakerCount: 20,
			}),
		).toBe('Slot 5 holds a different kind of tandem')
		expect(
			checkPlacement({
				breaker: tandem(5, 'A'),
				others: [single(5)],
				breakerCount: 20,
			}),
		).toBe('Slot 5 is already taken by the breaker in slot 5')
	})

	test('skips the breaker being updated', () => {
		expect(
			checkPlacement({
				breaker: { ...doublePole(1), id: 's1' },
				others: [single(1)],
				breakerCount: 20,
			}),
		).toBeNull()
	})

	test('checks the shape of each type', () => {
		const check = (breaker: BreakerPlacement) =>
			checkPlacement({ breaker, others: [], breakerCount: 20 })
		expect(check({ ...single(1), type: 'STANDARD' })).toBe(
			'Choose a breaker type',
		)
		expect(check({ ...tandem(1, 'A'), subPosition: '' })).toBe(
			'Choose which half of the tandem (A or B)',
		)
		expect(check({ ...single(1), subPosition: 'A' })).toBe(
			'Only tandem breakers have an A or B half',
		)
		expect(check({ ...doublePole(1), positionEnd: null })).toBe(
			'A 2-pole breaker needs a second slot',
		)
		expect(check({ ...single(1), positionEnd: 3 })).toBe(
			'Only 2-pole breakers take a second slot',
		)
	})
})

describe('checkFeeder', () => {
	const owned = new Set(['main', 'garage', 'shed'])
	const base = {
		type: 'SUBPANEL_FEEDER',
		panelId: 'main',
		subpanelId: 'garage',
		ownedPanelIds: owned,
		feeds: new Map<string, string>(),
	}

	test('accepts a feeder to another of the owner’s panels', () => {
		expect(checkFeeder(base)).toBeNull()
	})

	test('requires a subpanel the owner has, other than this panel', () => {
		expect(checkFeeder({ ...base, subpanelId: null })).toBe(
			'Choose the panel this breaker feeds',
		)
		expect(checkFeeder({ ...base, subpanelId: 'someone-elses' })).toBe(
			'Choose one of your panels',
		)
		expect(checkFeeder({ ...base, subpanelId: 'main' })).toBe(
			'A panel can’t feed itself',
		)
	})

	test('refuses a panel another breaker already feeds, unless it is this one', () => {
		expect(checkFeeder({ ...base, feederIdForSubpanel: 'other' })).toBe(
			'That panel is already fed by another breaker',
		)
		expect(
			checkFeeder({ ...base, feederIdForSubpanel: 'me', breakerId: 'me' }),
		).toBeNull()
	})

	test('refuses a loop through other panels', () => {
		// main feeds garage, garage feeds shed; shed can't feed main
		const feeds = new Map([
			['garage', 'main'],
			['shed', 'garage'],
		])
		expect(
			checkFeeder({ ...base, panelId: 'shed', subpanelId: 'main', feeds }),
		).toBe('That panel already feeds this one, so it can’t be its subpanel')
	})

	test('only feeders link a panel, and feeders carry no fixtures', () => {
		expect(checkFeeder({ ...base, type: 'SINGLE_POLE' })).toBe(
			'Only subpanel feeders connect to a panel',
		)
		expect(
			checkFeeder({ ...base, type: 'SINGLE_POLE', subpanelId: null }),
		).toBeNull()
		expect(checkFeeder({ ...base, fixtureCount: 2 })).toBe(
			'Remove this breaker’s fixtures before making it a feeder',
		)
		expect(checkFixtureBreaker('SUBPANEL_FEEDER')).toBe(
			'Fixtures can’t go on a subpanel feeder',
		)
		expect(checkFixtureBreaker('TANDEM_VERTICAL')).toBeNull()
	})
})

describe('checkPanelDelete', () => {
	test('refuses while the panel has breakers or is fed by a feeder', () => {
		expect(checkPanelDelete({ breakerCount: 1, fedByFeeder: false })).toBe(
			'Remove this panel’s 1 breaker first',
		)
		expect(checkPanelDelete({ breakerCount: 0, fedByFeeder: true })).toBe(
			'Disconnect the feeder breaker that supplies this panel first',
		)
		expect(checkPanelDelete({ breakerCount: 0, fedByFeeder: false })).toBeNull()
	})
})

describe('breakerProtection', () => {
	test('names GFCI, AFCI and dual-function breakers', () => {
		expect(breakerProtection({ gfci: false, afci: false })).toBeNull()
		expect(breakerProtection({ gfci: true, afci: false })?.short).toBe('GFCI')
		expect(breakerProtection({ gfci: false, afci: true })?.short).toBe('AFCI')
		expect(breakerProtection({ gfci: true, afci: true })).toEqual({
			short: 'GFCI + AFCI',
			long: 'Dual function (GFCI + AFCI)',
		})
	})
})
