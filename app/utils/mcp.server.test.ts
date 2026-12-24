import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { type CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { beforeEach, describe, expect, test } from 'vite-plus/test'
import { createUser } from '#tests/db-utils.ts'
import { createApiToken } from './api-token.server.ts'
import { prisma } from './db.server.ts'
import { handleMcpRequest } from './mcp.server.ts'

const MCP_URL = 'https://breaker-buddy.test/mcp'

async function createUserWithToken() {
	const user = await prisma.user.create({
		data: { ...createUser(), roles: { connect: { name: 'user' } } },
		select: { id: true },
	})
	const { token } = await createApiToken(user.id, 'test agent')
	return { userId: user.id, token }
}

/** An MCP client whose HTTP requests go straight to the endpoint handler. */
async function connect(token: string) {
	const client = new Client({ name: 'test', version: '1.0.0' })
	await client.connect(
		new StreamableHTTPClientTransport(new URL(MCP_URL), {
			requestInit: { headers: { Authorization: `Bearer ${token}` } },
			fetch: (input, init) => handleMcpRequest(new Request(input, init)),
		}),
	)
	return client
}

async function call(client: Client, name: string, args = {}) {
	const result = (await client.callTool({
		name,
		arguments: args,
	})) as CallToolResult
	const text = result.content
		.map((part) => (part.type === 'text' ? part.text : ''))
		.join('')
	return { isError: result.isError ?? false, text }
}

async function callJson<T = any>(client: Client, name: string, args = {}) {
	const result = await call(client, name, args)
	if (result.isError) throw new Error(`${name} failed: ${result.text}`)
	return JSON.parse(result.text) as T
}

function post(headers: Record<string, string>) {
	return handleMcpRequest(
		new Request(MCP_URL, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json, text/event-stream',
				...headers,
			},
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
		}),
	)
}

describe('authentication', () => {
	test('rejects a request without a token', async () => {
		const response = await post({})
		expect(response.status).toBe(401)
		expect(response.headers.get('WWW-Authenticate')).toContain('Bearer')
	})

	test('rejects an unknown token', async () => {
		const response = await post({ Authorization: 'Bearer bb_not-a-real-token' })
		expect(response.status).toBe(401)
	})

	test('rejects a revoked token', async () => {
		const { token, userId } = await createUserWithToken()
		await prisma.apiToken.deleteMany({ where: { userId } })
		const response = await post({ Authorization: `Bearer ${token}` })
		expect(response.status).toBe(401)
	})

	test('rejects a browser request from another origin', async () => {
		const { token } = await createUserWithToken()
		const response = await post({
			Authorization: `Bearer ${token}`,
			Origin: 'https://evil.example',
		})
		expect(response.status).toBe(403)
	})

	test('records when a token was last used', async () => {
		const { token, userId } = await createUserWithToken()
		await connect(token)
		const record = await prisma.apiToken.findFirstOrThrow({
			where: { userId },
		})
		expect(record.lastUsedAt).toBeInstanceOf(Date)
	})

	test('stores only a hash of the token', async () => {
		const { token, userId } = await createUserWithToken()
		const record = await prisma.apiToken.findFirstOrThrow({
			where: { userId },
		})
		expect(record.tokenHash).not.toContain(token)
		expect(token).toMatch(/^bb_/)
	})
})

