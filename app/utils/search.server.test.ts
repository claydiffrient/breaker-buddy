import { beforeEach, describe, expect, test } from 'vite-plus/test'
import { createPanel, createUser } from '#tests/db-utils.ts'
import { prisma } from './db.server.ts'
import { searchPanels } from './search.server.ts'

async function insertUser() {
	const user = await prisma.user.create({
		data: { ...createUser(), roles: { connect: { name: 'user' } } },
		select: { id: true },
	})
	return user.id
}

async function search(userId: string, query: string) {
	const { panels, breakers, fixtures } = await searchPanels(userId, query)
	return {
		panels: panels.map((panel) => panel.label),
		breakers: breakers.map((breaker) => breaker.label),
		fixtures: fixtures.map((fixture) => fixture.name),
	}
}

describe('searchPanels', () => {
	let userId: string

	beforeEach(async () => {
		userId = await insertUser()
		const garage = await prisma.panel.create({
			data: {
				...createPanel(),
				label: 'Garage',
				location: 'Back wall',
				ownerId: userId,
				breakers: {
					create: {
						position: 1,
						amperage: 15,
						label: 'Lights',
						fixtures: { create: { name: 'Workbench light' } },
					},
				},
			},
		})
		await prisma.panel.create({
			data: {
				...createPanel(),
				label: 'Main',
				location: 'Basement',
				ownerId: userId,
				breakers: {
					create: [
						{
							position: 1,
							amperage: 20,
							label: 'Kitchen',
							gfci: true,
							fixtures: {
								create: [{ name: 'Disposal' }, { name: 'Éclair oven 100%' }],
							},
						},
						{
							position: 2,
							positionEnd: 4,
							poles: 2,
							amperage: 60,
							type: 'SUBPANEL_FEEDER',
							label: 'Feeder',
							subpanelId: garage.id,
						},
						{
							position: 3,
							amperage: 15,
							label: "Kid's room",
							fixtures: { create: { name: 'Closet light' } },
						},
					],
				},
			},
		})
	})

	test('finds a fixture with its breaker and panel', async () => {
		const { fixtures } = await searchPanels(userId, ' disposal ')
		expect(fixtures).toMatchObject([
			{
				name: 'Disposal',
				breaker: {
					position: 1,
					label: 'Kitchen',
					panel: { label: 'Main', location: 'Basement' },
				},
			},
		])
	})

	test('a breaker or panel name alone doesn’t list what it powers', async () => {
		expect(await search(userId, 'kitchen')).toEqual({
			panels: [],
			breakers: ['Kitchen'],
			fixtures: [],
		})
	})

	test('other words can match the breaker, panel or location', async () => {
		expect((await search(userId, 'light')).fixtures).toEqual([
			'Workbench light',
			'Closet light',
		])
		expect((await search(userId, 'garage light')).fixtures).toEqual([
			'Workbench light',
		])
		expect((await search(userId, 'light basement')).fixtures).toEqual([
			'Closet light',
		])
		expect((await search(userId, 'garage disposal')).fixtures).toEqual([])
	})

	test('finds breakers by protection and by the panel they feed', async () => {
		expect((await search(userId, 'gfci')).breakers).toEqual(['Kitchen'])
		expect(await search(userId, 'garage')).toEqual({
			panels: ['Garage'],
			breakers: ['Feeder'],
			fixtures: [],
		})
	})

	test('finds panels and breakers by their notes', async () => {
		await prisma.panel.updateMany({
			where: { ownerId: userId, label: 'Main' },
			data: { notes: 'Shutoff outside' },
		})
		await prisma.breaker.updateMany({
			where: { panel: { ownerId: userId }, label: 'Kitchen' },
			data: { notes: 'Shared neutral' },
		})
		expect((await search(userId, 'shutoff')).panels).toEqual(['Main'])
		expect((await search(userId, 'neutral')).breakers).toEqual(['Kitchen'])
	})

	test('ignores accented case and curly apostrophes, and has no wildcards', async () => {
		expect((await search(userId, 'éclair')).fixtures).toHaveLength(1)
		expect((await search(userId, 'KID’S')).breakers).toEqual(["Kid's room"])
		expect((await search(userId, '%')).fixtures).toEqual(['Éclair oven 100%'])
	})

	test('finds fixtures by room', async () => {
		await prisma.fixture.updateMany({
			where: { name: 'Closet light', breaker: { panel: { ownerId: userId } } },
			data: {
				roomId: (
					await prisma.room.create({
						data: { name: 'Nursery', ownerId: userId },
					})
				).id,
			},
		})
		const { fixtures } = await searchPanels(userId, 'nursery')
		expect(fixtures).toMatchObject([
			{ name: 'Closet light', room: { name: 'Nursery' } },
		])
		expect((await search(userId, 'nursery disposal')).fixtures).toEqual([])
	})

	test('finds a fixture whose breaker isn’t known yet, for its owner', async () => {
		await prisma.fixture.create({
			data: { name: 'Sump pump', ownerId: userId },
		})
		const { fixtures, unmapped } = await searchPanels(userId, 'sump')
		expect(fixtures).toEqual([])
		expect(unmapped).toMatchObject([{ name: 'Sump pump' }])
		expect((await searchPanels(await insertUser(), 'sump')).unmapped).toEqual(
			[],
		)
	})

	test('finds nothing for blank text or in another user’s panels', async () => {
		const nothing = { panels: [], breakers: [], fixtures: [], unmapped: [] }
		expect(await searchPanels(userId, '  ')).toEqual(nothing)
		expect(await searchPanels(await insertUser(), 'disposal')).toEqual(nothing)
	})
})
