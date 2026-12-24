/**
 * Placement rules for breakers that the database schema can't express on its
 * own. Pure functions, shared by the route actions and the breakers.local
 * importer. Each check returns an error message, or null when the input is
 * valid.
 */

export const BREAKER_TYPES = [
	'SINGLE_POLE',
	'DOUBLE_POLE',
	'TANDEM_HORIZONTAL',
	'TANDEM_VERTICAL',
	'SUBPANEL_FEEDER',
] as const
export type BreakerType = (typeof BREAKER_TYPES)[number]

export const BREAKER_TYPE_LABELS: Record<BreakerType, string> = {
	SINGLE_POLE: 'Single pole',
	DOUBLE_POLE: 'Double pole',
	TANDEM_HORIZONTAL: 'Tandem (side by side)',
	TANDEM_VERTICAL: 'Tandem (stacked)',
	SUBPANEL_FEEDER: 'Subpanel feeder',
}

export const SUB_POSITIONS = ['', 'A', 'B'] as const
export type SubPosition = (typeof SUB_POSITIONS)[number]

export function isBreakerType(value: string): value is BreakerType {
	return (BREAKER_TYPES as readonly string[]).includes(value)
}

export function isTandem(type: string) {
	return type === 'TANDEM_HORIZONTAL' || type === 'TANDEM_VERTICAL'
}

/**
 * Whether a breaker supplies anything. One with fixtures or a subpanel does,
 * whatever its own `isOccupied` flag says; the flag decides for the rest.
 */
export function isInUse(breaker: {
	isOccupied: boolean
	subpanel?: object | null
	fixtures?: readonly unknown[]
}) {
	return breaker.isOccupied || !!breaker.subpanel || !!breaker.fixtures?.length
}

/** Types that take two slots (two poles). */
export function isTwoPole(type: string) {
	return type === 'DOUBLE_POLE' || type === 'SUBPANEL_FEEDER'
}

/**
 * The second slot of a new 2-pole breaker, which depends on how the panel
 * numbers its slots:
 * - "Odd | Even": odd slots run down the left and even slots down the right,
 *   so the slot directly below N is N + 2.
 * - "Sequential": slots run 1..N in one line, so the next slot is N + 1.
 *
 * A 2-pole breaker in the panel's last slot gets a second slot past the end,
 * which `checkPlacement` rejects.
 */
export function secondPoleSlot(position: number, layout: string) {
	return layout === 'Sequential' ? position + 1 : position + 2
}

/** Columns (or lines) of slots a layout has, stored as the panel's `rows`. */
export function layoutRows(layout: string) {
	return layout === 'Sequential' ? 1 : 2
}

/**
 * A panel's layout can't change while it has 2-pole breakers: their stored
 * second slots follow the old numbering, and moving them could collide with
 * other breakers.
 */
export function checkLayoutChange({
	currentLayout,
	newLayout,
	hasTwoPoleBreaker,
}: {
	currentLayout: string
	newLayout: string
	hasTwoPoleBreaker: boolean
}): string | null {
	if (currentLayout === newLayout || !hasTwoPoleBreaker) return null
	return 'Remove this panel’s 2-pole breakers before changing its layout'
}

export interface BreakerPlacement {
	id?: string
	type: string
	position: number
	positionEnd: number | null
	subPosition: string
}

/** Every slot a breaker covers. */
export function occupiedSlots(breaker: BreakerPlacement) {
	return breaker.positionEnd != null && breaker.positionEnd !== breaker.position
		? [breaker.position, breaker.positionEnd]
		: [breaker.position]
}

function describe(breaker: BreakerPlacement) {
	return isTandem(breaker.type)
		? `slot ${breaker.position}${breaker.subPosition}`
		: `slot ${breaker.position}`
}

/**
 * Checks a breaker's own shape and that it fits in the panel beside the
 * others. `others` may include the breaker itself (matched by id); it is
 * skipped.
 */
