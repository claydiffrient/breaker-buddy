import { expect, test } from 'vite-plus/test'
import { getRequestUrl } from './misc.tsx'

function pathOf(url: string) {
	const requestUrl = getRequestUrl(new Request(url))
	return `${requestUrl.pathname}${requestUrl.search}`
}

test('leaves document requests alone', () => {
	expect(pathOf('https://example.com/settings/profile?tab=1')).toBe(
		'/settings/profile?tab=1',
	)
})

test('strips the .data suffix and _routes param from data requests', () => {
	expect(
		pathOf(
			'https://example.com/settings/profile.data?tab=1&_routes=routes%2Fsettings%2B%2Fprofile',
		),
	).toBe('/settings/profile?tab=1')
})

test('maps trailing-slash and root data requests back to their paths', () => {
	expect(pathOf('https://example.com/_.data')).toBe('/')
	expect(pathOf('https://example.com/_root.data')).toBe('/')
	expect(pathOf('https://example.com/users/_.data')).toBe('/users/')
})

test('drops the bare index param but keeps an app index param', () => {
	expect(pathOf('https://example.com/users.data?index')).toBe('/users')
	expect(pathOf('https://example.com/users.data?index&index=2')).toBe(
		'/users?index=2',
	)
})
