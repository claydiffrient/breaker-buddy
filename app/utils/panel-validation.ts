import { z } from 'zod'

export const ORIENTATIONS = ['vertical', 'horizontal'] as const
export const ROW_COUNTS = [1, 2] as const
export const BREAKER_COUNTS = [
	2, 4, 6, 8, 10, 12, 16, 20, 24, 30, 40, 42,
] as const
export const LAYOUTS = ['Odd | Even'] as const
export const PANEL_AMPERAGES = [100, 125, 150, 200, 225, 400] as const
export const DEFAULT_BREAKER_SIZES = [15, 20, 25, 30, 40, 50, 60] as const
export const BREAKER_AMPERAGES = [
	15, 20, 25, 30, 40, 50, 60, 70, 80, 90, 100,
] as const

export const PANEL_LABEL_MAX = 100
export const BREAKER_LABEL_MAX = 100

function oneOf<T extends number>(values: readonly T[], message: string) {
	return z.coerce
		.number({ invalid_type_error: message })
		.refine((value): value is T => values.includes(value as T), { message })
}

export const PanelSchema = z.object({
	label: z
		.string({ required_error: 'Label is required' })
		.trim()
		.min(1, 'Label is required')
		.max(
			PANEL_LABEL_MAX,
			`Label must be ${PANEL_LABEL_MAX} characters or less`,
		),
	orientation: z.enum(ORIENTATIONS, {
		errorMap: () => ({ message: 'Choose an orientation' }),
	}),
	rows: oneOf(ROW_COUNTS, 'Choose 1 or 2 rows'),
	breakerCount: oneOf(BREAKER_COUNTS, 'Choose a breaker count'),
	layout: z.enum(LAYOUTS, {
		errorMap: () => ({ message: 'Choose a layout' }),
	}),
	panelAmperage: oneOf(PANEL_AMPERAGES, 'Choose a panel amperage'),
	defaultBreakerSize: oneOf(
		DEFAULT_BREAKER_SIZES,
		'Choose a default breaker size',
	),
})

const breakerFields = {
	label: z
		.string()
		.trim()
		.max(
			BREAKER_LABEL_MAX,
			`Label must be ${BREAKER_LABEL_MAX} characters or less`,
		)
		.optional()
		.transform((value) => value || null),
	amperage: oneOf(BREAKER_AMPERAGES, 'Choose an amperage'),
	isOccupied: z.boolean().default(false),
}

/**
 * Breaker form schema. Position must fall within the panel's slots, so the
 * schema is built per panel.
 */
export function getBreakerSchema(breakerCount: number) {
	return z.discriminatedUnion('intent', [
		z.object({
			intent: z.literal('create'),
			position: z.coerce
				.number({ invalid_type_error: 'Invalid position' })
				.int('Invalid position')
				.min(1, 'Invalid position')
				.max(breakerCount, 'Position is outside this panel'),
			...breakerFields,
		}),
		z.object({
			intent: z.literal('update'),
			breakerId: z.string().min(1, 'Breaker ID is required'),
			...breakerFields,
		}),
		z.object({
			intent: z.literal('delete'),
			breakerId: z.string().min(1, 'Breaker ID is required'),
		}),
	])
}

export type FieldErrors = Partial<Record<string, string[]>>

export type FormResult =
	| { status: 'error'; fieldErrors: FieldErrors; formErrors: string[] }
	| { status: 'success' }
