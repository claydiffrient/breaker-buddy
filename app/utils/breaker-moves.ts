/**
 * Works out what happens when a breaker is moved to another slot: where it
 * lands, and where the breakers already there go. Pure functions, shared by
 * the panel page (to preview a move) and the server (to make one).
 */
import {
	breakerSlotName,
	checkPlacement,
	isTandem,
	isTwoPole,
	occupiedSlots,
	secondPoleSlot,
} from './breaker-rules.ts'

export interface MovableBreaker {
	id: string
	type: string
	position: number
	positionEnd: number | null
	subPosition: string
	label?: string | null
}

/** Where one breaker goes. */
export interface Placement {
	id: string
	position: number
	positionEnd: number | null
	subPosition: string
}

export type MovePlan<B extends MovableBreaker = MovableBreaker> =
	| {
			ok: true
			/** The breaker that was moved, as it was before */
			breaker: B
			/** Its new place */
			to: Placement
			/** Breakers that make room for it, as they were before */
			displaced: B[]
			/** Every breaker that changes place, including the moved one */
			placements: Placement[]
	  }
	| { ok: false; reason: string }

/** What moves as one: a breaker, or both halves of a tandem. */
interface Unit<B> {
	breakers: B[]
	position: number
	slots: number[]
	twoPole: boolean
}

interface PanelSlots<B> {
	breakers: readonly B[]
	breakerCount: number
	layout: string
}

/**
 * Plans moving a breaker to a slot.
 *
 * - An empty slot takes the breaker; a filled one swaps with it.
 * - Both halves of a tandem are one physical breaker, so they move together.
 *   Moving a half to the other half of its own slot swaps the two.
 * - A 2-pole breaker needs two slots, so it can displace two breakers. Moving
 *   a smaller breaker onto a 2-pole one makes the 2-pole take its place.
 */
export function planMove<B extends MovableBreaker>(
	panel: PanelSlots<B>,
	breakerId: string,
	target: { position: number; subPosition?: string },
): MovePlan<B> {
	const breaker = panel.breakers.find((b) => b.id === breakerId)
	if (!breaker) return refuse('Breaker not found')
	if (target.position < 1 || target.position > panel.breakerCount) {
		return refuse('That slot is outside this panel')
	}

	if (isTandem(breaker.type) && target.position === breaker.position) {
		return planHalfSwap(panel, breaker, target.subPosition ?? '')
	}

	const units = toUnits(panel.breakers)
	const unit = units.find((u) => u.breakers.includes(breaker))!
	const twoPoleThere = units.find(
		(u) => u !== unit && u.twoPole && u.slots.includes(target.position),
	)

	if (twoPoleThere && !unit.twoPole) {
		// The 2-pole takes this breaker's slot and one beside it. Of the two ways
		// to do that, use the one that moves fewer other breakers.
		const step = secondPoleSlot(0, panel.layout)
		const plans = [unit.position, unit.position - step].map((start) =>
			arrange(panel, units, twoPoleThere, start),
		)
		const [best] = plans
			.filter((plan) => plan.ok)
			.sort((a, b) => a.placements.length - b.placements.length)
		return best
			? finishPlan(panel, breaker, best.placements)
			: refuse(`There’s no room to move ${breakerNames(twoPoleThere.breakers)}`)
	}

	const start = twoPoleThere?.position ?? target.position
	if (start === breaker.position) {
		return refuse('The breaker is already in that slot')
	}
	const plan = arrange(panel, units, unit, start)
	return plan.ok ? finishPlan(panel, breaker, plan.placements) : plan
}

/** The breakers with some of them put in new places, in slot order. */
export function applyPlacements<B extends MovableBreaker>(
	breakers: readonly B[],
	placements: readonly Placement[],
): B[] {
	const byId = new Map(placements.map((p) => [p.id, p]))
	return breakers
		.map((breaker) => ({ ...breaker, ...byId.get(breaker.id) }))
		.sort(
			(a, b) =>
				a.position - b.position || a.subPosition.localeCompare(b.subPosition),
		)
}

/** Checks every moved breaker against the panel as it would be afterwards. */
export function checkPlacements(
	{ breakers, breakerCount }: Omit<PanelSlots<MovableBreaker>, 'layout'>,
	placements: readonly Placement[],
): string | null {
	const others = applyPlacements(breakers, placements)
	for (const { id } of placements) {
		const breaker = others.find((b) => b.id === id)
		if (!breaker) return 'Breaker not found'
		const error = checkPlacement({ breaker, others, breakerCount })
		if (error) return error
	}
	return null
}

/** "Swap with Dryer", "Move to slot 7", or why the move can't be made. */
export function describePlan(plan: MovePlan) {
	if (!plan.ok) return plan.reason
	return plan.displaced.length > 0
		? `Swap with ${breakerNames(plan.displaced)}`
		: `Move to ${slotName(plan.to)}`
}

