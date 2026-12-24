/**
 * Changes to panels, breakers, fixtures and rooms, scoped to their owner. The route
 * actions and the MCP endpoint both go through these, so the same validation
 * and ownership rules apply however a change arrives.
 *
 * Each function takes untrusted input, validates it, and returns a
 * `ServiceResult` rather than throwing for expected failures.
 */
import { data } from 'react-router'
import { z } from 'zod'
import {
	checkPlacements,
	planMove,
	type MovePlan,
	type Placement,
} from './breaker-moves.ts'
import {
	breakerSlotName,
	checkFeeder,
	checkFixtureBreaker,
	checkLayoutChange,
	checkPanelDelete,
	checkPlacement,
	isTandem,
	isTwoPole,
	layoutRows,
	occupiedSlots,
	secondPoleSlot,
} from './breaker-rules.ts'
import { prisma } from './db.server.ts'
import {
	FixtureNameSchema,
	FixtureRoomSchema,
	FixtureWattsSchema,
	getBreakerSchema,
	MapBreakerSchema,
	NotesSchema,
	PanelSchema,
	PlacementsSchema,
	QuickFillSchema,
	RoomNameSchema,
	type FieldErrors,
	type FormResult,
} from './panel-validation.ts'
import { deletePhotoFiles } from './photo-storage.server.ts'
import { isSpareLabel } from './quick-fill.ts'
import { generateShareToken } from './share.server.ts'

export type ServiceFailure = {
	ok: false
	status: number
	fieldErrors: FieldErrors
	formErrors: string[]
}

export type ServiceResult<T = null> = { ok: true; value: T } | ServiceFailure

export function ok<T>(value: T): { ok: true; value: T } {
	return { ok: true, value }
}

export function fail(message: string, status: number): ServiceFailure {
	return { ok: false, status, fieldErrors: {}, formErrors: [message] }
}

function invalid(error: z.ZodError): ServiceFailure {
	const { fieldErrors, formErrors } = z.flattenError(error)
	return { ok: false, status: 400, fieldErrors, formErrors }
}

/** A failed result as the `FormResult` the route forms expect. */
export function failureData(result: ServiceFailure) {
	return data(
		{
			status: 'error',
			fieldErrors: result.fieldErrors,
			formErrors: result.formErrors,
		} satisfies FormResult,
		{ status: result.status },
	)
}

/** Every message in a failed result, for callers without a form to show them. */
export function failureMessage(result: ServiceFailure) {
	const fieldMessages = Object.entries(result.fieldErrors).flatMap(
		([field, messages]) =>
			(messages ?? []).map((message) => `${field}: ${message}`),
	)
	return [...result.formErrors, ...fieldMessages].join('\n') || 'Invalid input'
}

// Panels

export async function createPanel(userId: string, input: unknown) {
	const submission = PanelSchema.safeParse(input)
	if (!submission.success) return invalid(submission.error)
	const panel = await prisma.panel.create({
		data: {
			...submission.data,
			rows: layoutRows(submission.data.layout),
			ownerId: userId,
		},
		select: { id: true },
	})
	return ok(panel)
}

