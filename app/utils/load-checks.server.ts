import { prisma } from './db.server.ts'
import { checkPanel, estimateLoad } from './load-checks.ts'

/**
 * A panel's size warnings and load estimate. Reads all of the user's panels,
 * because a panel's load includes the panels it feeds.
 */
export async function getPanelChecks(userId: string, panelId: string) {
	const panels = await prisma.panel.findMany({
		where: { ownerId: userId },
		select: {
			id: true,
			label: true,
			panelAmperage: true,
			floorArea: true,
			breakers: {
				orderBy: [{ position: 'asc' }, { subPosition: 'asc' }],
				select: {
					id: true,
					position: true,
					positionEnd: true,
					subPosition: true,
					type: true,
					amperage: true,
					label: true,
					subpanel: { select: { id: true, label: true } },
					fixtures: {
						orderBy: { name: 'asc' },
						select: { name: true, watts: true },
					},
				},
			},
		},
	})
	const unmapped = await prisma.fixture.findMany({
		where: { ownerId: userId, breakerId: null },
		orderBy: { name: 'asc' },
		select: { name: true },
	})
	const panel = panels.find((p) => p.id === panelId)
	return {
		warnings: panel ? checkPanel(panel, panels) : [],
		loadEstimate: estimateLoad(panelId, panels, unmapped),
	}
}
