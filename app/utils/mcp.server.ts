/**
 * The Breaker Buddy MCP server: tools that let an agent read and change one
 * user's panels, breakers and fixtures. A new server is built for each
 * request, bound to the user whose API token signed it, and every change goes
 * through the same functions as the web forms (panels.server.ts).
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { type CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { getUserIdFromApiToken } from './api-token.server.ts'
import {
	BREAKER_TYPE_LABELS,
	BREAKER_TYPES,
	breakerSlotName,
	isInUse,
	isTandem,
} from './breaker-rules.ts'
import { prisma } from './db.server.ts'
import { getPanelChecks } from './load-checks.server.ts'
import {
	BREAKER_AMPERAGES,
	BREAKER_COUNT_MAX,
	DEFAULT_BREAKER_SIZES,
	LAYOUTS,
	NOTES_MAX,
	ORIENTATIONS,
	PANEL_AMPERAGES,
} from './panel-validation.ts'
import {
	changeBreaker,
	createFixture,
	createPanel,
	deleteFixture,
	deletePanel,
	failureMessage,
	moveBreaker,
	ownFixtures,
	updateFixture,
	updatePanel,
	type ServiceResult,
} from './panels.server.ts'
import { searchPanels } from './search.server.ts'

const SERVER_INSTRUCTIONS = `Breaker Buddy tracks the electrical panels in a home: each panel has numbered breaker slots, each breaker can have fixtures (the lights, outlets and appliances it powers), each fixture can be in a room, panels and breakers can have notes, and a subpanel feeder breaker can supply another panel.

A panel's layout says how its slots are numbered:
- "Odd | Even": odd slots run down the left, even slots down the right, so the slot directly below N is N + 2. A double-pole breaker or subpanel feeder at slot N also takes slot N + 2.
- "Sequential": slots run 1 to N in one line, as in small load centers. A double-pole breaker or subpanel feeder at slot N also takes the next slot, N + 1.
In either layout a double-pole breaker can't start in a slot whose second slot would be past the end of the panel. A panel's layout can't change while it has double-pole breakers or subpanel feeders.

A tandem breaker puts two half-breakers (A and B) in one slot. A breaker can have built-in GFCI (ground-fault) and/or AFCI (arc-fault) protection; both means a dual-function breaker.

get_panel also returns warnings about sizes that don't fit together, and a load estimate. Both are rough guidance based on what has been entered, not a code load calculation: say so when you pass them on, and suggest an electrician before anyone adds a large load or changes a breaker's size.

Start with list_panels or search, then get_panel for a panel's breakers and fixtures. Use the ids those return when changing things.`

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const
const WRITE = {
	readOnlyHint: false,
	destructiveHint: false,
	openWorldHint: false,
} as const
const DELETE = {
	readOnlyHint: false,
	destructiveHint: true,
	idempotentHint: true,
	openWorldHint: false,
} as const

const oneOf = (values: readonly (string | number)[]) =>
	values.map((value) => JSON.stringify(value)).join(', ')

const panelFields = {
	name: z.string().describe('The panel’s name, e.g. "Main panel"'),
	location: z.string().describe('Where the panel is, e.g. "Garage"'),
	breakerCount: z
		.number()
		.int()
		.describe(`Number of breaker slots, from 1 to ${BREAKER_COUNT_MAX}`),
	panelAmperage: z
		.number()
		.int()
		.describe(`Panel rating in amps; one of ${oneOf(PANEL_AMPERAGES)}`),
	defaultBreakerSize: z
		.number()
		.int()
		.describe(
			`Amperage new breakers start at; one of ${oneOf(DEFAULT_BREAKER_SIZES)}`,
		),
	floorArea: z
		.number()
		.int()
		.nullable()
		.describe(
			'Floor area of the home in square feet, for a main panel’s load estimate; null for none',
		),
	orientation: z
		.enum(ORIENTATIONS)
		.describe('How the panel is drawn on screen'),
	layout: z
		.enum(LAYOUTS)
		.describe(
			'Slot numbering: "Odd | Even" (two columns) or "Sequential" (1 to N in one line). Can’t change while the panel has 2-pole breakers',
		),
	notes: z
		.string()
		.describe(
			`Anything worth remembering about the panel, up to ${NOTES_MAX} characters; "" for none`,
		),
}

const breakerFields = {
	amperage: z
		.number()
		.int()
		.describe(`Breaker rating in amps; one of ${oneOf(BREAKER_AMPERAGES)}`),
	type: z.enum(BREAKER_TYPES).describe(
		Object.entries(BREAKER_TYPE_LABELS)
			.map(([type, label]) => `${type}: ${label}`)
			.join('; '),
	),
	subPosition: z
		.enum(['', 'A', 'B'])
		.describe('Which half of a tandem breaker ("A" or "B"); "" otherwise'),
	label: z
		.string()
		.describe('What the breaker is labelled, e.g. "Kitchen"; "" for none'),
	isOccupied: z
		.boolean()
		.describe(
			'Whether the breaker is in use; false marks a spare. Always counts as in use while it has fixtures or feeds a panel',
		),
	gfci: z
		.boolean()
		.describe('Whether the breaker has ground-fault (GFCI) protection'),
	afci: z
		.boolean()
		.describe(
			'Whether the breaker has arc-fault (AFCI) protection; with gfci, a dual-function breaker',
		),
	subpanelId: z
		.string()
		.describe(
			'For SUBPANEL_FEEDER only: the id of the panel this breaker feeds; "" for none',
		),
	notes: z
		.string()
		.describe(
			`Anything worth remembering about the breaker, e.g. "Shared neutral with slot 7", up to ${NOTES_MAX} characters; "" for none`,
		),
}

const fixtureWatts = z
	.number()
	.int()
	.nullable()
	.optional()
	.describe('Rated power in watts, from its label; null when unknown')

export function createMcpServer(userId: string) {
	const server = new McpServer(
		{ name: 'breaker-buddy', version: '1.0.0' },
		{ instructions: SERVER_INSTRUCTIONS },
	)

	server.registerTool(
		'list_panels',
		{
			title: 'List panels',
			description:
				'List all of your panels with their size, rating, breaker count and the panel that feeds each one.',
			annotations: READ_ONLY,
		},
		async () => {
			const panels = await prisma.panel.findMany({
				where: { ownerId: userId },
				orderBy: { label: 'asc' },
				select: {
					...panelSelect,
					_count: { select: { breakers: true } },
				},
			})
			return json({
				panels: panels.map(({ _count, ...panel }) => ({
					...formatPanel(panel),
					breakersInstalled: _count.breakers,
				})),
			})
		},
	)

	server.registerTool(
		'get_panel',
		{
			title: 'Get panel',
			description:
				'Get one panel with every breaker in it, in slot order, the fixtures on each breaker, any size warnings and an estimate of its load.',
			inputSchema: { panelId: z.string().describe('The panel’s id') },
			annotations: READ_ONLY,
		},
		async ({ panelId }) => {
			const panel = await prisma.panel.findFirst({
				where: { id: panelId, ownerId: userId },
				select: {
					...panelSelect,
					breakers: {
						orderBy: [{ position: 'asc' }, { subPosition: 'asc' }],
						select: breakerSelect,
					},
				},
			})
			if (!panel) return error('Panel not found')
			const { breakers, ...rest } = panel
			return json({
				panel: { ...formatPanel(rest), breakers: breakers.map(formatBreaker) },
				...(await getPanelChecks(userId, panelId)),
			})
		},
	)

	server.registerTool(
		'search',
		{
			title: 'Search',
			description:
				'Find panels by name, location or notes, breakers by label, notes, GFCI/AFCI protection or the panel they feed, and fixtures by name or room (case-insensitive). With several words, every word must match, and some can match the breaker or panel instead: "garage light" finds the light on a breaker in the Garage panel. fixturesWithoutBreaker lists matches whose breaker isn’t known yet; update_fixture puts one on a breaker. Use this to answer questions like "which breaker is the dishwasher on?".',
			inputSchema: {
				query: z.string().min(1).describe('Text to look for'),
			},
			annotations: READ_ONLY,
		},
		async ({ query }) => {
			const { panels, breakers, fixtures, unmapped } = await searchPanels(
				userId,
				query,
			)
			return json({
				panels: panels.map((p) => ({
					id: p.id,
					name: p.label,
					location: p.location,
					notes: p.notes,
				})),
				breakers: breakers.map(({ panel, ...breaker }) => ({
					...formatBreaker(breaker),
					panel: { id: panel.id, name: panel.label },
				})),
				fixtures: fixtures.map((fixture) => ({
					id: fixture.id,
					name: fixture.name,
					room: fixture.room?.name ?? '',
					breaker: {
						id: fixture.breaker.id,
						slot: breakerSlotName(fixture.breaker),
						label: fixture.breaker.label ?? '',
						amperage: fixture.breaker.amperage,
					},
					panel: {
						id: fixture.breaker.panel.id,
						name: fixture.breaker.panel.label,
					},
				})),
				fixturesWithoutBreaker: unmapped.map((fixture) => ({
					id: fixture.id,
					name: fixture.name,
					room: fixture.room?.name ?? '',
				})),
			})
		},
	)

	server.registerTool(
		'list_rooms',
		{
			title: 'List rooms',
			description:
				'List every room with the breakers that serve it and the fixtures on each. Use this to answer questions like "which breakers do I turn off to work in the kitchen?". Fixtures without a room aren’t included.',
			annotations: READ_ONLY,
		},
		async () => {
			const rooms = await prisma.room.findMany({
				where: { ownerId: userId },
				orderBy: { name: 'asc' },
				select: { id: true, name: true },
			})
			const breakers = await prisma.breaker.findMany({
				where: {
					panel: { ownerId: userId },
					fixtures: { some: { roomId: { not: null } } },
				},
				orderBy: [
					{ panel: { label: 'asc' } },
					{ position: 'asc' },
					{ subPosition: 'asc' },
				],
				select: {
					id: true,
					label: true,
					amperage: true,
					position: true,
					positionEnd: true,
					subPosition: true,
					panel: { select: { id: true, label: true } },
					fixtures: {
						orderBy: { name: 'asc' },
						select: { id: true, name: true, roomId: true },
					},
				},
			})
			return json({
				rooms: rooms.map((room) => ({
					...room,
					breakers: breakers.flatMap((breaker) => {
						const fixtures = breaker.fixtures.filter(
							(fixture) => fixture.roomId === room.id,
						)
						if (fixtures.length === 0) return []
						return {
							id: breaker.id,
							slot: breakerSlotName(breaker),
							label: breaker.label ?? '',
							amperage: breaker.amperage,
							panel: { id: breaker.panel.id, name: breaker.panel.label },
							fixtures: fixtures.map(({ id, name }) => ({ id, name })),
						}
					}),
				})),
			})
		},
	)

	server.registerTool(
		'create_panel',
		{
			title: 'Create panel',
			description: 'Add a panel. Returns the new panel’s id.',
			inputSchema: {
				...panelFields,
				location: panelFields.location.optional(),
				breakerCount: panelFields.breakerCount
					.optional()
					.describe(`${panelFields.breakerCount.description}. Default 20`),
				panelAmperage: panelFields.panelAmperage
					.optional()
					.describe(`${panelFields.panelAmperage.description}. Default 200`),
				defaultBreakerSize: panelFields.defaultBreakerSize
					.optional()
					.describe(
						`${panelFields.defaultBreakerSize.description}. Default 20`,
					),
				floorArea: panelFields.floorArea.optional(),
				orientation: panelFields.orientation
					.optional()
					.describe(`${panelFields.orientation.description}. Default vertical`),
				layout: panelFields.layout.optional(),
				notes: panelFields.notes.optional(),
			},
			annotations: WRITE,
		},
		async (input) =>
			result(
				await createPanel(
					userId,
					toPanelInput({ ...PANEL_DEFAULTS, ...defined(input) }),
				),
				(panel) => ({ panelId: panel.id }),
			),
	)

	server.registerTool(
		'update_panel',
		{
			title: 'Update panel',
			description:
				'Change a panel’s details. Only the fields you pass change. The breaker count can’t drop below the highest slot in use, and the layout can’t change while the panel has 2-pole breakers.',
			inputSchema: {
				panelId: z.string().describe('The panel’s id'),
				...partial(panelFields),
			},
			annotations: { ...WRITE, idempotentHint: true },
		},
		async ({ panelId, ...changes }) => {
			const panel = await prisma.panel.findFirst({
				where: { id: panelId, ownerId: userId },
				select: panelSelect,
			})
			if (!panel) return error('Panel not found')
			const current = formatPanel(panel)
			return result(
				await updatePanel(
					userId,
					panelId,
					toPanelInput({ ...current, ...defined(changes) }),
				),
				() => ({ updated: true }),
			)
		},
	)

	server.registerTool(
		'delete_panel',
		{
			title: 'Delete panel',
			description:
				'Delete an empty panel. Fails while it still has breakers or a feeder breaker supplies it.',
			inputSchema: { panelId: z.string().describe('The panel’s id') },
			annotations: DELETE,
		},
		async ({ panelId }) =>
			result(await deletePanel(userId, panelId), () => ({ deleted: true })),
	)

	server.registerTool(
		'create_breaker',
		{
			title: 'Create breaker',
			description:
				'Add a breaker to a panel at a slot. Double-pole breakers and subpanel feeders also take a second slot: position + 2 in an "Odd | Even" panel, position + 1 in a "Sequential" panel. Returns the new breaker’s id.',
			inputSchema: {
				panelId: z.string().describe('The panel’s id'),
				position: z
					.number()
					.int()
					.describe('Slot number, from 1 to the panel’s breaker count'),
				amperage: breakerFields.amperage,
				type: breakerFields.type
					.optional()
					.describe(`${breakerFields.type.description}. Default SINGLE_POLE`),
				subPosition: breakerFields.subPosition.optional(),
				label: breakerFields.label.optional(),
				isOccupied: breakerFields.isOccupied
					.optional()
					.describe(`${breakerFields.isOccupied.description}. Default true`),
				gfci: breakerFields.gfci.optional(),
				afci: breakerFields.afci.optional(),
				subpanelId: breakerFields.subpanelId.optional(),
				notes: breakerFields.notes.optional(),
			},
			annotations: WRITE,
		},
		async ({ panelId, ...breaker }) =>
			result(
				await changeBreaker(userId, panelId, {
					intent: 'create',
					...defined(breaker),
				}),
				(saved) => ({ breakerId: saved?.id }),
			),
	)

	server.registerTool(
		'update_breaker',
		{
			title: 'Update breaker',
			description:
				'Change a breaker. Only the fields you pass change, except that changing the type clears a tandem half or feeder link the new type can’t have. Use move_breaker to change its slot.',
			inputSchema: {
				breakerId: z.string().describe('The breaker’s id'),
				...partial(breakerFields),
			},
			annotations: { ...WRITE, idempotentHint: true },
		},
		async ({ breakerId, ...changes }) => {
			const breaker = await prisma.breaker.findFirst({
				where: { id: breakerId, panel: { ownerId: userId } },
				select: {
					panelId: true,
					amperage: true,
					type: true,
					subPosition: true,
					label: true,
					isOccupied: true,
					gfci: true,
					afci: true,
					subpanelId: true,
				},
			})
			if (!breaker) return error('Breaker not found')
			const { panelId, ...current } = breaker
			const type = changes.type ?? current.type
			return result(
				await changeBreaker(userId, panelId, {
					intent: 'update',
					breakerId,
					...current,
					label: current.label ?? '',
					// A half or feeder link the new type can't have is dropped, not
					// carried over; one the caller passes is still checked
					subPosition: isTandem(type) ? current.subPosition : '',
					subpanelId:
						type === 'SUBPANEL_FEEDER' ? (current.subpanelId ?? '') : '',
					...defined(changes),
				}),
				() => ({ updated: true }),
			)
		},
	)

	server.registerTool(
		'move_breaker',
		{
			title: 'Move breaker',
			description:
				'Move a breaker to another slot in its panel, keeping its fixtures. If the slot is filled, the breakers swap places. Both halves of a tandem move together; to swap the halves, pass their own slot with the other half. Double-pole breakers and subpanel feeders need two slots, so they can displace two breakers. Returns the new slot of every breaker that moved.',
			inputSchema: {
				breakerId: z.string().describe('The breaker’s id'),
				position: z
					.number()
					.int()
					.describe(
						'Slot to move to, from 1 to the panel’s breaker count. For a double-pole breaker, its first slot',
					),
				subPosition: z
					.enum(['A', 'B'])
					.optional()
					.describe('Only to swap the halves of a tandem within its slot'),
			},
			annotations: { ...WRITE, idempotentHint: false },
		},
		async (input) =>
			result(await moveBreaker(userId, input), ({ placements }) => ({
				moved: placements.map(({ id, ...place }) => ({
					breakerId: id,
					slot: breakerSlotName(place),
				})),
			})),
	)

	server.registerTool(
		'delete_breaker',
		{
			title: 'Delete breaker',
			description:
				'Remove a breaker from its panel. This also deletes the fixtures, notes and photos on it.',
			inputSchema: { breakerId: z.string().describe('The breaker’s id') },
			annotations: DELETE,
		},
		async ({ breakerId }) => {
			const breaker = await prisma.breaker.findFirst({
				where: { id: breakerId, panel: { ownerId: userId } },
				select: { panelId: true },
			})
			if (!breaker) return error('Breaker not found')
			return result(
				await changeBreaker(userId, breaker.panelId, {
					intent: 'delete',
					breakerId,
				}),
				() => ({ deleted: true }),
			)
		},
	)

	server.registerTool(
		'create_fixture',
		{
			title: 'Create fixture',
			description:
				'Add a fixture (a light, outlet or appliance) to a breaker. Subpanel feeders can’t have fixtures. Returns the new fixture’s id.',
			inputSchema: {
				breakerId: z.string().describe('The breaker that powers it'),
				name: z.string().describe('e.g. "Dishwasher"'),
				room: z
					.string()
					.optional()
					.describe('Room it’s in, e.g. "Kitchen"; a new name adds the room'),
				watts: fixtureWatts,
			},
			annotations: WRITE,
		},
		async ({ breakerId, name, room, watts }) =>
			result(
				await createFixture(userId, { breakerId, name, room, watts }),
				(fixture) => ({ fixtureId: fixture.id }),
			),
	)

	server.registerTool(
		'update_fixture',
		{
			title: 'Update fixture',
			description:
				'Rename a fixture, change its room or watts, or move it to another breaker. Only the fields you pass change.',
			inputSchema: {
				fixtureId: z.string().describe('The fixture’s id'),
				name: z.string().optional().describe('New name'),
				breakerId: z
					.string()
					.optional()
					.describe('Id of the breaker to move it to'),
				room: z
					.string()
					.optional()
					.describe(
						'Room it’s in; a new name adds the room, "" takes it out of its room',
					),
				watts: fixtureWatts,
			},
			annotations: { ...WRITE, idempotentHint: true },
		},
		async ({ fixtureId, name, breakerId, room, watts }) => {
			const fixture = await prisma.fixture.findFirst({
				where: { id: fixtureId, ...ownFixtures(userId) },
				select: { name: true, breakerId: true },
			})
			if (!fixture) return error('Fixture not found')
			return result(
				await updateFixture(userId, {
					fixtureId,
					name: name ?? fixture.name,
					breakerId: breakerId ?? fixture.breakerId,
					room,
					watts,
				}),
				() => ({ updated: true }),
			)
		},
	)

	server.registerTool(
		'delete_fixture',
		{
			title: 'Delete fixture',
			description: 'Delete a fixture.',
			inputSchema: { fixtureId: z.string().describe('The fixture’s id') },
			annotations: DELETE,
		},
		async ({ fixtureId }) =>
			result(await deleteFixture(userId, { fixtureId }), () => ({
				deleted: true,
			})),
	)

	return server
}

const PANEL_DEFAULTS = {
	location: '',
	breakerCount: 20,
	panelAmperage: 200,
	defaultBreakerSize: 20,
	orientation: 'vertical',
	layout: 'Odd | Even',
}

const panelSelect = {
	id: true,
	label: true,
	location: true,
	orientation: true,
	breakerCount: true,
	layout: true,
	panelAmperage: true,
	defaultBreakerSize: true,
	notes: true,
	floorArea: true,
	fedBy: { select: { id: true, panel: { select: { id: true, label: true } } } },
} as const

const breakerSelect = {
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
} as const

function formatPanel(panel: {
	id: string
	label: string
	location: string
	orientation: string
	breakerCount: number
	layout: string
	panelAmperage: number
	defaultBreakerSize: number
	notes: string
	floorArea: number | null
	fedBy: { id: string; panel: { id: string; label: string } } | null
}) {
	return {
		id: panel.id,
		name: panel.label,
		location: panel.location,
		breakerCount: panel.breakerCount,
		panelAmperage: panel.panelAmperage,
		defaultBreakerSize: panel.defaultBreakerSize,
		floorArea: panel.floorArea,
		orientation: panel.orientation,
		layout: panel.layout,
		notes: panel.notes,
		fedBy: panel.fedBy
			? {
					breakerId: panel.fedBy.id,
					panelId: panel.fedBy.panel.id,
					panelName: panel.fedBy.panel.label,
				}
			: null,
	}
}

function formatBreaker(breaker: {
	id: string
	position: number
	positionEnd: number | null
	subPosition: string
	type: string
	amperage: number
	label: string | null
	isOccupied: boolean
	gfci: boolean
	afci: boolean
	notes: string
	subpanel: { id: string; label: string } | null
	fixtures: {
		id: string
		name: string
		watts: number | null
		room: { name: string } | null
	}[]
}) {
	return {
		id: breaker.id,
		slot: breakerSlotName(breaker),
		position: breaker.position,
		positionEnd: breaker.positionEnd,
		subPosition: breaker.subPosition,
		type: breaker.type,
		amperage: breaker.amperage,
		label: breaker.label ?? '',
		isOccupied: isInUse(breaker),
		gfci: breaker.gfci,
		afci: breaker.afci,
		notes: breaker.notes,
		feeds: breaker.subpanel
			? { panelId: breaker.subpanel.id, panelName: breaker.subpanel.label }
			: null,
		fixtures: breaker.fixtures.map(({ id, name, watts, room }) => ({
			id,
			name,
			watts,
			room: room?.name ?? '',
		})),
	}
}

/** Maps the tool's `name` to the form field `label`. */
function toPanelInput({ name, ...rest }: Record<string, unknown>) {
	return { label: name, ...rest }
}