export async function updatePanel(
	userId: string,
	panelId: string,
	input: unknown,
): Promise<ServiceResult> {
	const panel = await prisma.panel.findFirst({
		where: { id: panelId, ownerId: userId },
		select: { id: true, layout: true },
	})
	if (!panel) return fail('Panel not found', 404)

	const submission = PanelSchema.safeParse(input)
	if (!submission.success) return invalid(submission.error)

	// Shrinking the panel must not leave breakers outside it
	const breakers = await prisma.breaker.findMany({
		where: { panelId: panel.id },
		select: {
			type: true,
			position: true,
			positionEnd: true,
			subPosition: true,
		},
	})
	const layoutError = checkLayoutChange({
		currentLayout: panel.layout,
		newLayout: submission.data.layout,
		hasTwoPoleBreaker: breakers.some((breaker) => isTwoPole(breaker.type)),
	})
	if (layoutError) {
		return {
			ok: false,
			status: 400,
			fieldErrors: { layout: [layoutError] },
			formErrors: [],
		}
	}

	const highestSlot = Math.max(0, ...breakers.flatMap(occupiedSlots))
	if (highestSlot > submission.data.breakerCount) {
		return {
			ok: false,
			status: 400,
			fieldErrors: {
				breakerCount: [
					`Slot ${highestSlot} has a breaker; choose at least ${highestSlot} slots`,
				],
			},
			formErrors: [],
		}
	}
	await prisma.panel.update({
		where: { id: panel.id },
		data: { ...submission.data, rows: layoutRows(submission.data.layout) },
	})
	return ok(null)
}

export async function deletePanel(
	userId: string,
	panelId: string,
): Promise<ServiceResult> {
	const panel = await prisma.panel.findFirst({
		where: { id: panelId, ownerId: userId },
		select: { id: true },
	})
	if (!panel) return fail('Panel not found', 404)

	const [breakerCount, fedBy] = await Promise.all([
		prisma.breaker.count({ where: { panelId: panel.id } }),
		prisma.breaker.findUnique({
			where: { subpanelId: panel.id },
			select: { id: true },
		}),
	])
	const error = checkPanelDelete({ breakerCount, fedByFeeder: !!fedBy })
	if (error) return fail(error, 409)
	const photos = await prisma.panelPhoto.findMany({
		where: { panelId: panel.id },
		select: { objectKey: true },
	})
	await prisma.panel.deleteMany({ where: { id: panel.id, ownerId: userId } })
	await deletePhotoFiles(photos)
	return ok(null)
}

export async function updatePanelNotes(
	userId: string,
	panelId: string,
	notes: unknown,
): Promise<ServiceResult> {
	const parsedNotes = NotesSchema.safeParse(notes)
	if (!parsedNotes.success) return invalidField('notes', parsedNotes.error)
	const { count } = await prisma.panel.updateMany({
		where: { id: panelId, ownerId: userId },
		data: { notes: parsedNotes.data },
	})
	if (count === 0) return fail('Panel not found', 404)
	return ok(null)
}

export type ShareIntent =
	| 'enable-share'
	| 'regenerate-share'
	| 'disable-share'
	| 'show-shared-details'
	| 'hide-shared-details'

export function isShareIntent(value: unknown): value is ShareIntent {
	return (
		value === 'enable-share' ||
		value === 'regenerate-share' ||
		value === 'disable-share' ||
		value === 'show-shared-details' ||
		value === 'hide-shared-details'
	)
}

/**
 * Turns a panel's public share link on or off, or replaces it. A new token
 * makes every earlier link and printed QR code stop working; turning sharing
 * on when it's already on keeps the existing link. Photos and notes are left
 * off the share page unless the owner shows them, and turning sharing off
 * resets that choice.
 */
export async function updatePanelShare(
	userId: string,
	panelId: string,
	intent: ShareIntent,
): Promise<ServiceResult> {
	const panel = await prisma.panel.findFirst({
		where: { id: panelId, ownerId: userId },
		select: { id: true, shareToken: true },
	})
	if (!panel) return fail('Panel not found', 404)
	if (intent === 'enable-share' && panel.shareToken) return ok(null)
	if (intent === 'show-shared-details' || intent === 'hide-shared-details') {
		if (!panel.shareToken) return fail('This panel isn’t shared', 409)
		await prisma.panel.update({
			where: { id: panel.id },
			data: { shareDetails: intent === 'show-shared-details' },
		})
		return ok(null)
	}
	await prisma.panel.update({
		where: { id: panel.id },
		data:
			intent === 'disable-share'
				? { shareToken: null, shareDetails: false }
				: { shareToken: generateShareToken() },
	})
	return ok(null)
}

