import { z } from 'zod'
import { BREAKER_TYPES, SUB_POSITIONS } from './breaker-rules.ts'

export const ORIENTATIONS = ['vertical', 'horizontal'] as const
export const BREAKER_COUNT_MAX = 100
export const LAYOUTS = ['Odd | Even', 'Sequential'] as const
// Standard ratings (NEC 240.6) in the range homes use
export const PANEL_AMPERAGES = [
	30, 40, 50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200, 225, 300, 320, 400,
	600,
] as const
export const DEFAULT_BREAKER_SIZES = [
	10, 15, 20, 25, 30, 35, 40, 45, 50, 60,
] as const
export const BREAKER_AMPERAGES = [
	10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 125, 150, 175,
	200, 225,
] as const

export const PANEL_LABEL_MAX = 100
export const PANEL_LOCATION_MAX = 100
export const BREAKER_LABEL_MAX = 100
export const NOTES_MAX = 2000
export const PHOTO_CAPTION_MAX = 200

function oneOf<T extends number>(values: readonly T[], message: string) {
	return z.coerce
		.number({ error: message })
		.refine((value): value is T => values.includes(value as T), { message })
}

/** Free-form notes on a panel or breaker. Browsers send line breaks as CRLF. */
export const NotesSchema = z
	.string()
	.transform((value) => value.replace(/\r\n?/g, '\n').trim())
	.pipe(
		z.string().max(NOTES_MAX, `Notes must be ${NOTES_MAX} characters or less`),
	)

export const PhotoCaptionSchema = z
	.string()
	.trim()
	.max(
		PHOTO_CAPTION_MAX,
		`Caption must be ${PHOTO_CAPTION_MAX} characters or less`,
	)

/**
 * A whole number that may be left blank. Blank clears it; leaving it out means
 * "don't change it".
 */
function optionalWholeNumber(max: number, message: string) {
	return z.preprocess(
		(value) =>
			typeof value === 'string' && value.trim() === '' ? null : value,
		z.coerce
			.number({ error: message })
			.int(message)
			.min(1, message)
			.max(max, message)
			.nullish(),
	)
}

export const FLOOR_AREA_MAX = 50_000
export const FIXTURE_WATTS_MAX = 50_000

const BREAKER_COUNT_MESSAGE = `Enter a whole number from 1 to ${BREAKER_COUNT_MAX}`

export const PanelSchema = z.object({
	label: z
		.string({ error: 'Name is required' })
		.trim()
		.min(1, 'Name is required')
		.max(PANEL_LABEL_MAX, `Name must be ${PANEL_LABEL_MAX} characters or less`),
	location: z
		.string()
		.trim()
		.max(
			PANEL_LOCATION_MAX,
			`Location must be ${PANEL_LOCATION_MAX} characters or less`,
		)
		.optional()
		.transform((value) => value ?? ''),
	orientation: z.enum(ORIENTATIONS, { error: 'Choose an orientation' }),
	breakerCount: z.coerce
		.number({ error: BREAKER_COUNT_MESSAGE })
		.int(BREAKER_COUNT_MESSAGE)
		.min(1, BREAKER_COUNT_MESSAGE)
		.max(BREAKER_COUNT_MAX, BREAKER_COUNT_MESSAGE),
	layout: z.enum(LAYOUTS, { error: 'Choose a layout' }),
	panelAmperage: oneOf(PANEL_AMPERAGES, 'Choose a panel amperage'),
	defaultBreakerSize: oneOf(
		DEFAULT_BREAKER_SIZES,
		'Choose a default breaker size',
	),
	// Leaving notes out keeps them as they are
	notes: NotesSchema.optional(),
	floorArea: optionalWholeNumber(
		FLOOR_AREA_MAX,
		`Enter a whole number up to ${FLOOR_AREA_MAX.toLocaleString('en-US')}, or leave it blank`,
	),
})

const BreakerLabelSchema = z
	.string()
	.trim()
	.max(
		BREAKER_LABEL_MAX,
		`Label must be ${BREAKER_LABEL_MAX} characters or less`,
	)
	.optional()
	.transform((value) => value || null)

