import { expect, test } from 'vite-plus/test'
import { createPanel, createUser } from '#tests/db-utils.ts'
import { prisma } from './db.server.ts'
import { updatePanel } from './panels.server.ts'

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