// Breakers

/**
 * Creates, updates or deletes a breaker in one of the user's panels. `input`
 * has the shape of the breaker form: an `intent` of create, update or delete,
 * and the breaker's fields.
 */
export async function changeBreaker(
	userId: string,
	panelId: string,
	input: unknown,
): Promise<ServiceResult<{ id: string } | null>> {
	const panel = await prisma.panel.findFirst({
		where: { id: panelId, ownerId: userId },
		select: { id: true, breakerCount: true, layout: true },
	})
	if (!panel) return fail('Panel not found', 404)

	const submission = getBreakerSchema(panel.breakerCount).safeParse(input)
	if (!submission.success) return invalid(submission.error)

	const breaker = submission.data
	if (breaker.intent === 'delete') {
		const photos = await prisma.panelPhoto.findMany({
			where: { breaker: { id: breaker.breakerId, panelId: panel.id } },
			select: { objectKey: true },
		})
		const { count } = await prisma.breaker.deleteMany({
			where: { id: breaker.breakerId, panelId: panel.id },
		})
		if (count === 0) return fail('Breaker not found', 404)
		await deletePhotoFiles(photos)
		return ok(null)
	}

	const existing =
		breaker.intent === 'update'
			? await prisma.breaker.findFirst({
					// Scope by panel so a breaker ID from another panel can't be changed
					where: { id: breaker.breakerId, panelId: panel.id },
					select: {
						id: true,
						type: true,
						position: true,
						positionEnd: true,
						_count: { select: { fixtures: true } },
					},
				})
			: null
	if (breaker.intent === 'update' && !existing) {
		return fail('Breaker not found', 404)
	}

	const position =
		breaker.intent === 'create' ? breaker.position : (existing?.position ?? 0)
	const twoPole = isTwoPole(breaker.type)
	const placement = {
		id: existing?.id,
		type: breaker.type,
		position,
		// A breaker that already spans two slots keeps its second slot, so
		// imported breakers aren't moved
		positionEnd: twoPole
			? existing && isTwoPole(existing.type) && existing.positionEnd != null
				? existing.positionEnd
				: secondPoleSlot(position, panel.layout)
			: null,
		subPosition: breaker.subPosition,
	}

	const others = await prisma.breaker.findMany({
		where: { panelId: panel.id },
		select: {
			id: true,
			type: true,
			position: true,
			positionEnd: true,
			subPosition: true,
		},
	})
	// Both halves of a tandem are one physical breaker, so changing one half's
	// kind (side by side or stacked) changes the other's too
	const otherHalf =
		existing && isTandem(existing.type) && isTandem(breaker.type)
			? others.find(
					(other) =>
						other.id !== existing.id &&
						other.position === position &&
						isTandem(other.type) &&
						other.type !== breaker.type,
				)
			: undefined
	const placementError = checkPlacement({
		breaker: placement,
		others: others.map((other) =>
			other === otherHalf ? { ...other, type: breaker.type } : other,
		),
		breakerCount: panel.breakerCount,
	})
	if (placementError) return fail(placementError, 409)

	const feederError = await checkFeederForOwner({
		userId,
		panelId: panel.id,
		type: breaker.type,
		subpanelId: breaker.subpanelId,
		breakerId: existing?.id,
		fixtureCount: existing?._count.fixtures ?? 0,
	})
	if (feederError) return fail(feederError, 400)

	const fields = {
		label: breaker.label,
		amperage: breaker.amperage,
		isOccupied: breaker.isOccupied,
		gfci: breaker.gfci,
		afci: breaker.afci,
		type: breaker.type,
		poles: twoPole ? 2 : 1,
		positionEnd: placement.positionEnd,
		subPosition: placement.subPosition,
		subpanelId: breaker.subpanelId,
		notes: breaker.notes,
	}
	try {
		const saved = existing
			? await prisma.$transaction(async (tx) => {
					if (otherHalf) {
						await tx.breaker.update({
							where: { id: otherHalf.id },
							data: { type: breaker.type },
						})
					}
					return tx.breaker.update({
						where: { id: existing.id },
						data: fields,
						select: { id: true },
					})
				})
			: await prisma.breaker.create({
					data: { ...fields, position, panelId: panel.id },
					select: { id: true },
				})
		return ok(saved)
	} catch (error) {
		// Another request took the slot (or the subpanel) between check and write
		if (isUniqueConstraintError(error)) {
			return fail('That slot was just taken; refresh and try again', 409)
		}
		throw error
	}
}

