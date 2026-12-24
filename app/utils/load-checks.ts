/**
 * Size warnings and load estimates. Pure functions, shared by the panel page
 * and the MCP endpoint. Nothing here ever blocks a save: the checks only point
 * out what is worth a second look.
 *
 * The rules follow the 2023 National Electrical Code (NEC, NFPA 70), as
 * explained in the articles linked from docs/load-checks.md. Section numbers
 * are quoted so each rule can be looked up.
 */
import { breakerSlotName, isTwoPole } from './breaker-rules.ts'

export interface LoadFixture {
	name: string
	watts: number | null
}

export interface LoadBreaker {
	id: string
	position: number
	positionEnd: number | null
	subPosition: string
	type: string
	amperage: number
	label: string | null
	/** The panel this breaker feeds, if any */
	subpanel: { id: string; label: string } | null
	fixtures: readonly LoadFixture[]
}

export interface LoadPanel {
	id: string
	label: string
	panelAmperage: number
	floorArea: number | null
	breakers: readonly LoadBreaker[]
}

/** What a fixture is, going by its name. */
type FixtureKind =
	| 'light'
	| 'outlet'
	| 'hvac'
	| 'ev'
	| 'range'
	| 'dryer'
	| 'tankWaterHeater'
	| 'other'

/** The first pattern that matches decides, so the order matters. */
const KINDS: ReadonlyArray<readonly [FixtureKind, RegExp]> = [
	['light', /\b(lights?|lighting|lamps?|chandelier|sconces?)\b/i],
	['ev', /\b(ev|evse|car charger|tesla|wall connector)\b/i],
	['tankWaterHeater', /\b(water heater|hot water tank)\b/i],
	[
		'hvac',
		/\b(a\/?c|air con\w*|heat pump|heat strips?|furnace|air handler|condenser|mini[ -]?split|baseboards?|heaters?|heating|hvac|boiler)\b/i,
	],
	['range', /\b(range|stove)\b(?! hood)/i],
	['dryer', /(?<!hair )\bdryer\b/i],
	['outlet', /\b(outlets?|receptacles?|plugs?|sockets?)\b/i],
]

function fixtureKind(name: string): FixtureKind {
	// These run on demand rather than for hours, unlike a tank
	if (/\b(tankless|instant|on[ -]demand)\b/i.test(name)) return 'other'
	return KINDS.find(([, pattern]) => pattern.test(name))?.[0] ?? 'other'
}

/**
 * Figures for appliances whose size varies little, used in load estimates (and
 * never in warnings) until the real one is entered. They are the top of the
 * published ranges; see docs/load-checks.md. Heating, cooling and EV chargers
 * are left out on purpose: they are the biggest loads and vary too much.
 */
const TYPICAL_WATTS: ReadonlyArray<readonly [RegExp, number]> = [
	[/\bdishwasher\b/i, 2400],
	[/\b(disposal|disposer)\b/i, 500],
	[/\bmicrowave\b/i, 1100],
	[/\b(refrigerator|fridge)\b/i, 725],
	[/\b(washer|washing machine)\b(?!.*\bdryer\b)/i, 500],
	[/\bgarage door\b/i, 500],
	[/\bdehumidifier\b/i, 785],
	[/\bwell pump\b/i, 1100],
]
const TYPICAL_240V_WATTS: Partial<Record<FixtureKind, number>> = {
	range: 14000,
	dryer: 6000,
	tankWaterHeater: 5500,
}

/** A guess at a fixture's watts from its name, or null when there is none. */
export function typicalWatts(name: string, breakerType: string) {
	const kind = fixtureKind(name)
	if (kind === 'light' || kind === 'hvac' || kind === 'ev') return null
	if (/\bgas\b/i.test(name)) return null
	const at240V = TYPICAL_240V_WATTS[kind]
	// On a single pole this must be the gas kind, which uses little power
	if (at240V) return isTwoPole(breakerType) ? at240V : null
	return TYPICAL_WATTS.find(([pattern]) => pattern.test(name))?.[1] ?? null
}

/** Homes in North America: 120 V on one pole, 240 V across two. */
export function breakerVolts(type: string) {
	return isTwoPole(type) ? 240 : 120
}

export interface BreakerWarning {
	/**
	 * `warning` when the sizes don't fit together, `note` when they only matter
	 * if everything is on at once.
	 */
	level: 'warning' | 'note'
	title: string
	detail: string
	/** NEC section the check is based on */
	reference?: string
}

const WIRE_ADVICE =
	'Don’t just fit a bigger breaker: the wire has to be sized for it too.'

/** 23.44 → "23.4", 50 → "50" */
function formatAmps(amps: number) {
	return String(Math.round(amps * 10) / 10)
}

