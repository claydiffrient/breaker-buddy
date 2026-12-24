import {
	isTandem,
	isTwoPole,
	occupiedSlots,
	secondPoleSlot,
	type BreakerType,
} from './breaker-rules.ts'
import {
	BREAKER_AMPERAGES,
	type QuickFillLineInput,
} from './panel-validation.ts'

/**
 * Quick fill: a whole panel as lines to type into, one per slot. Pure
 * functions that work out the lines from the panel and what was typed.
 */

export type Protection = '' | 'gfci' | 'afci' | 'both'

export interface LineValues {
	label: string
	/** As typed. Blank means the size shown as the placeholder. */
	amperage: string
	protection: Protection
}

/** What has been typed so far. Anything missing is as it was at the start. */
export interface QuickFillDraft {
	/** Breaker types chosen for empty slots */
	types: Readonly<Record<number, BreakerType>>
	/** By line key */
	values: Readonly<Record<string, LineValues>>
}

export interface QuickFillBreaker {
	id: string
	position: number
	positionEnd: number | null
	subPosition: string
	type: string
	label: string | null
	amperage: number
	gfci: boolean
	afci: boolean
}

export interface QuickFillPanel<B extends QuickFillBreaker = QuickFillBreaker> {
	breakerCount: number
	layout: string
	defaultBreakerSize: number
	breakers: readonly B[]
}

export interface QuickFillLine<B extends QuickFillBreaker = QuickFillBreaker> {
	/**
	 * Stays the same when an empty slot's type changes, so what was typed is
	 * kept: "5" for the whole slot or half A, "5B" for half B.
	 */
	key: string
	position: number
	positionEnd: number | null
	subPosition: string
	type: string
	/** The breaker already there, or undefined for an empty slot */
	breaker?: B
	/** Whether the type can be chosen here: not for breakers already there */
	canChangeType: boolean
	values: LineValues
	/** The size used when none is typed */
	defaultAmperage: number
	/** Whether saving would add or change a breaker */
	changed: boolean
}

export interface QuickFillSlot<B extends QuickFillBreaker = QuickFillBreaker> {
	position: number
	/** Two for a tandem, and none for a 2-pole breaker's second slot */
	lines: QuickFillLine<B>[]
	/** For a second slot, the slot its breaker starts in */
	secondPoleOf?: number
}

const BLANK: LineValues = { label: '', amperage: '', protection: '' }

export function protectionOf(breaker: {
	gfci: boolean
	afci: boolean
}): Protection {
	if (breaker.gfci) return breaker.afci ? 'both' : 'gfci'
	return breaker.afci ? 'afci' : ''
}

/** Reads a typed size such as "20" or "20A"; null if it isn't a standard one. */
export function parseAmperage(text: string) {
	const amps = Number(/^(\d+)\s*a?$/i.exec(text.trim())?.[1])
	return BREAKER_AMPERAGES.find((size) => size === amps) ?? null
}

function isBlank(values: LineValues) {
	return !values.label.trim() && !values.amperage.trim() && !values.protection
}