/**
 * Adds and changes many breakers in one of the user's panels at once. Either
 * every line is saved or none is; `fieldErrors` then has the lines to fix, by
 * their `key`. Existing breakers keep their type, slot and fixtures.
 */
export async function fillPanel(
	userId: string,
	panelId: string,
	input: unknown,
): Promise<ServiceResult<{ added: number; changed: number }>> {
	const panel = await prisma.panel.findFirst({
		where: { id: panelId, ownerId: userId },
		select: {
			id: true,
			breakerCount: true,
			layout: true,
			breakers: {
				select: {
					id: true,
					label: true,
					type: true,
					position: true,
					positionEnd: true,
					subPosition: true,
				},
			},
		},
	})
	if (!panel) return fail('Panel not found', 404)

	const submission = QuickFillSchema.safeParse(input)
	if (!submission.success) return invalid(submission.error)

	const updates = submission.data.lines.flatMap(({ breakerId, ...line }) =>
		breakerId ? [{ ...line, breakerId }] : [],
	)
	const additions = submission.data.lines
		.filter((line) => !line.breakerId)
		.map((line) => ({
			...line,
			positionEnd: isTwoPole(line.type)
				? secondPoleSlot(line.position, panel.layout)
				: null,
		}))

	const fieldErrors: FieldErrors = {}
	const existing = new Map(panel.breakers.map((b) => [b.id, b]))
	for (const line of updates) {
		// Only this panel's breakers are in the map, so one from another panel
		// can't be changed
		if (!existing.has(line.breakerId)) {
			fieldErrors[line.key] = ['This breaker was removed; reload the page']
		}
	}
	for (const line of additions) {
		const error =
			line.type === 'SUBPANEL_FEEDER'
				? 'Add subpanel feeders from the panel page'
				: checkPlacement({
						breaker: line,
						others: [
							...panel.breakers,
							...additions.filter((other) => other !== line),
						],
						breakerCount: panel.breakerCount,
					})
		if (error) fieldErrors[line.key] = [error]
	}
	if (Object.keys(fieldErrors).length > 0) {
		return { ok: false, status: 409, fieldErrors, formErrors: [] }
	}

	try {
		await prisma.$transaction([
			...updates.map((line) => {
				const before = existing.get(line.breakerId)?.label ?? null
				return prisma.breaker.update({
					where: { id: line.breakerId, panelId: panel.id },
					data: {
						label: line.label,
						amperage: line.amperage,
						gfci: line.gfci,
						afci: line.afci,
						// Naming a circuit puts it in use, and calling it a spare takes it
						// out. Any other edit leaves that as it was.
						isOccupied:
							!line.label || line.label === before
								? undefined
								: isSpareLabel(line.label)
									? false
									: !before || isSpareLabel(before)
										? true
										: undefined,
					},
				})
			}),
			...additions.map((line) =>
				prisma.breaker.create({
					data: {
						panelId: panel.id,
						position: line.position,
						positionEnd: line.positionEnd,
						subPosition: line.subPosition,
						type: line.type,
						poles: isTwoPole(line.type) ? 2 : 1,
						label: line.label,
						amperage: line.amperage,
						gfci: line.gfci,
						afci: line.afci,
						isOccupied: !isSpareLabel(line.label),
					},
				}),
			),
		])
	} catch (error) {
		if (isUniqueConstraintError(error)) {
			return fail('One of those slots was just taken; reload the page', 409)
		}
		throw error
	}
	return ok({ added: additions.length, changed: updates.length })
}