const breakerFields = {
	label: BreakerLabelSchema,
	amperage: oneOf(BREAKER_AMPERAGES, 'Choose an amperage'),
	isOccupied: z.boolean().default(true),
	gfci: z.boolean().default(false),
	afci: z.boolean().default(false),
	type: z
		.enum(BREAKER_TYPES, { error: 'Choose a breaker type' })
		.default('SINGLE_POLE'),
	subPosition: z
		.enum(['', 'A', 'B'], { error: 'Choose A or B' })
		.optional()
		.transform((value) => value ?? ''),
	subpanelId: z
		.string()
		.optional()
		.transform((value) => value || null),
	// Leaving notes out keeps them as they are
	notes: NotesSchema.optional(),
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
				.number({ error: 'Invalid position' })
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

const slotNumber = z
	.number({ error: 'Invalid position' })
	.int('Invalid position')
	.min(1, 'Invalid position')

/** New places for breakers that move together, e.g. two that swap. */
export const PlacementsSchema = z
	.array(
		z.object({
			id: z.string().min(1, 'Breaker ID is required'),
			position: slotNumber,
			positionEnd: slotNumber.nullable(),
			subPosition: z.enum(SUB_POSITIONS),
		}),
	)
	.min(1, 'Choose a breaker to move')
	.max(BREAKER_COUNT_MAX, 'Too many breakers')
	.refine(
		(placements) =>
			new Set(placements.map((p) => p.id)).size === placements.length,
		'A breaker can only go in one place',
	)

/**
 * The changed lines of a panel's quick fill. A line with a `breakerId` changes
 * that breaker; the others add one. Feeders are left out because a new one
 * needs a panel to feed.
 */
export const QuickFillSchema = z.object({
	lines: z
		.array(
			z.object({
				key: z.string().max(10),
				breakerId: z.string().min(1).optional(),
				position: z.number().int().min(1),
				type: z.enum(BREAKER_TYPES, { error: 'Choose a breaker type' }),
				subPosition: breakerFields.subPosition,
				label: breakerFields.label,
				amperage: breakerFields.amperage,
				gfci: breakerFields.gfci,
				afci: breakerFields.afci,
			}),
		)
		.min(1, 'Nothing to save')
		// Every slot holding a tandem
		.max(BREAKER_COUNT_MAX * 2),
})

/** One line before validation. */
export interface QuickFillLineInput {
	/** Names the line in the errors that come back */
	key: string
	breakerId?: string
	position: number
	type: string
	subPosition: string
	label: string
	amperage: number
	gfci: boolean
	afci: boolean
}

export type FieldErrors = Partial<Record<string, string[]>>

export type FormResult =
	| { status: 'error'; fieldErrors: FieldErrors; formErrors: string[] }
	| { status: 'success' }

export const FIXTURE_NAME_MAX = 100

export const FixtureNameSchema = z
	.string({ error: 'Name is required' })
	.trim()
	.min(1, 'Name is required')
	.max(FIXTURE_NAME_MAX, `Name must be ${FIXTURE_NAME_MAX} characters or less`)

export const ROOM_NAME_MAX = 50

export const RoomNameSchema = z
	.string({ error: 'Room name is required' })
	.trim()
	.min(1, 'Room name is required')
	.max(ROOM_NAME_MAX, `Room must be ${ROOM_NAME_MAX} characters or less`)

/**
 * A fixture's room, by name. Blank means no room; leaving it out means "don't
 * change it".
 */
export const FixtureRoomSchema = z
	.string()
	.trim()
	.max(ROOM_NAME_MAX, `Room must be ${ROOM_NAME_MAX} characters or less`)
	.optional()

export const FixtureWattsSchema = optionalWholeNumber(
	FIXTURE_WATTS_MAX,
	`Enter whole watts up to ${FIXTURE_WATTS_MAX.toLocaleString('en-US')}, or leave it blank`,
)

export const RoomActionSchema = z.discriminatedUnion('intent', [
	z.object({ intent: z.literal('rename-room'), name: RoomNameSchema }),
	z.object({ intent: z.literal('delete-room') }),
	z.object({
		intent: z.literal('assign-fixtures'),
		fixtureIds: z
			.array(z.string().min(1))
			.min(1, 'Choose at least one fixture'),
	}),
])

export const FixtureActionSchema = z.discriminatedUnion('intent', [
	z.object({
		intent: z.literal('create-fixture'),
		name: FixtureNameSchema,
		room: FixtureRoomSchema,
		watts: FixtureWattsSchema,
	}),
	z.object({
		intent: z.literal('update-fixture'),
		fixtureId: z.string().min(1, 'Fixture ID is required'),
		name: FixtureNameSchema,
		room: FixtureRoomSchema,
		watts: FixtureWattsSchema,
		// Moving the fixture to another of the user's breakers
		breakerId: z.string().min(1, 'Choose a breaker'),
	}),
	z.object({
		intent: z.literal('delete-fixture'),
		fixtureId: z.string().min(1, 'Fixture ID is required'),
	}),
])

/** What circuit mapping saves for one breaker: everything that went dark. */
export const MapBreakerSchema = z.object({
	label: BreakerLabelSchema,
	/** Known fixtures that went dark */
	fixtureIds: z.array(z.string().min(1)),
	/**
	 * Fixtures the form showed as already on this breaker. Only these come off
	 * it when they aren't ticked, so one added elsewhere meanwhile stays.
	 */
	previousFixtureIds: z.array(z.string().min(1)),
	/** Things that went dark and weren't listed. Rows without a name are ignored. */
	newFixtures: z
		.array(z.object({ name: z.string().trim(), room: FixtureRoomSchema }))
		.transform((rows) => rows.filter((row) => row.name !== ''))
		.pipe(
			z.array(z.object({ name: FixtureNameSchema, room: FixtureRoomSchema })),
		),
})

/** Changes to fixtures whose breaker isn't known yet. */
export const UnmappedFixtureActionSchema = z.discriminatedUnion('intent', [
	z.object({
		intent: z.literal('create-fixture'),
		name: FixtureNameSchema,
		room: FixtureRoomSchema,
		watts: FixtureWattsSchema,
	}),
	z.object({
		intent: z.literal('update-fixture'),
		fixtureId: z.string().min(1, 'Fixture ID is required'),
		name: FixtureNameSchema,
		room: FixtureRoomSchema,
		watts: FixtureWattsSchema,
	}),
	z.object({
		intent: z.literal('delete-fixture'),
		fixtureId: z.string().min(1, 'Fixture ID is required'),
	}),
])