/** The panel's slots in the order they are filled in, down each column. */
export function quickFillSlots<B extends QuickFillBreaker>(
	panel: QuickFillPanel<B>,
	draft: QuickFillDraft,
): QuickFillSlot<B>[] {
	const all = Array.from({ length: panel.breakerCount }, (_, i) => i + 1)
	const positions =
		panel.layout === 'Sequential'
			? all
			: [...all.filter((p) => p % 2 === 1), ...all.filter((p) => p % 2 === 0)]

	const secondPoleOf = new Map<number, number>()
	for (const breaker of panel.breakers) {
		if (breaker.positionEnd != null) {
			secondPoleOf.set(breaker.positionEnd, breaker.position)
		}
	}

	const line = (
		position: number,
		type: string,
		half: string,
		breaker: B | undefined,
		partner?: B,
	): QuickFillLine<B> => {
		const key = half === 'B' ? `${position}B` : `${position}`
		const initial = breaker
			? {
					label: breaker.label ?? '',
					amperage: String(breaker.amperage),
					protection: protectionOf(breaker),
				}
			: BLANK
		const values = draft.values[key] ?? initial
		const changed = breaker
			? values.label.trim() !== initial.label ||
				(values.amperage.trim() !== '' &&
					parseAmperage(values.amperage) !== breaker.amperage) ||
				values.protection !== initial.protection
			: !isBlank(values) || type === 'DOUBLE_POLE'
		return {
			key,
			position,
			positionEnd: breaker
				? breaker.positionEnd
				: isTwoPole(type)
					? secondPoleSlot(position, panel.layout)
					: null,
			subPosition: half,
			type,
			breaker,
			canChangeType: !breaker && !partner,
			values,
			defaultAmperage: breaker?.amperage ?? panel.defaultBreakerSize,
			changed,
		}
	}

	return positions.map((position) => {
		const here = panel.breakers.filter((b) => b.position === position)
		const whole = here.find((b) => !isTandem(b.type))
		if (whole) {
			return { position, lines: [line(position, whole.type, '', whole)] }
		}
		const first = secondPoleOf.get(position)
		if (first !== undefined) {
			return { position, lines: [], secondPoleOf: first }
		}

		const type = here[0]?.type ?? draft.types[position] ?? 'SINGLE_POLE'
		if (isTandem(type)) {
			const lines = (['A', 'B'] as const).map((half) =>
				line(
					position,
					type,
					half,
					here.find((b) => b.subPosition === half),
					here[0],
				),
			)
			return { position, lines }
		}
		const only = line(position, type, '', undefined)
		// A new 2-pole takes its second slot, unless something was typed there:
		// that stays visible, and `lineErrors` reports the clash
		const end = only.positionEnd
		if (
			end != null &&
			end <= panel.breakerCount &&
			!panel.breakers.some((b) => b.position === end) &&
			isBlank(draft.values[end] ?? BLANK) &&
			(draft.types[end] ?? 'SINGLE_POLE') === 'SINGLE_POLE' &&
			!secondPoleOf.has(end)
		) {
			secondPoleOf.set(end, position)
		}
		return { position, lines: [only] }
	})
}

export interface LineError {
	field: 'amperage' | 'type'
	message: string
}

/** What must be fixed before the lines can be saved, by line key. */
export function lineErrors(
	panel: QuickFillPanel,
	lines: readonly QuickFillLine[],
): Map<string, LineError> {
	const errors = new Map<string, LineError>()
	for (const line of lines) {
		if (!line.changed) continue
		const { amperage } = line.values
		if (amperage.trim() && parseAmperage(amperage) === null) {
			errors.set(line.key, {
				field: 'amperage',
				message: `${amperage.trim()} isn’t a standard breaker size`,
			})
		}
		const end = line.positionEnd
		if (line.breaker || end == null) continue
		if (end > panel.breakerCount) {
			errors.set(line.key, {
				field: 'type',
				message: `A double breaker here would need slot ${end}, which this panel doesn’t have`,
			})
		} else if (
			lines.some(
				(other) =>
					other !== line &&
					(other.breaker || other.changed) &&
					occupiedSlots(other).includes(end),
			)
		) {
			errors.set(line.key, {
				field: 'type',
				message: `A double breaker here also needs slot ${end}, which has a breaker`,
			})
		}
	}
	return errors
}

/** A changed line as it is sent to be saved. */
export function lineInput(line: QuickFillLine): QuickFillLineInput {
	const { label, amperage, protection } = line.values
	return {
		key: line.key,
		breakerId: line.breaker?.id,
		position: line.position,
		subPosition: line.subPosition,
		type: line.type,
		label,
		amperage: parseAmperage(amperage) ?? line.defaultAmperage,
		gfci: protection === 'gfci' || protection === 'both',
		afci: protection === 'afci' || protection === 'both',
	}
}

/** Whether a label says the breaker is a spare, as panel charts write it. */
export function isSpareLabel(label: string | null) {
	return /^(spare|unused|not in use)$/i.test(label?.trim() ?? '')
}