function formatWatts(watts: number) {
	return `${watts.toLocaleString('en-US')} W`
}

/**
 * What a fixture counts as when sizing its own circuit. One household range
 * may be counted below its rating, because its burners and oven are never all
 * at full power: 8 kW up to 12 kW, then 5% more for each further kW
 * (NEC Table 220.55, column C and note 1).
 */
function circuitWatts({ name, watts }: { name: string; watts: number }) {
	if (fixtureKind(name) !== 'range' || watts <= 8000) return watts
	const over = Math.max(0, Math.round(watts / 1000 - 12))
	return 8000 * (1 + 0.05 * over)
}

/**
 * Checks one breaker against its panel, the panel it feeds and what it powers.
 * Only uses watts that were entered, never typical figures.
 */
export function checkBreaker({
	breaker,
	panelAmperage,
	subpanelAmperage,
}: {
	breaker: Pick<LoadBreaker, 'type' | 'amperage' | 'subpanel' | 'fixtures'>
	/** Rating of the panel the breaker is in */
	panelAmperage: number
	/** Rating of the panel it feeds, if any */
	subpanelAmperage?: number | null
}): BreakerWarning[] {
	const { amperage, type, subpanel } = breaker
	const warnings: BreakerWarning[] = []

	if (subpanel && subpanelAmperage && amperage > subpanelAmperage) {
		warnings.push({
			level: 'warning',
			title: `${amperage}A feeder on a ${subpanelAmperage}A panel`,
			detail: `This breaker would let more current through than ${subpanel.label} is rated for. That is only right if ${subpanel.label} has its own main breaker of ${subpanelAmperage}A or less.`,
			reference: 'NEC 408.36',
		})
	}

	if (amperage > panelAmperage) {
		warnings.push({
			level: 'warning',
			title: `${amperage}A breaker in a ${panelAmperage}A panel`,
			detail:
				'A breaker is rarely bigger than the panel it is in. Check that both sizes are entered correctly.',
		})
	}

	const volts = breakerVolts(type)
	const capacity = amperage * volts
	const rated = breaker.fixtures.flatMap(({ name, watts }) =>
		watts ? [{ name, watts, counted: circuitWatts({ name, watts }) }] : [],
	)
	let oneIsTooBig = false
	for (const { name, watts, counted } of rated) {
		const kind = fixtureKind(name)
		if (counted > capacity) {
			oneIsTooBig = true
			warnings.push({
				level: 'warning',
				title: `${name} needs more than ${amperage}A`,
				detail: `${formatWatts(watts)} at ${volts} V is ${formatAmps(watts / volts)}A. Check the watts and the breaker size. ${WIRE_ADVICE}`,
				reference: 'NEC 210.23',
			})
		} else if (
			(kind === 'ev' || kind === 'tankWaterHeater') &&
			counted * 1.25 > capacity
		) {
			oneIsTooBig = true
			warnings.push({
				level: 'warning',
				title: `${amperage}A is small for ${name}`,
				detail: `It draws ${formatAmps(watts / volts)}A for hours at a time, so its circuit should be sized at 125% of that: at least ${formatAmps((watts * 1.25) / volts)}A. ${WIRE_ADVICE}`,
				reference: kind === 'ev' ? 'NEC 625.42' : 'NEC 422.13',
			})
		}
	}

	const total = rated.reduce((sum, { counted }) => sum + counted, 0)
	if (!oneIsTooBig && total > capacity) {
		warnings.push({
			level: 'note',
			title: `Could trip if everything runs at once`,
			detail: `Together they draw about ${formatAmps(total / volts)}A on a ${amperage}A breaker.`,
		})
	}

	const light = breaker.fixtures.find(
		({ name }) => fixtureKind(name) === 'light',
	)
	if (light && amperage > 20) {
		warnings.push({
			level: 'warning',
			title: `Lighting on a ${amperage}A breaker`,
			detail: `Lights in a home go on 15A or 20A circuits, and “${light.name}” is on this one. Check the breaker size, and that the light is really on this circuit.`,
			reference: 'NEC 210.23',
		})
	}

	return warnings
}

export interface LoadEstimate {
	/**
	 * - `home`: the NEC 220.82 method for a whole home, which allows for loads
	 *   not all running at once
	 * - `connected`: every known load added up, as if all were on
	 */
	method: 'home' | 'connected'
	amps: number
	/** What the load is compared with */
	limitAmps: number
	limitedBy: 'panel' | 'feeder'
	/** How many fixtures' watts were entered */
	enteredCount: number
	/** Fixtures counted at a typical figure */
	typical: Array<{ name: string; watts: number }>
	/** Heating and cooling, which the `home` method counts in full */
	hvac: string[]
	/** Fixtures not counted, because nothing says how much they use */
	missing: string[]
	/** Fixtures not counted, because no breaker is recorded for them */
	unmapped: string[]
	/** Entering the home's floor area would allow the `home` method */
	needsFloorArea: boolean
}

