import { describe, expect, test } from 'vite-plus/test'
import { createPanel, createUser } from '#tests/db-utils.ts'
import { prisma } from './db.server.ts'
import {
	assignFixturesToRoom,
	changeBreaker,
	createFixture,
	createRoom,
	deleteRoom,
	moveBreaker,
	placeBreakers,
	fillPanel,
	mapBreaker,
	renameRoom,
	updateFixture,
	updatePanel,
} from './panels.server.ts'

test('a panel’s layout can’t change while it has a 2-pole breaker', async () => {
	const user = await prisma.user.create({
		data: { ...createUser(), roles: { connect: { name: 'user' } } },
		select: { id: true },
	})
	const panelData = { ...createPanel(), breakerCount: 6 }
	const panel = await prisma.panel.create({
		data: {
			...panelData,
			ownerId: user.id,
			breakers: {
				create: {
					type: 'DOUBLE_POLE',
					poles: 2,
					position: 1,
					positionEnd: 3,
					amperage: 30,
				},
			},
		},
		select: { id: true },
	})

	const result = await updatePanel(user.id, panel.id, {
		...panelData,
		layout: 'Sequential',
	})

	expect(result).toMatchObject({
		ok: false,
		fieldErrors: {
			layout: [
				'Remove this panel’s 2-pole breakers before changing its layout',
			],
		},
	})
	expect(
		await prisma.panel.findUniqueOrThrow({ where: { id: panel.id } }),
	).toMatchObject({ layout: 'Odd | Even' })
})

describe('changing a tandem half’s type', () => {
	async function createTandemPair() {
		const user = await prisma.user.create({
			data: { ...createUser(), roles: { connect: { name: 'user' } } },
			select: { id: true },
		})
		const half = {
			type: 'TANDEM_VERTICAL',
			position: 5,
			amperage: 15,
		}
		const panel = await prisma.panel.create({
			data: {
				...createPanel(),
				breakerCount: 20,
				ownerId: user.id,
				breakers: {
					create: [
						{ ...half, subPosition: 'A', label: 'Hall' },
						{
							...half,
							subPosition: 'B',
							label: 'Bath',
							fixtures: { create: { name: 'Fan' } },
						},
					],
				},
			},
			select: { id: true, breakers: { orderBy: { subPosition: 'asc' } } },
		})
		const update = (type: string, subPosition: string) =>
			changeBreaker(user.id, panel.id, {
				intent: 'update',
				breakerId: panel.breakers[0]!.id,
				label: 'Hall',
				amperage: 15,
				type,
				subPosition,
			})
		const halves = () =>
			prisma.breaker.findMany({
				where: { panelId: panel.id },
				orderBy: { subPosition: 'asc' },
				select: {
					type: true,
					label: true,
					_count: { select: { fixtures: true } },
				},
			})
		return { update, halves }
	}

	test('changes the other half with it and keeps its fixtures', async () => {
		const { update, halves } = await createTandemPair()
		expect(await update('TANDEM_HORIZONTAL', 'A')).toMatchObject({ ok: true })
		expect(await halves()).toEqual([
			{ type: 'TANDEM_HORIZONTAL', label: 'Hall', _count: { fixtures: 0 } },
			{ type: 'TANDEM_HORIZONTAL', label: 'Bath', _count: { fixtures: 1 } },
		])
	})

	test('changes neither half when the change is refused', async () => {
		const { update, halves } = await createTandemPair()
		expect(await update('TANDEM_HORIZONTAL', 'B')).toMatchObject({ ok: false })
		expect(await update('SINGLE_POLE', '')).toMatchObject({ ok: false })
		expect((await halves()).map((half) => half.type)).toEqual([
			'TANDEM_VERTICAL',
			'TANDEM_VERTICAL',
		])
	})
})