/**
 * Moves a breaker to another slot of its panel, with its fixtures. Whatever is
 * in that slot swaps with it; see `planMove`.
 */
export async function moveBreaker(
	userId: string,
	{
		breakerId,
		...target
	}: { breakerId: string; position: number; subPosition?: string },
): Promise<ServiceResult<Extract<MovePlan, { ok: true }>>> {
	const breaker = await prisma.breaker.findFirst({
		where: { id: breakerId, panel: { ownerId: userId } },
		select: {
			panel: {
				select: {
					id: true,
					breakerCount: true,
					layout: true,
					breakers: { select: placementSelect },
				},
			},
		},
	})
	if (!breaker) return fail('Breaker not found', 404)
	const plan = planMove(breaker.panel, breakerId, target)
	if (!plan.ok) return fail(plan.reason, 409)
	const result = await placeBreakers(userId, breaker.panel.id, plan.placements)
	return result.ok ? ok(plan) : result
}

/**
 * Puts breakers in the exact places given, all at once, so breakers can swap.
 * The panel page sends the result of the move it previewed; if the panel has
 * changed since and that no longer fits, nothing moves.
 */
export async function placeBreakers(
	userId: string,
	panelId: string,
	input: unknown,
): Promise<ServiceResult> {
	const submission = PlacementsSchema.safeParse(input)
	if (!submission.success) return invalid(submission.error)
	const placements: Placement[] = submission.data

	try {
		return await prisma.$transaction(async (tx) => {
			const panel = await tx.panel.findFirst({
				where: { id: panelId, ownerId: userId },
				select: { breakerCount: true, breakers: { select: placementSelect } },
			})
			if (!panel) return fail('Panel not found', 404)
			const error = checkPlacements(panel, placements)
			if (error) return fail(error, 409)

			// Out of the way first: two breakers can't share a slot even for a
			// moment, because of the unique index
			for (const [index, { id }] of placements.entries()) {
				await tx.breaker.update({
					where: { id },
					data: { position: -1 - index },
				})
			}
			for (const { id, ...place } of placements) {
				await tx.breaker.update({ where: { id }, data: place })
			}
			return ok(null)
		})
	} catch (error) {
		if (isUniqueConstraintError(error)) {
			return fail('That slot was just taken; refresh and try again', 409)
		}
		throw error
	}
}

const placementSelect = {
	id: true,
	type: true,
	position: true,
	positionEnd: true,
	subPosition: true,
	label: true,
} as const

async function checkFeederForOwner({
	userId,
	panelId,
	type,
	subpanelId,
	breakerId,
	fixtureCount,
}: {
	userId: string
	panelId: string
	type: string
	subpanelId: string | null
	breakerId?: string
	fixtureCount: number
}) {
	if (type !== 'SUBPANEL_FEEDER' && !fixtureCount) {
		return checkFeeder({
			type,
			panelId,
			subpanelId,
			ownedPanelIds: new Set(),
			feeds: new Map(),
		})
	}
	const [ownedPanels, feeders] = await Promise.all([
		prisma.panel.findMany({ where: { ownerId: userId }, select: { id: true } }),
		prisma.breaker.findMany({
			where: { panel: { ownerId: userId }, subpanelId: { not: null } },
			select: { id: true, panelId: true, subpanelId: true },
		}),
	])
	const feeds = new Map<string, string>()
	for (const feeder of feeders) {
		if (feeder.subpanelId && feeder.id !== breakerId) {
			feeds.set(feeder.subpanelId, feeder.panelId)
		}
	}
	return checkFeeder({
		type,
		panelId,
		subpanelId,
		ownedPanelIds: new Set(ownedPanels.map((p) => p.id)),
		feeds,
		feederIdForSubpanel: feeders.find((f) => f.subpanelId === subpanelId)?.id,
		breakerId,
		fixtureCount,
	})
}

