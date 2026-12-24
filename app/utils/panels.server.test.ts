import { describe, expect, test } from 'vite-plus/test'
import { createPanel, createUser } from '#tests/db-utils.ts'
import { prisma } from './db.server.ts'
import {
	assignFixturesToRoom,
	changeBreaker,
	createFixture,
	createRoom,
	deleteRoom,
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