/** Drops keys the caller left out, so they don't override current values. */
function defined<T extends Record<string, unknown>>(values: T): Partial<T> {
	return Object.fromEntries(
		Object.entries(values).filter(([, value]) => value !== undefined),
	) as Partial<T>
}

function partial<T extends Record<string, z.ZodType>>(shape: T) {
	return Object.fromEntries(
		Object.entries(shape).map(([key, schema]) => [key, schema.optional()]),
	) as { [K in keyof T]: z.ZodOptional<T[K]> }
}

function json(value: unknown): CallToolResult {
	return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] }
}

function error(message: string): CallToolResult {
	return { isError: true, content: [{ type: 'text', text: message }] }
}

function result<T>(
	outcome: ServiceResult<T>,
	toValue: (value: T) => unknown,
): CallToolResult {
	return outcome.ok
		? json(toValue(outcome.value))
		: error(failureMessage(outcome))
}

/**
 * The MCP endpoint (Streamable HTTP, stateless). Agents send JSON-RPC as POST
 * requests with `Authorization: Bearer <token>`, using a personal API token
 * from Settings → Profile → API tokens.
 */
export async function handleMcpRequest(request: Request) {
	if (request.method !== 'POST') return methodNotAllowed()

	// Browsers send Origin; only accept our own, to stop DNS rebinding.
	const origin = request.headers.get('Origin')
	if (origin && !isSameOrigin(origin, request)) {
		return jsonRpcError(403, 'Origin not allowed')
	}

	const userId = await getUserIdFromApiToken(request)
	if (!userId) {
		return jsonRpcError(401, 'A valid API token is required', {
			'WWW-Authenticate': 'Bearer realm="breaker-buddy"',
		})
	}

	const server = createMcpServer(userId)
	const transport = new WebStandardStreamableHTTPServerTransport({
		// Stateless: each request stands alone, so there are no sessions to keep
		sessionIdGenerator: undefined,
		enableJsonResponse: true,
	})
	await server.connect(transport)
	return transport.handleRequest(request)
}

export function methodNotAllowed() {
	return jsonRpcError(405, 'Method not allowed', { Allow: 'POST' })
}

function isSameOrigin(origin: string, request: Request) {
	try {
		return new URL(origin).host === new URL(request.url).host
	} catch {
		return false
	}
}

function jsonRpcError(
	status: number,
	message: string,
	headers: Record<string, string> = {},
) {
	return Response.json(
		{ jsonrpc: '2.0', error: { code: -32000, message }, id: null },
		{ status, headers },
	)
}
