import { beforeEach, describe, expect, test } from 'vite-plus/test'
import { prisma } from '#app/utils/db.server.ts'
import {
	createUser,
	createPanel,
	createBreaker,
	createFixture,
} from '#tests/db-utils.ts'

describe('Panel Model', () => {
	let userId: string

	beforeEach(async () => {
		// Create a test user for each test
		const userData = createUser()
		const user = await prisma.user.create({
			data: {
				...userData,
				roles: { connect: { name: 'user' } },
			},
		})
		userId = user.id
	})

	test('creates a panel with all required fields', async () => {
		const panelData = createPanel()

		const panel = await prisma.panel.create({
			data: {
				...panelData,
				ownerId: userId,
			},
		})

		expect(panel).toMatchObject({
			id: expect.any(String),
			label: panelData.label,
			orientation: panelData.orientation,
			rows: panelData.rows,
			breakerCount: panelData.breakerCount,
			layout: panelData.layout,
			panelAmperage: panelData.panelAmperage,
			defaultBreakerSize: panelData.defaultBreakerSize,
			ownerId: userId,
			createdAt: expect.any(Date),
			updatedAt: expect.any(Date),
		})
	})

	test('panel belongs to user relationship works', async () => {
		const panelData = createPanel()

		const panel = await prisma.panel.create({
			data: {
				...panelData,
				ownerId: userId,
			},
			include: {
				owner: true,
			},
		})

		expect(panel.owner).toMatchObject({
			id: userId,
			username: expect.any(String),
			email: expect.any(String),
		})
	})

	test('user can have multiple panels', async () => {
		const panel1Data = createPanel()
		const panel2Data = createPanel()

		await prisma.panel.create({
			data: { ...panel1Data, ownerId: userId },
		})

		await prisma.panel.create({
			data: { ...panel2Data, ownerId: userId },
		})

		const userWithPanels = await prisma.user.findUnique({
			where: { id: userId },
			include: { panels: true },
		})

		expect(userWithPanels?.panels).toHaveLength(2)
		expect(userWithPanels?.panels[0]).toMatchObject({
			label: panel1Data.label,
			ownerId: userId,
		})
		expect(userWithPanels?.panels[1]).toMatchObject({
			label: panel2Data.label,
			ownerId: userId,
		})
	})

	test('panel cascade delete removes panel when user is deleted', async () => {
		const panelData = createPanel()

		const panel = await prisma.panel.create({
			data: {
				...panelData,
				ownerId: userId,
			},
		})

		// Delete the user
		await prisma.user.delete({
			where: { id: userId },
		})

		// Panel should be deleted due to cascade
		const deletedPanel = await prisma.panel.findUnique({
			where: { id: panel.id },
		})

		expect(deletedPanel).toBeNull()
	})

	test('panel can have breakers relationship', async () => {
		const panelData = createPanel()

		const panel = await prisma.panel.create({
			data: {
				...panelData,
				ownerId: userId,
			},
		})

		const breakerData = createBreaker()
		const breaker = await prisma.breaker.create({
			data: {
				...breakerData,
				panelId: panel.id,
			},
		})

		const panelWithBreakers = await prisma.panel.findUnique({
			where: { id: panel.id },
			include: { breakers: true },
		})

		expect(panelWithBreakers?.breakers).toHaveLength(1)
		expect(panelWithBreakers?.breakers[0]).toMatchObject({
			id: breaker.id,
			panelId: panel.id,
		})
	})

	test('breaker belongs to panel relationship works', async () => {
		const panelData = createPanel()

		const panel = await prisma.panel.create({
			data: {
				...panelData,
				ownerId: userId,
			},
		})

		const breakerData = createBreaker()
		const breaker = await prisma.breaker.create({
			data: {
				...breakerData,
				panelId: panel.id,
			},
			include: {
				panel: true,
			},
		})

		expect(breaker.panel).toMatchObject({
			id: panel.id,
			label: panelData.label,
			ownerId: userId,
		})
	})

	test('breaker cascade delete removes breakers when panel is deleted', async () => {
		const panelData = createPanel()

		const panel = await prisma.panel.create({
			data: {
				...panelData,
				ownerId: userId,
			},
		})

		const breakerData = createBreaker()
		const breaker = await prisma.breaker.create({
			data: {
				...breakerData,
				panelId: panel.id,
			},
		})

		// Delete the panel
		await prisma.panel.delete({
			where: { id: panel.id },
		})

		// Breaker should be deleted due to cascade
		const deletedBreaker = await prisma.breaker.findUnique({
			where: { id: breaker.id },
		})

		expect(deletedBreaker).toBeNull()
	})

	test('breaker can have fixtures relationship', async () => {
		const panelData = createPanel()

		const panel = await prisma.panel.create({
			data: {
				...panelData,
				ownerId: userId,
			},
		})

		const breakerData = createBreaker()
		const breaker = await prisma.breaker.create({
			data: {
				...breakerData,
				panelId: panel.id,
			},
		})

		const fixtureData = createFixture()
		const fixture = await prisma.fixture.create({
			data: {
				...fixtureData,
				breakerId: breaker.id,
			},
		})

		const breakerWithFixtures = await prisma.breaker.findUnique({
			where: { id: breaker.id },
			include: { fixtures: true },
		})

		expect(breakerWithFixtures?.fixtures).toHaveLength(1)
		expect(breakerWithFixtures?.fixtures[0]).toMatchObject({
			id: fixture.id,
			breakerId: breaker.id,
		})
	})

	test('fixture belongs to breaker relationship works', async () => {
		const panelData = createPanel()

		const panel = await prisma.panel.create({
			data: {
				...panelData,
				ownerId: userId,
			},
		})

		const breakerData = createBreaker()
		const breaker = await prisma.breaker.create({
			data: {
				...breakerData,
				panelId: panel.id,
			},
		})

		const fixtureData = createFixture()
		const fixture = await prisma.fixture.create({
			data: {
				...fixtureData,
				breakerId: breaker.id,
			},
			include: {
				breaker: true,
			},
		})

		expect(fixture.breaker).toMatchObject({
			id: breaker.id,
			panelId: panel.id,
		})
	})

	test('fixture cascade delete removes fixtures when breaker is deleted', async () => {
		const panelData = createPanel()

		const panel = await prisma.panel.create({
			data: {
				...panelData,
				ownerId: userId,
			},
		})

		const breakerData = createBreaker()
		const breaker = await prisma.breaker.create({
			data: {
				...breakerData,
				panelId: panel.id,
			},
		})

		const fixtureData = createFixture()
		const fixture = await prisma.fixture.create({
			data: {
				...fixtureData,
				breakerId: breaker.id,
			},
		})

		// Delete the breaker
		await prisma.breaker.delete({
			where: { id: breaker.id },
		})

		// Fixture should be deleted due to cascade
		const deletedFixture = await prisma.fixture.findUnique({
			where: { id: fixture.id },
		})

		expect(deletedFixture).toBeNull()
	})

	test('full cascade delete: user -> panels -> breakers -> fixtures', async () => {
		const panelData = createPanel()

		const panel = await prisma.panel.create({
			data: {
				...panelData,
				ownerId: userId,
			},
		})

		const breakerData = createBreaker()
		const breaker = await prisma.breaker.create({
			data: {
				...breakerData,
				panelId: panel.id,
			},
		})

		const fixtureData = createFixture()
		const fixture = await prisma.fixture.create({
			data: {
				...fixtureData,
				breakerId: breaker.id,
			},
		})

		// Delete the user - should cascade delete everything
		await prisma.user.delete({
			where: { id: userId },
		})

		// Everything should be deleted
		const deletedPanel = await prisma.panel.findUnique({
			where: { id: panel.id },
		})
		const deletedBreaker = await prisma.breaker.findUnique({
			where: { id: breaker.id },
		})
		const deletedFixture = await prisma.fixture.findUnique({
			where: { id: fixture.id },
		})

		expect(deletedPanel).toBeNull()
		expect(deletedBreaker).toBeNull()
		expect(deletedFixture).toBeNull()
	})

	test('a slot holds one whole breaker or the two halves of a tandem', async () => {
		const panel = await prisma.panel.create({
			data: { ...createPanel(), breakerCount: 20, ownerId: userId },
		})
		const breaker = (position: number, subPosition = '') => ({
			panelId: panel.id,
			position,
			amperage: 20,
			subPosition,
			type: subPosition ? 'TANDEM_VERTICAL' : 'SINGLE_POLE',
		})

		await prisma.breaker.create({ data: breaker(1) })
		await expect(prisma.breaker.create({ data: breaker(1) })).rejects.toThrow(
			/Unique constraint/,
		)

		await prisma.breaker.create({ data: breaker(3, 'A') })
		await prisma.breaker.create({ data: breaker(3, 'B') })
		await expect(
			prisma.breaker.create({ data: breaker(3, 'A') }),
		).rejects.toThrow(/Unique constraint/)
	})

	test('deleting a subpanel disconnects its feeder breaker', async () => {
		const main = await prisma.panel.create({
			data: { ...createPanel(), breakerCount: 20, ownerId: userId },
		})
		const garage = await prisma.panel.create({
			data: { ...createPanel(), ownerId: userId },
		})
		const feeder = await prisma.breaker.create({
			data: {
				panelId: main.id,
				position: 1,
				positionEnd: 3,
				poles: 2,
				amperage: 60,
				type: 'SUBPANEL_FEEDER',
				subpanelId: garage.id,
			},
		})

		await prisma.panel.delete({ where: { id: garage.id } })

		expect(
			await prisma.breaker.findUnique({ where: { id: feeder.id } }),
		).toMatchObject({ subpanelId: null })
	})
})