function isUniqueConstraintError(error: unknown) {
	return (
		typeof error === 'object' &&
		error !== null &&
		'code' in error &&
		error.code === 'P2002'
	)
}

// Fixtures

/** A breaker of the user's that can take fixtures, or the reason it can't. */
async function findFixtureBreaker(
	userId: string,
	breakerId: string,
	panelId?: string,
) {
	const breaker = await prisma.breaker.findFirst({
		where: { id: breakerId, panel: { id: panelId, ownerId: userId } },
		select: { id: true, type: true },
	})
	if (!breaker) return fail('Breaker not found', 404)
	const error = checkFixtureBreaker(breaker.type)
	if (error) return fail(error, 400)
	return ok(breaker)
}

/**
 * Where a fixture is: on a breaker, or with no breaker while its circuit isn't
 * known, when it belongs to the user directly.
 */
function fixturePlace(userId: string, breakerId: string | null) {
	return breakerId
		? { breakerId, ownerId: null }
		: { breakerId: null, ownerId: userId }
}

/** Every fixture of the user's, with or without a breaker. */
export function ownFixtures(userId: string) {
	return {
		OR: [{ breaker: { panel: { ownerId: userId } } }, { ownerId: userId }],
	}
}

/**
 * What the fixture form offers: every breaker a fixture could move to (the
 * user's, except feeders), and the names of the user's rooms.
 */
export async function getFixtureFormOptions(userId: string) {
	const breakers = await prisma.breaker.findMany({
		where: { panel: { ownerId: userId }, type: { not: 'SUBPANEL_FEEDER' } },
		orderBy: [
			{ panel: { label: 'asc' } },
			{ position: 'asc' },
			{ subPosition: 'asc' },
		],
		select: {
			id: true,
			label: true,
			position: true,
			positionEnd: true,
			subPosition: true,
			panel: { select: { label: true } },
		},
	})
	const rooms = await prisma.room.findMany({
		where: { ownerId: userId },
		orderBy: { name: 'asc' },
		select: { name: true },
	})
	return {
		breakerOptions: breakers.map((b) => ({
			id: b.id,
			label: `${b.panel.label} · ${breakerSlotName(b)}${b.label ? ` · ${b.label}` : ''}`,
		})),
		roomNames: rooms.map((room) => room.name),
	}
}

/** Adds a fixture to a breaker, or to none when its circuit isn't known. */
export async function createFixture(
	userId: string,
	{
		breakerId,
		name,
		room,
		watts,
	}: {
		breakerId: string | null
		name: unknown
		room?: unknown
		watts?: unknown
	},
): Promise<ServiceResult<{ id: string }>> {
	const parsedName = FixtureNameSchema.safeParse(name)
	if (!parsedName.success) return invalidField('name', parsedName.error)
	const parsedRoom = FixtureRoomSchema.safeParse(room)
	if (!parsedRoom.success) return invalidField('room', parsedRoom.error)
	const parsedWatts = FixtureWattsSchema.safeParse(watts)
	if (!parsedWatts.success) return invalidField('watts', parsedWatts.error)
	if (breakerId !== null) {
		const breaker = await findFixtureBreaker(userId, breakerId)
		if (!breaker.ok) return breaker
	}
	const fixture = await prisma.fixture.create({
		data: {
			name: parsedName.data,
			...fixturePlace(userId, breakerId),
			watts: parsedWatts.data,
			roomId: await resolveRoomId(userId, parsedRoom.data),
		},
		select: { id: true },
	})
	return ok(fixture)
}

/**
 * Renames a fixture and/or moves it to another of the user's breakers, or to
 * no breaker when `breakerId` is null. `room`
 * is a room's name: a new name creates the room, blank takes the fixture out of
 * its room, and leaving it out keeps the room as it is. `watts` works the same
 * way. Pass
 * `onBreakerId` to only change a fixture that's on that breaker.
 */
