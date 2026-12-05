import { prisma } from '#app/utils/db.server.ts'
import { expect, test } from '#tests/playwright-utils.ts'

function mcpRequest(method: string, params: object = {}) {
	return { jsonrpc: '2.0', id: 1, method, params }
}

const MCP_HEADERS = {
	'Content-Type': 'application/json',
	Accept: 'application/json, text/event-stream',
}

test('Users can create an API token, use it over MCP and revoke it', async ({
	page,
	login,
}) => {
	const user = await login()
	const panel = await prisma.panel.create({
		data: {
			label: 'Garage panel',
			orientation: 'vertical',
			rows: 2,
			breakerCount: 20,
			layout: 'Odd | Even',
			panelAmperage: 200,
			defaultBreakerSize: 20,
			ownerId: user.id,
		},
	})

	await page.goto('/settings/profile')
	await page.getByRole('link', { name: /api tokens/i }).click()
	await expect(page.getByText('No API tokens yet')).toBeVisible()

	await page.getByRole('textbox', { name: 'Token name' }).fill('Test agent')
	await page.getByRole('button', { name: /create token/i }).click()

	const tokenText = page.getByTestId('new-api-token')
	await expect(tokenText).toHaveText(/^bb_/)
	const token = (await tokenText.textContent())!.trim()
	await expect(page.getByText(/claude mcp add --transport http/)).toBeVisible()

	const tokens = page.getByRole('list', { name: 'API tokens' })
	await expect(tokens.getByText('Test agent')).toBeVisible()
	await expect(tokens.getByText(/never used/i)).toBeVisible()

	// Without a token the endpoint refuses
	const anonymous = await page.request.post('/mcp', {
		headers: MCP_HEADERS,
		data: mcpRequest('tools/list'),
	})
	expect(anonymous.status()).toBe(401)

	const authorized = { ...MCP_HEADERS, Authorization: `Bearer ${token}` }
	const listed = await page.request.post('/mcp', {
		headers: authorized,
		data: mcpRequest('tools/call', { name: 'list_panels', arguments: {} }),
	})
	expect(listed.status()).toBe(200)
	const body = await listed.json()
	expect(JSON.parse(body.result.content[0].text)).toEqual({
		panels: [expect.objectContaining({ id: panel.id, name: 'Garage panel' })],
	})

	await page.reload()
	await expect(tokens.getByText(/last used/i)).toBeVisible()

	await page.getByRole('button', { name: 'Revoke Test agent' }).click()
	await expect(page.getByText('No API tokens yet')).toBeVisible()

	const revoked = await page.request.post('/mcp', {
		headers: authorized,
		data: mcpRequest('tools/list'),
	})
	expect(revoked.status()).toBe(401)
})
