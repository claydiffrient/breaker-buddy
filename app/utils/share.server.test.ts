import { afterEach, expect, test } from 'vite-plus/test'
import { generateShareToken, getShareUrl } from './share.server.ts'
import { isShareToken } from './share.ts'

afterEach(() => {
	delete process.env.SHARE_BASE_URL
})

test('share tokens are unguessable and match the token format', () => {
	const tokens = new Set(Array.from({ length: 100 }, generateShareToken))
	expect(tokens.size).toBe(100)
	for (const token of tokens) expect(isShareToken(token)).toBe(true)
})

test('isShareToken rejects anything else', () => {
	for (const value of [
		'',
		'short',
		'a'.repeat(23),
		'a/aaaaaaaaaaaaaaaaaaaa',
		null,
	]) {
		expect(isShareToken(value)).toBe(false)
	}
})

test('share URLs use the current origin by default', () => {
	const request = new Request('http://localhost:3000/users/kody/panels/1', {
		headers: { host: 'panels.example.com', 'X-Forwarded-Proto': 'https' },
	})
	expect(getShareUrl(request, 'abc')).toBe('https://panels.example.com/s/abc')
})

test('SHARE_BASE_URL overrides the origin', () => {
	process.env.SHARE_BASE_URL = 'https://share.example.com:8443'
	const request = new Request('http://localhost:3000/')
	expect(getShareUrl(request, 'abc')).toBe(
		'https://share.example.com:8443/s/abc',
	)
})