export async function updateFixture(
	userId: string,
	{
		fixtureId,
		name,
		breakerId,
		room,
		watts,
		onBreakerId,
	}: {
		fixtureId: string
		name: unknown
		room?: unknown
		watts?: unknown
		breakerId: string | null
		onBreakerId?: string
	},
): Promise<ServiceResult> {
	const parsedName = FixtureNameSchema.safeParse(name)
	if (!parsedName.success) return invalidField('name', parsedName.error)
	const parsedRoom = FixtureRoomSchema.safeParse(room)
	if (!parsedRoom.success) return invalidField('room', parsedRoom.error)
	const parsedWatts = FixtureWattsSchema.safeParse(watts)
	if (!parsedWatts.success) return invalidField('watts', parsedWatts.error)
	if (breakerId !== null) {
		const target = await findFixtureBreaker(userId, breakerId)
		if (!target.ok) return target
	}
	// Checked first so a bad fixture id doesn't leave a new, empty room behind
	const fixture = await prisma.fixture.findFirst({
		where: fixtureScope(userId, fixtureId, onBreakerId),
		select: { id: true },
	})
	if (!fixture) return fail('Fixture not found', 404)
	const { count } = await prisma.fixture.updateMany({
		where: fixtureScope(userId, fixtureId, onBreakerId),
		data: {
			name: parsedName.data,
			...fixturePlace(userId, breakerId),
			watts: parsedWatts.data,
			roomId: await resolveRoomId(userId, parsedRoom.data),
		},
	})
	if (count === 0) return fail('Fixture not found', 404)
	return ok(null)
}

export async function deleteFixture(
	userId: string,
	{ fixtureId, onBreakerId }: { fixtureId: string; onBreakerId?: string },
): Promise<ServiceResult> {
	const { count } = await prisma.fixture.deleteMany({
		where: fixtureScope(userId, fixtureId, onBreakerId),
	})
	if (count === 0) return fail('Fixture not found', 404)
	return ok(null)
}

function fixtureScope(userId: string, fixtureId: string, onBreakerId?: string) {
	return {
		id: fixtureId,
		...ownFixtures(userId),
		...(onBreakerId ? { breakerId: onBreakerId } : {}),
	}
}

// Circuit mapping

/**
 * Records what one breaker powers, as found by switching it off: ticked
 * fixtures move to it from wherever they were, ones that were on it and aren't
 * ticked go back to having no breaker, and newly found ones are added.
 */
export async function mapBreaker(
	userId: string,
	{
		panelId,
		breakerId,
		...input
	}: { panelId: string; breakerId: string } & Record<
		keyof z.input<typeof MapBreakerSchema>,
		unknown
	>,
): Promise<ServiceResult> {
	const parsed = MapBreakerSchema.safeParse(input)
	if (!parsed.success) return invalid(parsed.error)
	const { label, fixtureIds, previousFixtureIds, newFixtures } = parsed.data

	const breaker = await findFixtureBreaker(userId, breakerId, panelId)
	if (!breaker.ok) return breaker

	// One at a time, so two new fixtures can share a new room
	const created = []
	for (const { name, room } of newFixtures) {
		created.push({
			name,
			...fixturePlace(userId, breakerId),
			roomId: await resolveRoomId(userId, room),
		})
	}
	await prisma.$transaction([
		prisma.fixture.updateMany({
			where: {
				id: { in: previousFixtureIds, notIn: fixtureIds },
				breakerId,
			},
			data: fixturePlace(userId, null),
		}),
		prisma.fixture.updateMany({
			where: { id: { in: fixtureIds }, ...ownFixtures(userId) },
			data: fixturePlace(userId, breakerId),
		}),
		prisma.fixture.createMany({ data: created }),
		prisma.breaker.update({
			where: { id: breakerId },
			data: { label, mappedAt: new Date() },
		}),
	])
	return ok(null)
}