/** The `home` method is for services and feeders of at least this many amps. */
const HOME_METHOD_MIN_AMPS = 100
/** Two 20A kitchen circuits and a laundry circuit, 1,500 VA each. */
const SMALL_APPLIANCE_WATTS = 3 * 1500
const WATTS_PER_SQUARE_FOOT = 3
const HOME_FULL_DEMAND_WATTS = 10_000

/**
 * Estimates the load on a panel, including the panels it feeds. `panels` holds
 * every panel the owner has, and `unmapped` the fixtures on no breaker yet,
 * which could be on any of them. Null when there is nothing to go on.
 */
export function estimateLoad(
	panelId: string,
	panels: readonly LoadPanel[],
	unmapped: ReadonlyArray<{ name: string }> = [],
): LoadEstimate | null {
	const panel = panels.find((p) => p.id === panelId)
	if (!panel) return null
	const feeder = panels
		.flatMap((p) => p.breakers)
		.find((breaker) => breaker.subpanel?.id === panelId)

	const byId = new Map(panels.map((p) => [p.id, p]))
	const seen = new Set<string>()
	const loads: Array<LoadFixture & { breakerType: string }> = []
	const collect = (current: LoadPanel) => {
		if (seen.has(current.id)) return
		seen.add(current.id)
		for (const breaker of current.breakers) {
			for (const { name, watts } of breaker.fixtures) {
				loads.push({ name, watts, breakerType: breaker.type })
			}
			const subpanel = breaker.subpanel && byId.get(breaker.subpanel.id)
			if (subpanel) collect(subpanel)
		}
	}
	collect(panel)

	const canUseHomeMethod =
		!feeder && panel.panelAmperage >= HOME_METHOD_MIN_AMPS
	const floorArea = canUseHomeMethod ? panel.floorArea : null

	const typical: LoadEstimate['typical'] = []
	const hvac: string[] = []
	const missing: string[] = []
	let enteredCount = 0
	let hvacWatts = 0
	let otherWatts = 0
	for (const { name, watts: entered, breakerType } of loads) {
		const kind = fixtureKind(name)
		const watts = entered || typicalWatts(name, breakerType)
		if (!watts) {
			// The floor area already allows for lights and general outlets
			if (!floorArea || (kind !== 'light' && kind !== 'outlet')) {
				missing.push(name)
			}
			continue
		}
		if (entered) enteredCount++
		else typical.push({ name, watts })
		if (kind === 'hvac') {
			hvac.push(name)
			hvacWatts += watts
		} else {
			// Chargers run for hours, so they count at 125% (NEC 625.42)
			otherWatts += floorArea && kind === 'ev' ? watts * 1.25 : watts
		}
	}
	if (!floorArea && enteredCount + typical.length === 0) return null

	let watts = hvacWatts + otherWatts
	if (floorArea) {
		const general =
			floorArea * WATTS_PER_SQUARE_FOOT + SMALL_APPLIANCE_WATTS + otherWatts
		watts =
			Math.min(general, HOME_FULL_DEMAND_WATTS) +
			0.4 * Math.max(0, general - HOME_FULL_DEMAND_WATTS) +
			hvacWatts
	}
	const limitedByFeeder = !!feeder && feeder.amperage < panel.panelAmperage
	return {
		method: floorArea ? 'home' : 'connected',
		amps: Math.round(watts / 240),
		limitAmps: limitedByFeeder ? feeder.amperage : panel.panelAmperage,
		limitedBy: limitedByFeeder ? 'feeder' : 'panel',
		enteredCount,
		typical,
		hvac,
		missing,
		unmapped: unmapped
			.map(({ name }) => name)
			.filter((name) => {
				const kind = fixtureKind(name)
				return !floorArea || (kind !== 'light' && kind !== 'outlet')
			}),
		needsFloorArea: canUseHomeMethod && !floorArea,
	}
}

/** Every warning in a panel, with the breaker each one is about. */
export function checkPanel(panel: LoadPanel, panels: readonly LoadPanel[]) {
	return panel.breakers.flatMap((breaker) =>
		checkBreaker({
			breaker,
			panelAmperage: panel.panelAmperage,
			subpanelAmperage: panels.find((p) => p.id === breaker.subpanel?.id)
				?.panelAmperage,
		}).map((warning) => ({
			...warning,
			breakerId: breaker.id,
			slot: breakerSlotName(breaker),
		})),
	)
}
export type PanelWarning = ReturnType<typeof checkPanel>[number]