describe('moving breakers', () => {
	async function createPanelToRearrange() {
		const user = await prisma.user.create({
			data: { ...createUser(), roles: { connect: { name: 'user' } } },
			select: { id: true },
		})
		const panel = await prisma.panel.create({
			data: {
				...createPanel(),
				breakerCount: 12,
				ownerId: user.id,
				breakers: {
					create: [
						{
							label: 'Dryer',
							type: 'DOUBLE_POLE',
							poles: 2,
							position: 1,
							positionEnd: 3,
							amperage: 30,
							fixtures: { create: { name: 'Dryer' } },
						},
						{ label: 'Hall', position: 5, amperage: 15 },
						{
							label: 'Bath',
							position: 7,
							amperage: 20,
							fixtures: { create: { name: 'Fan' } },
						},
					],
				},
			},
			select: { id: true, breakers: { orderBy: { position: 'asc' } } },
		})
		const slots = () =>
			prisma.breaker.findMany({
				where: { panelId: panel.id },
				orderBy: { position: 'asc' },
				select: {
					id: true,
					label: true,
					position: true,
					positionEnd: true,
					fixtures: { select: { name: true } },
				},
			})
		const [dryer, hall, bath] = panel.breakers.map((b) => b.id)
		return {
			user,
			panel,
			dryer: dryer!,
			hall: hall!,
			bath: bath!,
			slots,
		}
	}

	test('swaps breakers and keeps their ids and fixtures', async () => {
		const { user, dryer, hall, bath, slots } = await createPanelToRearrange()
		expect(
			await moveBreaker(user.id, { breakerId: dryer, position: 5 }),
		).toMatchObject({ ok: true })
		expect(await slots()).toEqual([
			{
				id: hall,
				label: 'Hall',
				position: 1,
				positionEnd: null,
				fixtures: [],
			},
			{
				id: bath,
				label: 'Bath',
				position: 3,
				positionEnd: null,
				fixtures: [{ name: 'Fan' }],
			},
			{
				id: dryer,
				label: 'Dryer',
				position: 5,
				positionEnd: 7,
				fixtures: [{ name: 'Dryer' }],
			},
		])
	})

	test('changes nothing when places overlap or don’t parse', async () => {
		const { user, panel, dryer, hall, slots } = await createPanelToRearrange()
		const before = await slots()
		const place = (id: string, position: number) => ({
			id,
			position,
			positionEnd: null,
			subPosition: '',
		})
		// Bath is still in slot 7
		expect(
			await placeBreakers(user.id, panel.id, [place(hall, 7)]),
		).toMatchObject({ ok: false, status: 409 })
		// A 2-pole breaker can't lose its second slot
		expect(
			await placeBreakers(user.id, panel.id, [place(dryer, 9)]),
		).toMatchObject({ ok: false, status: 409 })
		for (const input of [null, [], [place(hall, 9), place(hall, 10)]]) {
			expect(await placeBreakers(user.id, panel.id, input)).toMatchObject({
				ok: false,
				status: 400,
			})
		}
		expect(await slots()).toEqual(before)
	})

	test('only reaches the owner’s panels, and one panel at a time', async () => {
		const mine = await createPanelToRearrange()
		const theirs = await createPanelToRearrange()
		const before = await theirs.slots()
		const placements = [
			{ id: theirs.hall, position: 9, positionEnd: null, subPosition: '' },
		]
		expect(
			await moveBreaker(mine.user.id, { breakerId: theirs.hall, position: 9 }),
		).toMatchObject({ ok: false, status: 404 })
		expect(
			await placeBreakers(mine.user.id, theirs.panel.id, placements),
		).toMatchObject({ ok: false, status: 404 })
		expect(
			await placeBreakers(mine.user.id, mine.panel.id, placements),
		).toMatchObject({ ok: false, status: 409 })
		expect(await theirs.slots()).toEqual(before)
	})
})

async function createUserWithBreaker() {
	const user = await prisma.user.create({
		data: {
			...createUser(),
			roles: { connect: { name: 'user' } },
			panels: {
				create: {
					...createPanel(),
					breakers: { create: { position: 1, amperage: 20 } },
				},
			},
		},
		select: {
			id: true,
			panels: { select: { breakers: { select: { id: true } } } },
		},
	})
	return { userId: user.id, breakerId: user.panels[0]!.breakers[0]!.id }
}

async function roomOf(fixtureId: string) {
	const { room } = await prisma.fixture.findUniqueOrThrow({
		where: { id: fixtureId },
		select: { room: { select: { name: true, ownerId: true } } },
	})
	return room
}

