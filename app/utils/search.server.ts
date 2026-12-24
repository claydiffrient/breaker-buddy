import { breakerProtection } from './breaker-rules.ts'
import { prisma } from './db.server.ts'

const panelSelect = {
	id: true,
	label: true,
	location: true,
	notes: true,
} as const

/**
 * Finds a user's panels, breakers and fixtures by text, for the search page
 * and the MCP `search` tool.
 *
 * Every word has to appear somewhere, and at least one of them in the thing
 * itself, so "kitchen disposal" finds the disposal on the Kitchen breaker
 * while "kitchen" alone doesn't list everything that breaker powers.
 *
 * It matches in memory rather than with SQL `LIKE`, which ignores case only
 * for ASCII and treats % and _ as wildcards. One user's panels are few enough
 * to read whole.
 */
export async function searchPanels(userId: string, query: string) {
	const words = normalize(query).split(/\s+/).filter(Boolean)
	if (words.length === 0) {
		return { panels: [], breakers: [], fixtures: [], unmapped: [] }
	}

	const allPanels = await prisma.panel.findMany({
		where: { ownerId: userId },
		orderBy: { label: 'asc' },
		select: {
			...panelSelect,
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
					isOccupied: true,
					gfci: true,
					afci: true,
					notes: true,
					subpanel: { select: { id: true, label: true } },
					fixtures: {
						orderBy: { name: 'asc' },
						select: {
							id: true,
							name: true,
							watts: true,
							room: { select: { name: true } },
						},
					},
				},
			},
		},
	})

	const matches = (own: Text[], context: Text[] = []) => {
		const ownText = normalize(own.filter(Boolean).join('\n'))
		const allText = `${ownText}\n${normalize(context.filter(Boolean).join('\n'))}`
		return (
			words.some((word) => ownText.includes(word)) &&
			words.every((word) => allText.includes(word))
		)
	}

	const panels = allPanels
		.filter((panel) => matches([panel.label, panel.location, panel.notes]))
		.map(({ breakers: _, ...panel }) => panel)
	const allBreakers = allPanels.flatMap(({ breakers, ...panel }) =>
		breakers.map((breaker) => ({ ...breaker, panel })),
	)
	const breakers = allBreakers.filter(({ panel, ...breaker }) =>
		matches(
			[
				breaker.label,
				breaker.subpanel?.label,
				breakerProtection(breaker)?.long,
				breaker.notes,
			],
			[panel.label, panel.location],
		),
	)
	const fixtures = allBreakers
		.flatMap(({ fixtures, ...breaker }) =>
			fixtures.map((fixture) => ({ ...fixture, breaker })),
		)
		.filter(({ name, room, breaker }) =>
			matches(
				[name, room?.name],
				[breaker.label, breaker.panel.label, breaker.panel.location],
			),
		)
	// Fixtures whose breaker isn't known yet
	const unmapped = (
		await prisma.fixture.findMany({
			where: { ownerId: userId, breakerId: null },
			orderBy: { name: 'asc' },
			select: { id: true, name: true, room: { select: { name: true } } },
		})
	).filter(({ name, room }) => matches([name, room?.name]))
	return { panels, breakers, fixtures, unmapped }
}

type Text = string | null | undefined

/** Lower case, with curly apostrophes made straight: phones type "’". */
function normalize(text: string) {
	return text.toLowerCase().replaceAll('’', "'")
}