/** Breakers by label, or by slot if they have none: "Dryer and slot 5". */
export function breakerNames(breakers: readonly MovableBreaker[]) {
	return new Intl.ListFormat('en').format(
		breakers.map((b) => b.label || slotName(b)),
	)
}

export function slotName(place: Parameters<typeof breakerSlotName>[0]) {
	return breakerSlotName(place).replace('Slot', 'slot')
}

function refuse(reason: string) {
	return { ok: false as const, reason }
}

function placementOf({ id, position, positionEnd, subPosition }: Placement) {
	return { id, position, positionEnd, subPosition }
}

function planHalfSwap<B extends MovableBreaker>(
	panel: PanelSlots<B>,
	breaker: B,
	half: string,
): MovePlan<B> {
	if (!half || half === breaker.subPosition) {
		return refuse('The breaker is already in that slot')
	}
	const partner = panel.breakers.find(
		(b) =>
			b.id !== breaker.id &&
			b.position === breaker.position &&
			b.subPosition === half,
	)
	return finishPlan(panel, breaker, [
		{ ...placementOf(breaker), subPosition: half },
		...(partner
			? [{ ...placementOf(partner), subPosition: breaker.subPosition }]
			: []),
	])
}

function toUnits<B extends MovableBreaker>(breakers: readonly B[]) {
	const units: Unit<B>[] = []
	for (const breaker of breakers) {
		const partner = units.find(
			(u) =>
				u.position === breaker.position &&
				isTandem(breaker.type) &&
				isTandem(u.breakers[0]!.type),
		)
		if (partner) partner.breakers.push(breaker)
		else {
			units.push({
				breakers: [breaker],
				position: breaker.position,
				slots: occupiedSlots(breaker),
				twoPole: isTwoPole(breaker.type),
			})
		}
	}
	return units.sort((a, b) => a.position - b.position)
}

/**
 * Puts one unit at a slot, and whatever was there in the slots it leaves. A
 * displaced 2-pole can also reach into an empty slot.
 */
function arrange<B extends MovableBreaker>(
	{ breakerCount, layout }: PanelSlots<B>,
	units: readonly Unit<B>[],
	unit: Unit<B>,
	start: number,
): { ok: true; placements: Placement[] } | { ok: false; reason: string } {
	const slotsFrom = (first: number, { twoPole }: Unit<B>) =>
		twoPole ? [first, secondPoleSlot(first, layout)] : [first]
	const inPanel = (slot: number) => slot >= 1 && slot <= breakerCount

	const slots = slotsFrom(start, unit)
	if (!slots.every(inPanel)) {
		return refuse('A 2-pole breaker needs two slots, so it doesn’t fit there')
	}

	const others = units.filter((u) => u !== unit)
	const isDisplaced = (u: Unit<B>) => u.slots.some((s) => slots.includes(s))
	const vacated = unit.slots
		.filter((slot) => !slots.includes(slot))
		.sort((a, b) => a - b)
	const taken = new Set([
		...slots,
		...others.filter((u) => !isDisplaced(u)).flatMap((u) => u.slots),
	])

	const placements = placeUnit(unit, slots)
	for (const displaced of others.filter(isDisplaced)) {
		const place = vacated
			.map((slot) => slotsFrom(slot, displaced))
			.find((option) => option.every((s) => inPanel(s) && !taken.has(s)))
		if (!place) {
			return refuse(
				`There’s no room to move ${breakerNames(displaced.breakers)}`,
			)
		}
		for (const slot of place) taken.add(slot)
		placements.push(...placeUnit(displaced, place))
	}
	return { ok: true, placements }
}

function placeUnit(
	unit: Unit<MovableBreaker>,
	[position, positionEnd]: number[],
): Placement[] {
	return unit.breakers.map((breaker) => ({
		id: breaker.id,
		position: position!,
		positionEnd: positionEnd ?? null,
		subPosition: breaker.subPosition,
	}))
}

function finishPlan<B extends MovableBreaker>(
	panel: PanelSlots<B>,
	breaker: B,
	placements: Placement[],
): MovePlan<B> {
	const error = checkPlacements(panel, placements)
	if (error) return refuse(error)
	const to = placements.find((p) => p.id === breaker.id)!
	const changed = panel.breakers.filter((b) =>
		placements.some((p) => p.id === b.id),
	)
	return {
		ok: true,
		breaker,
		to,
		displaced: changed.filter(
			(b) =>
				b.id !== breaker.id &&
				// The other half of a tandem comes along; it isn't in the way
				(b.position !== breaker.position || to.position === breaker.position),
		),
		placements,
	}
}