async function addFixture(userId: string, breakerId: string, room?: string) {
	const result = await createFixture(userId, { breakerId, name: 'Lamp', room })
	if (!result.ok) throw new Error('Fixture was not created')
	return result.value.id
}

test('naming a room on a fixture reuses the room whatever its case', async () => {
	const { userId, breakerId } = await createUserWithBreaker()
	const first = await addFixture(userId, breakerId, 'Kitchen')
	const second = await addFixture(userId, breakerId, ' kitchen ')

	expect(await roomOf(first)).toMatchObject({ name: 'Kitchen' })
	expect(await roomOf(second)).toMatchObject({ name: 'Kitchen' })
	expect(await prisma.room.count({ where: { ownerId: userId } })).toBe(1)
})

test('updating a fixture keeps its room unless one is given', async () => {
	const { userId, breakerId } = await createUserWithBreaker()
	const fixtureId = await addFixture(userId, breakerId, 'Kitchen')

	await updateFixture(userId, { fixtureId, breakerId, name: 'Oven' })
	expect(await roomOf(fixtureId)).toMatchObject({ name: 'Kitchen' })

	await updateFixture(userId, { fixtureId, breakerId, name: 'Oven', room: '' })
	expect(await roomOf(fixtureId)).toBeNull()
})

test('deleting a room keeps its fixtures', async () => {
	const { userId, breakerId } = await createUserWithBreaker()
	const fixtureId = await addFixture(userId, breakerId, 'Kitchen')
	const room = await prisma.room.findFirstOrThrow({
		where: { ownerId: userId },
	})

	expect(await deleteRoom(userId, room.id)).toMatchObject({ ok: true })
	expect(await roomOf(fixtureId)).toBeNull()
})

test('two rooms can’t share a name, but a room can change its case', async () => {
	const { userId } = await createUserWithBreaker()
	const kitchen = await createRoom(userId, { name: 'Kitchen' })
	const hall = await createRoom(userId, { name: 'Hall' })
	if (!kitchen.ok || !hall.ok) throw new Error('Rooms were not created')

	const taken = { ok: false, status: 409 }
	expect(await createRoom(userId, { name: 'KITCHEN' })).toMatchObject(taken)
	expect(
		await renameRoom(userId, { roomId: hall.value.id, name: 'kitchen' }),
	).toMatchObject(taken)
	expect(
		await renameRoom(userId, { roomId: kitchen.value.id, name: 'kitchen' }),
	).toMatchObject({ ok: true })
})

test('rooms are private to their owner', async () => {
	const mine = await createUserWithBreaker()
	const theirs = await createUserWithBreaker()
	const myFixture = await addFixture(mine.userId, mine.breakerId, 'Kitchen')
	const theirFixture = await addFixture(
		theirs.userId,
		theirs.breakerId,
		'Kitchen',
	)

	// The same name in two homes is two rooms
	expect(await roomOf(myFixture)).toMatchObject({ ownerId: mine.userId })
	expect(await roomOf(theirFixture)).toMatchObject({ ownerId: theirs.userId })

	const theirRoom = await prisma.room.findFirstOrThrow({
		where: { ownerId: theirs.userId },
	})
	const myRoom = await prisma.room.findFirstOrThrow({
		where: { ownerId: mine.userId },
	})
	const notFound = { ok: false, status: 404 }
	const roomId = theirRoom.id
	expect(await renameRoom(mine.userId, { roomId, name: 'Mine' })).toMatchObject(
		notFound,
	)
	expect(await deleteRoom(mine.userId, roomId)).toMatchObject(notFound)
	expect(
		await assignFixturesToRoom(mine.userId, {
			roomId,
			fixtureIds: [myFixture],
		}),
	).toMatchObject(notFound)
	expect(
		await assignFixturesToRoom(mine.userId, {
			roomId: myRoom.id,
			fixtureIds: [theirFixture],
		}),
	).toMatchObject(notFound)
	expect(await roomOf(theirFixture)).toMatchObject({ ownerId: theirs.userId })
})