export function checkPlacement({
	breaker,
	others,
	breakerCount,
}: {
	breaker: BreakerPlacement
	others: readonly BreakerPlacement[]
	breakerCount: number
}): string | null {
	if (!isBreakerType(breaker.type)) return 'Choose a breaker type'

	if (isTandem(breaker.type)) {
		if (breaker.subPosition !== 'A' && breaker.subPosition !== 'B') {
			return 'Choose which half of the tandem (A or B)'
		}
	} else if (breaker.subPosition !== '') {
		return 'Only tandem breakers have an A or B half'
	}

	if (isTwoPole(breaker.type)) {
		if (
			breaker.positionEnd == null ||
			breaker.positionEnd === breaker.position
		) {
			return 'A 2-pole breaker needs a second slot'
		}
	} else if (breaker.positionEnd != null) {
		return 'Only 2-pole breakers take a second slot'
	}

	const slots = occupiedSlots(breaker)
	if (slots.some((slot) => slot < 1 || slot > breakerCount)) {
		return 'Breaker is outside this panel'
	}

	for (const other of others) {
		if (breaker.id && other.id === breaker.id) continue
		const otherSlots = occupiedSlots(other)
		const shared = slots.find((slot) => otherSlots.includes(slot))
		if (shared === undefined) continue

		const tandemPartner =
			isTandem(breaker.type) &&
			other.type === breaker.type &&
			other.position === breaker.position &&
			other.subPosition !== breaker.subPosition
		if (tandemPartner) continue

		if (isTandem(breaker.type) && isTandem(other.type)) {
			return other.subPosition === breaker.subPosition &&
				other.type === breaker.type
				? `There is already a breaker in ${describe(breaker)}`
				: `Slot ${shared} holds a different kind of tandem`
		}
		return `Slot ${shared} is already taken by the breaker in ${describe(other)}`
	}

	return null
}

/**
 * Checks a feeder's link to the panel it supplies. `feeds` maps each panel id
 * to the id of the panel that feeds it, for every panel the owner has, so
 * loops can be detected.
 */
export function checkFeeder({
	type,
	panelId,
	subpanelId,
	ownedPanelIds,
	feeds,
	feederIdForSubpanel,
	breakerId,
	fixtureCount,
}: {
	type: string
	panelId: string
	subpanelId: string | null
	ownedPanelIds: ReadonlySet<string>
	/** child panel id -> parent panel id */
	feeds: ReadonlyMap<string, string>
	/** id of the breaker that already feeds the chosen subpanel, if any */
	feederIdForSubpanel?: string | null
	/** the breaker being changed, when updating */
	breakerId?: string
	/** fixtures already on the breaker being changed */
	fixtureCount?: number
}): string | null {
	if (type !== 'SUBPANEL_FEEDER') {
		return subpanelId ? 'Only subpanel feeders connect to a panel' : null
	}
	if (fixtureCount) {
		return 'Remove this breaker’s fixtures before making it a feeder'
	}
	if (!subpanelId) return 'Choose the panel this breaker feeds'
	if (!ownedPanelIds.has(subpanelId)) return 'Choose one of your panels'
	if (subpanelId === panelId) return 'A panel can’t feed itself'
	if (feederIdForSubpanel && feederIdForSubpanel !== breakerId) {
		return 'That panel is already fed by another breaker'
	}

	// Walk up from this panel: if the chosen subpanel already feeds it,
	// directly or through other panels, linking them would make a loop.
	const seen = new Set<string>()
	for (
		let current = feeds.get(panelId);
		current !== undefined && !seen.has(current);
		current = feeds.get(current)
	) {
		if (current === subpanelId) {
			return 'That panel already feeds this one, so it can’t be its subpanel'
		}
		seen.add(current)
	}
	return null
}

/** Fixtures can only go on breakers that serve loads, not on feeders. */
export function checkFixtureBreaker(breakerType: string): string | null {
	return breakerType === 'SUBPANEL_FEEDER'
		? 'Fixtures can’t go on a subpanel feeder'
		: null
}

/** Panels are deleted only once they are empty and nothing feeds them. */
export function checkPanelDelete({
	breakerCount,
	fedByFeeder,
}: {
	breakerCount: number
	fedByFeeder: boolean
}): string | null {
	if (breakerCount > 0) {
		return `Remove this panel’s ${breakerCount} breaker${breakerCount === 1 ? '' : 's'} first`
	}
	if (fedByFeeder) {
		return 'Disconnect the feeder breaker that supplies this panel first'
	}
	return null
}

/** "Slot 5A", "Slots 1–3": where a breaker sits, for headings and lists. */
export function breakerSlotName(breaker: {
	position: number
	positionEnd: number | null
	subPosition: string
}) {
	return breaker.positionEnd != null
		? `Slots ${breaker.position}–${breaker.positionEnd}`
		: `Slot ${breaker.position}${breaker.subPosition}`
}

export interface BreakerProtection {
	gfci: boolean
	afci: boolean
}

/**
 * A breaker's built-in protection, or null for a standard breaker. `short` is
 * for the panel grid, where slots are narrow; `long` is for lists and screen
 * readers.
 */
export function breakerProtection({ gfci, afci }: BreakerProtection) {
	if (gfci && afci) {
		return { short: 'GFCI + AFCI', long: 'Dual function (GFCI + AFCI)' }
	}
	if (gfci) return { short: 'GFCI', long: 'GFCI' }
	if (afci) return { short: 'AFCI', long: 'AFCI' }
	return null
}