export function invalidField(field: string, error: z.ZodError): ServiceFailure {
	return {
		ok: false,
		status: 400,
		fieldErrors: { [field]: error.issues.map((issue) => issue.message) },
		formErrors: [],
	}
}

// Rooms

/**
 * The user's room with this name, ignoring case, so "kitchen" and "Kitchen"
 * are one room. SQLite's own comparison is case-sensitive, and a home has few
 * enough rooms to compare here.
 */
async function findRoomByName(userId: string, name: string) {
	const rooms = await prisma.room.findMany({
		where: { ownerId: userId },
		select: { id: true, name: true },
	})
	return rooms.find((room) => room.name.toLowerCase() === name.toLowerCase())
}

async function findOrCreateRoom(userId: string, name: string) {
	return (
		(await findRoomByName(userId, name)) ??
		// An upsert, in case another request just created it
		(await prisma.room.upsert({
			where: { ownerId_name: { ownerId: userId, name } },
			create: { ownerId: userId, name },
			update: {},
			select: { id: true, name: true },
		}))
	)
}

/** The `roomId` to save for a room name; undefined leaves it unchanged. */
async function resolveRoomId(userId: string, name: string | undefined) {
	if (name === undefined) return undefined
	if (name === '') return null
	return (await findOrCreateRoom(userId, name)).id
}

function roomExists(name: string): ServiceFailure {
	return {
		ok: false,
		status: 409,
		fieldErrors: { name: [`You already have a room called ${name}`] },
		formErrors: [],
	}
}

export async function createRoom(
	userId: string,
	{ name }: { name: unknown },
): Promise<ServiceResult<{ id: string }>> {
	const parsedName = RoomNameSchema.safeParse(name)
	if (!parsedName.success) return invalidField('name', parsedName.error)
	const existing = await findRoomByName(userId, parsedName.data)
	if (existing) return roomExists(existing.name)
	const room = await findOrCreateRoom(userId, parsedName.data)
	return ok({ id: room.id })
}

export async function renameRoom(
	userId: string,
	{ roomId, name }: { roomId: string; name: unknown },
): Promise<ServiceResult> {
	const parsedName = RoomNameSchema.safeParse(name)
	if (!parsedName.success) return invalidField('name', parsedName.error)
	const existing = await findRoomByName(userId, parsedName.data)
	if (existing && existing.id !== roomId) return roomExists(existing.name)
	try {
		const { count } = await prisma.room.updateMany({
			where: { id: roomId, ownerId: userId },
			data: { name: parsedName.data },
		})
		if (count === 0) return fail('Room not found', 404)
	} catch (error) {
		if (isUniqueConstraintError(error)) return roomExists(parsedName.data)
		throw error
	}
	return ok(null)
}

/** Deletes a room. Its fixtures stay on their breakers, without a room. */
export async function deleteRoom(
	userId: string,
	roomId: string,
): Promise<ServiceResult> {
	const { count } = await prisma.room.deleteMany({
		where: { id: roomId, ownerId: userId },
	})
	if (count === 0) return fail('Room not found', 404)
	return ok(null)
}

/** Puts several of the user's fixtures in a room at once. */
export async function assignFixturesToRoom(
	userId: string,
	{ roomId, fixtureIds }: { roomId: string; fixtureIds: string[] },
): Promise<ServiceResult> {
	const room = await prisma.room.findFirst({
		where: { id: roomId, ownerId: userId },
		select: { id: true },
	})
	if (!room) return fail('Room not found', 404)
	const { count } = await prisma.fixture.updateMany({
		where: { id: { in: fixtureIds }, ...ownFixtures(userId) },
		data: { roomId: room.id },
	})
	if (count === 0) return fail('Fixture not found', 404)
	return ok(null)
}