describe('filling a whole panel', () => {
	const line = {
		subPosition: '',
		type: 'SINGLE_POLE',
		label: '',
		amperage: 20,
		gfci: false,
		afci: false,
	}

	async function createOwnedPanel(breakers: object[] = []) {
		const user = await prisma.user.create({
			data: { ...createUser(), roles: { connect: { name: 'user' } } },
			select: { id: true },
		})
		const panel = await prisma.panel.create({
			data: {
				...createPanel(),
				breakerCount: 8,
				ownerId: user.id,
				breakers: {
					create: breakers.map((b) => ({ amperage: 20, ...b })) as [],
				},
			},
			select: { id: true, breakers: { orderBy: { position: 'asc' } } },
		})
		const saved = () =>
			prisma.breaker.findMany({
				where: { panelId: panel.id },
				orderBy: [{ position: 'asc' }, { subPosition: 'asc' }],
			})
		return { user, panel, saved }
	}

	test('adds and changes breakers together', async () => {
		const { user, panel, saved } = await createOwnedPanel([
			{ position: 1, label: 'Ktchen', isOccupied: true },
		])
		const result = await fillPanel(user.id, panel.id, {
			lines: [
				{
					...line,
					key: '1',
					position: 1,
					breakerId: panel.breakers[0]!.id,
					label: 'Kitchen',
					gfci: true,
				},
				{ ...line, key: '2', position: 2, type: 'DOUBLE_POLE', amperage: 30 },
				{
					...line,
					key: '3',
					position: 3,
					type: 'TANDEM_VERTICAL',
					subPosition: 'A',
					label: 'Hall',
				},
				{
					...line,
					key: '3B',
					position: 3,
					type: 'TANDEM_VERTICAL',
					subPosition: 'B',
					label: 'Spare',
				},
			],
		})
		expect(result).toEqual({ ok: true, value: { added: 3, changed: 1 } })
		expect(await saved()).toMatchObject([
			{ position: 1, label: 'Kitchen', gfci: true, isOccupied: true },
			{ position: 2, positionEnd: 4, poles: 2, amperage: 30, label: null },
			{ position: 3, subPosition: 'A', label: 'Hall', isOccupied: true },
			{ position: 3, subPosition: 'B', label: 'Spare', isOccupied: false },
		])
	})

	test('saves nothing when one line doesn’t fit', async () => {
		const { user, panel, saved } = await createOwnedPanel([{ position: 4 }])
		const result = await fillPanel(user.id, panel.id, {
			lines: [
				{ ...line, key: '1', position: 1, label: 'Kitchen' },
				{ ...line, key: '2', position: 2, type: 'DOUBLE_POLE' },
			],
		})
		expect(result).toMatchObject({
			ok: false,
			fieldErrors: {
				'2': [expect.stringContaining('Slot 4 is already taken')],
			},
		})
		expect(await saved()).toHaveLength(1)
	})

	test('can’t change another user’s breakers', async () => {
		const { user, panel } = await createOwnedPanel()
		const other = await createOwnedPanel([{ position: 1, label: 'Theirs' }])
		const lines = [
			{
				...line,
				key: '1',
				position: 1,
				breakerId: other.panel.breakers[0]!.id,
				label: 'Mine',
			},
		]
		expect(await fillPanel(user.id, panel.id, { lines })).toMatchObject({
			ok: false,
		})
		expect(await fillPanel(user.id, other.panel.id, { lines })).toMatchObject({
			ok: false,
			status: 404,
		})
		expect(await other.saved()).toMatchObject([{ label: 'Theirs' }])
	})

	test('naming a spare puts it in use, and other edits leave that alone', async () => {
		const { user, panel, saved } = await createOwnedPanel([
			{ position: 1, label: 'Spare', isOccupied: false },
			{ position: 2, label: 'Old dryer', isOccupied: false },
		])
		await fillPanel(user.id, panel.id, {
			lines: [
				{
					...line,
					key: '1',
					position: 1,
					breakerId: panel.breakers[0]!.id,
					label: 'Shed',
				},
				{
					...line,
					key: '2',
					position: 2,
					breakerId: panel.breakers[1]!.id,
					label: 'Old dryer',
					amperage: 30,
				},
			],
		})
		expect(await saved()).toMatchObject([
			{ label: 'Shed', isOccupied: true },
			{ label: 'Old dryer', amperage: 30, isOccupied: false },
		])
	})
})