describe('tools', () => {
	let client: Client

	beforeEach(async () => {
		const { token } = await createUserWithToken()
		client = await connect(token)
	})

	test('lists the panel, breaker and fixture tools', async () => {
		const { tools } = await client.listTools()
		expect(tools.map((tool) => tool.name).sort()).toEqual([
			'create_breaker',
			'create_fixture',
			'create_panel',
			'delete_breaker',
			'delete_fixture',
			'delete_panel',
			'get_panel',
			'list_panels',
			'list_rooms',
			'move_breaker',
			'search',
			'update_breaker',
			'update_fixture',
			'update_panel',
		])
	})

	test('manages a panel, its breakers and fixtures', async () => {
		const { panelId } = await callJson(client, 'create_panel', {
			name: 'Main panel',
			location: 'Garage',
			breakerCount: 12,
		})

		const { breakerId } = await callJson(client, 'create_breaker', {
			panelId,
			position: 1,
			amperage: 20,
			label: 'Kitchen',
		})
		const { breakerId: dryerId } = await callJson(client, 'create_breaker', {
			panelId,
			position: 2,
			amperage: 30,
			type: 'DOUBLE_POLE',
			label: 'Dryer',
		})
		const { fixtureId } = await callJson(client, 'create_fixture', {
			breakerId,
			name: 'Dishwasher',
		})

		const { panel } = await callJson(client, 'get_panel', { panelId })
		expect(panel).toMatchObject({
			name: 'Main panel',
			location: 'Garage',
			breakerCount: 12,
			panelAmperage: 200,
			breakers: [
				{
					id: breakerId,
					slot: 'Slot 1',
					label: 'Kitchen',
					fixtures: [{ id: fixtureId, name: 'Dishwasher', room: '' }],
				},
				{ id: dryerId, slot: 'Slots 2–4', type: 'DOUBLE_POLE' },
			],
		})

		const found = await callJson(client, 'search', { query: 'dishwash' })
		expect(found.fixtures).toEqual([
			expect.objectContaining({
				id: fixtureId,
				breaker: expect.objectContaining({ id: breakerId, slot: 'Slot 1' }),
				panel: { id: panelId, name: 'Main panel' },
			}),
		])

		// Partial updates keep the fields that weren't passed
		await callJson(client, 'update_breaker', { breakerId, amperage: 15 })
		await callJson(client, 'update_panel', { panelId, name: 'House panel' })
		await callJson(client, 'update_fixture', {
			fixtureId,
			breakerId: dryerId,
		})
		const { panels } = await callJson(client, 'list_panels')
		expect(panels).toEqual([
			expect.objectContaining({
				id: panelId,
				name: 'House panel',
				location: 'Garage',
				breakersInstalled: 2,
			}),
		])
		const updated = await prisma.breaker.findUniqueOrThrow({
			where: { id: breakerId },
		})
		expect(updated).toMatchObject({ amperage: 15, label: 'Kitchen' })
		const moved = await prisma.fixture.findUniqueOrThrow({
			where: { id: fixtureId },
		})
		expect(moved).toMatchObject({ name: 'Dishwasher', breakerId: dryerId })

		await callJson(client, 'delete_fixture', { fixtureId })
		await callJson(client, 'delete_breaker', { breakerId })
		await callJson(client, 'delete_breaker', { breakerId: dryerId })
		await callJson(client, 'delete_panel', { panelId })
		expect(await prisma.panel.count({ where: { id: panelId } })).toBe(0)
	})

	test('moves a breaker and reports every breaker that changed slot', async () => {
		const { panelId } = await callJson(client, 'create_panel', { name: 'Main' })
		const add = async (position: number) =>
			(
				await callJson(client, 'create_breaker', {
					panelId,
					position,
					amperage: 20,
				})
			).breakerId
		const first = await add(1)
		const second = await add(2)
		expect(
			await callJson(client, 'move_breaker', { breakerId: first, position: 2 }),
		).toEqual({
			moved: [
				{ breakerId: first, slot: 'Slot 2' },
				{ breakerId: second, slot: 'Slot 1' },
			],
		})
	})

	test('reports size warnings and a load estimate for a panel', async () => {
		const { panelId } = await callJson(client, 'create_panel', {
			name: 'Main panel',
			floorArea: 1000,
		})
		const { panelId: subpanelId } = await callJson(client, 'create_panel', {
			name: 'Garage',
			panelAmperage: 100,
		})
		const { breakerId } = await callJson(client, 'create_breaker', {
			panelId,
			position: 1,
			amperage: 200,
			type: 'SUBPANEL_FEEDER',
			subpanelId,
		})
		const { breakerId: chargerBreakerId } = await callJson(
			client,
			'create_breaker',
			{ panelId: subpanelId, position: 1, amperage: 50, type: 'DOUBLE_POLE' },
		)
		const { fixtureId } = await callJson(client, 'create_fixture', {
			breakerId: chargerBreakerId,
			name: 'EV charger',
			watts: 9600,
		})
		// Partial updates keep the watts and the floor area
		await callJson(client, 'update_fixture', { fixtureId, name: 'Car charger' })
		await callJson(client, 'update_panel', { panelId, name: 'House panel' })

		const { panel, warnings, loadEstimate } = await callJson(
			client,
			'get_panel',
			{ panelId },
		)
		expect(panel.floorArea).toBe(1000)
		expect(warnings).toEqual([
			expect.objectContaining({
				breakerId,
				title: '200A feeder on a 100A panel',
			}),
		])
		// 3,000 + 4,500 + 9,600 × 1.25 = 19,500; 10,000 + 40% of 9,500 = 13,800
		expect(loadEstimate).toMatchObject({ method: 'home', amps: 58 })

		await callJson(client, 'update_fixture', { fixtureId, watts: null })
		await callJson(client, 'update_panel', { panelId, floorArea: null })
		expect(await callJson(client, 'get_panel', { panelId })).toMatchObject({
			panel: { floorArea: null },
			loadEstimate: null,
		})
	})

	test('lists the breakers that serve each room', async () => {
		const { panelId } = await callJson(client, 'create_panel', {
			name: 'Main panel',
		})
		const { breakerId } = await callJson(client, 'create_breaker', {
			panelId,
			position: 1,
			amperage: 20,
		})
		const { fixtureId } = await callJson(client, 'create_fixture', {
			breakerId,
			name: 'Dishwasher',
			room: 'Kitchen',
		})
		await callJson(client, 'create_fixture', { breakerId, name: 'Hall light' })

		const { rooms } = await callJson(client, 'list_rooms')
		expect(rooms).toEqual([
			expect.objectContaining({
				name: 'Kitchen',
				breakers: [
					expect.objectContaining({
						id: breakerId,
						slot: 'Slot 1',
						panel: { id: panelId, name: 'Main panel' },
						fixtures: [{ id: fixtureId, name: 'Dishwasher' }],
					}),
				],
			}),
		])
		const found = await callJson(client, 'search', { query: 'kitchen' })
		expect(found.fixtures).toEqual([
			expect.objectContaining({ id: fixtureId, room: 'Kitchen' }),
		])
	})

	test('marks breakers as GFCI, AFCI or dual function', async () => {
		const { panelId } = await callJson(client, 'create_panel', {
			name: 'Main panel',
			breakerCount: 12,
		})
		const { breakerId } = await callJson(client, 'create_breaker', {
			panelId,
			position: 1,
			amperage: 20,
			label: 'Bathroom',
			gfci: true,
		})
		await callJson(client, 'create_breaker', {
			panelId,
			position: 2,
			amperage: 15,
		})

		let { panel } = await callJson(client, 'get_panel', { panelId })
		expect(panel.breakers).toMatchObject([
			{ id: breakerId, gfci: true, afci: false },
			{ gfci: false, afci: false },
		])

		// Adding AFCI keeps GFCI: a dual-function breaker
		await callJson(client, 'update_breaker', { breakerId, afci: true })
		;({ panel } = await callJson(client, 'get_panel', { panelId }))
		expect(panel.breakers[0]).toMatchObject({ gfci: true, afci: true })

		await callJson(client, 'update_breaker', { breakerId, gfci: false })
		expect(
			await prisma.breaker.findUniqueOrThrow({
				where: { id: breakerId },
				select: { gfci: true, afci: true, label: true },
			}),
		).toEqual({ gfci: false, afci: true, label: 'Bathroom' })
	})

	test('reads and changes notes, and keeps them when they’re left out', async () => {
		const { panelId } = await callJson(client, 'create_panel', {
			name: 'Main panel',
			notes: 'Shutoff is outside',
		})
		const { breakerId } = await callJson(client, 'create_breaker', {
			panelId,
			position: 1,
			amperage: 20,
			notes: 'Shared neutral with slot 7',
		})
		await callJson(client, 'update_panel', { panelId, location: 'Garage' })
		await callJson(client, 'update_breaker', { breakerId, amperage: 15 })

		let { panel } = await callJson(client, 'get_panel', { panelId })
		expect(panel).toMatchObject({
			notes: 'Shutoff is outside',
			breakers: [{ amperage: 15, notes: 'Shared neutral with slot 7' }],
		})

		await callJson(client, 'update_breaker', { breakerId, notes: '' })
		;({ panel } = await callJson(client, 'get_panel', { panelId }))
		expect(panel.breakers[0].notes).toBe('')
	})

	test('converts feeders and tandems to single pole by type alone', async () => {
		const { panelId } = await callJson(client, 'create_panel', {
			name: 'Main panel',
		})
		const { panelId: garageId } = await callJson(client, 'create_panel', {
			name: 'Garage panel',
		})
		const { breakerId: feederId } = await callJson(client, 'create_breaker', {
			panelId,
			position: 1,
			amperage: 60,
			type: 'SUBPANEL_FEEDER',
			subpanelId: garageId,
		})
		const { breakerId: tandemId } = await callJson(client, 'create_breaker', {
			panelId,
			position: 2,
			amperage: 15,
			type: 'TANDEM_VERTICAL',
			subPosition: 'A',
		})

		for (const breakerId of [feederId, tandemId]) {
			await callJson(client, 'update_breaker', {
				breakerId,
				type: 'SINGLE_POLE',
			})
			expect(
				await prisma.breaker.findUniqueOrThrow({ where: { id: breakerId } }),
			).toMatchObject({
				type: 'SINGLE_POLE',
				subPosition: '',
				subpanelId: null,
				positionEnd: null,
			})
		}
	})

	test('applies the same validation as the web forms', async () => {
		const badPanel = await call(client, 'create_panel', {
			name: 'Odd panel',
			breakerCount: 101,
		})
		expect(badPanel).toEqual({
			isError: true,
			text: 'breakerCount: Enter a whole number from 1 to 100',
		})

		const { panelId } = await callJson(client, 'create_panel', {
			name: 'Small panel',
			breakerCount: 4,
		})
		const { breakerId } = await callJson(client, 'create_breaker', {
			panelId,
			position: 1,
			amperage: 20,
		})

		const taken = await call(client, 'create_breaker', {
			panelId,
			position: 1,
			amperage: 20,
		})
		expect(taken.isError).toBe(true)
		expect(taken.text).toContain('Slot 1 is already taken')

		const outside = await call(client, 'create_breaker', {
			panelId,
			position: 3,
			amperage: 20,
			type: 'DOUBLE_POLE',
		})
		expect(outside).toEqual({
			isError: true,
			text: 'Breaker is outside this panel',
		})

		const shrink = await call(client, 'update_panel', {
			panelId,
			breakerCount: 2,
		})
		expect(shrink.isError).toBe(false)

		const notEmpty = await call(client, 'delete_panel', { panelId })
		expect(notEmpty).toEqual({
			isError: true,
			text: 'Remove this panel’s 1 breaker first',
		})

		await callJson(client, 'delete_breaker', { breakerId })
	})

	test('only reaches the token owner’s data', async () => {
		const other = await prisma.user.create({
			data: { ...createUser(), roles: { connect: { name: 'user' } } },
			select: { id: true },
		})
		const otherPanel = await prisma.panel.create({
			data: {
				label: 'Neighbour panel',
				orientation: 'vertical',
				rows: 2,
				breakerCount: 20,
				layout: 'Odd | Even',
				panelAmperage: 200,
				defaultBreakerSize: 20,
				ownerId: other.id,
				breakers: {
					create: {
						position: 1,
						amperage: 20,
						label: 'Neighbour kitchen',
						fixtures: { create: { name: 'Neighbour fridge' } },
					},
				},
			},
			select: {
				id: true,
				breakers: { select: { id: true, fixtures: { select: { id: true } } } },
			},
		})
		const otherBreaker = otherPanel.breakers[0]!
		const otherFixture = otherBreaker.fixtures[0]!

		expect((await callJson(client, 'list_panels')).panels).toEqual([])
		expect(await callJson(client, 'search', { query: 'Neighbour' })).toEqual({
			panels: [],
			breakers: [],
			fixtures: [],
			fixturesWithoutBreaker: [],
		})

		const attempts = [
			['get_panel', { panelId: otherPanel.id }],
			['update_panel', { panelId: otherPanel.id, name: 'Mine now' }],
			['delete_panel', { panelId: otherPanel.id }],
			['create_breaker', { panelId: otherPanel.id, position: 3, amperage: 20 }],
			['update_breaker', { breakerId: otherBreaker.id, label: 'Mine' }],
			['move_breaker', { breakerId: otherBreaker.id, position: 2 }],
			['delete_breaker', { breakerId: otherBreaker.id }],
			['create_fixture', { breakerId: otherBreaker.id, name: 'Mine' }],
			['update_fixture', { fixtureId: otherFixture.id, name: 'Mine' }],
			['delete_fixture', { fixtureId: otherFixture.id }],
		] as const
		for (const [tool, args] of attempts) {
			const result = await call(client, tool, args)
			expect({ tool, ...result }).toEqual({
				tool,
				isError: true,
				text: expect.stringMatching(/not found/),
			})
		}

		// A fixture of the user's can't be moved onto someone else's breaker
		const { panelId } = await callJson(client, 'create_panel', { name: 'Mine' })
		const { breakerId } = await callJson(client, 'create_breaker', {
			panelId,
			position: 1,
			amperage: 20,
		})
		const { fixtureId } = await callJson(client, 'create_fixture', {
			breakerId,
			name: 'Lamp',
		})
		const move = await call(client, 'update_fixture', {
			fixtureId,
			breakerId: otherBreaker.id,
		})
		expect(move).toEqual({ isError: true, text: 'Breaker not found' })

		const untouched = await prisma.panel.findUniqueOrThrow({
			where: { id: otherPanel.id },
			select: {
				label: true,
				breakers: { select: { label: true, fixtures: true } },
			},
		})
		expect(untouched).toMatchObject({
			label: 'Neighbour panel',
			breakers: [
				{
					label: 'Neighbour kitchen',
					fixtures: [{ name: 'Neighbour fridge' }],
				},
			],
		})
	})
})
