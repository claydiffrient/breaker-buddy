import { describe, expect, test } from 'vite-plus/test'
import { createPanel, createUser } from '#tests/db-utils.ts'
import { prisma } from './db.server.ts'
import { changeBreaker, updatePanel } from './panels.server.ts'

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