describe('mapping a breaker', () => {
	async function insertHome() {
		const { userId, breakerId } = await createUserWithBreaker()
		const { panelId } = await prisma.breaker.findUniqueOrThrow({
			where: { id: breakerId },
		})
		const other = await prisma.breaker.create({
			data: { panelId, position: 20, amperage: 15 },
		})
		const add = (name: string, on: string | null) =>
			prisma.fixture.create({
				data: on ? { name, breakerId: on } : { name, ownerId: userId },
			})
		return { userId, panelId, breakerId, otherId: other.id, add }
	}

	async function placeOf(id: string) {
		return prisma.fixture.findUniqueOrThrow({
			where: { id },
			select: { breakerId: true, ownerId: true },
		})
	}

	test('moves ticked fixtures onto it and unticked ones off it', async () => {
		const { userId, panelId, breakerId, otherId, add } = await insertHome()
		const found = await add('Disposal', null)
		const misplaced = await add('Fridge', otherId)
		const wrong = await add('Porch light', breakerId)
		// Added in another tab after the form was loaded
		const unseen = await add('Kettle', breakerId)

		expect(
			await mapBreaker(userId, {
				panelId,
				breakerId,
				label: ' Kitchen ',
				fixtureIds: [found.id, misplaced.id],
				previousFixtureIds: [wrong.id],
				newFixtures: [
					{ name: 'Toaster', room: 'Kitchen' },
					{ name: 'Clock', room: 'kitchen' },
					{ name: ' ', room: 'Kitchen' },
				],
			}),
		).toMatchObject({ ok: true })

		const here = { breakerId, ownerId: null }
		expect(await placeOf(found.id)).toEqual(here)
		expect(await placeOf(misplaced.id)).toEqual(here)
		expect(await placeOf(unseen.id)).toEqual(here)
		expect(await placeOf(wrong.id)).toEqual({
			breakerId: null,
			ownerId: userId,
		})
		const breaker = await prisma.breaker.findUniqueOrThrow({
			where: { id: breakerId },
			include: { fixtures: { orderBy: { name: 'asc' } } },
		})
		expect(breaker.fixtures.map((f) => f.name)).toEqual([
			'Clock',
			'Disposal',
			'Fridge',
			'Kettle',
			'Toaster',
		])
		expect(breaker.label).toBe('Kitchen')
		expect(breaker.mappedAt).not.toBeNull()
		expect(await prisma.room.count({ where: { ownerId: userId } })).toBe(1)
	})

	test('can’t touch another user’s breakers or fixtures', async () => {
		const mine = await insertHome()
		const theirs = await insertHome()
		const unmapped = await theirs.add('Lamp', null)
		const mapped = await theirs.add('Oven', theirs.breakerId)
		const input = {
			label: '',
			fixtureIds: [unmapped.id, mapped.id],
			previousFixtureIds: [mapped.id],
			newFixtures: [],
		}

		expect(
			await mapBreaker(mine.userId, {
				...input,
				panelId: theirs.panelId,
				breakerId: theirs.breakerId,
			}),
		).toMatchObject({ ok: false, status: 404 })
		await mapBreaker(mine.userId, {
			...input,
			panelId: mine.panelId,
			breakerId: mine.breakerId,
		})
		expect(await placeOf(unmapped.id)).toEqual({
			breakerId: null,
			ownerId: theirs.userId,
		})
		expect(await placeOf(mapped.id)).toEqual({
			breakerId: theirs.breakerId,
			ownerId: null,
		})
	})
})

test('a fixture without a breaker can be edited and then put on one', async () => {
	const { userId, breakerId } = await createUserWithBreaker()
	const created = await createFixture(userId, { breakerId: null, name: 'Fan' })
	if (!created.ok) throw new Error('Fixture was not created')
	const fixtureId = created.value.id

	await updateFixture(userId, { fixtureId, breakerId: null, name: 'Big fan' })
	expect(
		await prisma.fixture.findUniqueOrThrow({ where: { id: fixtureId } }),
	).toMatchObject({ name: 'Big fan', breakerId: null, ownerId: userId })

	await updateFixture(userId, { fixtureId, breakerId, name: 'Big fan' })
	expect(
		await prisma.fixture.findUniqueOrThrow({ where: { id: fixtureId } }),
	).toMatchObject({ breakerId, ownerId: null })
})
