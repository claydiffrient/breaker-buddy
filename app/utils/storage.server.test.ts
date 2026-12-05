import path from 'node:path'
import { expect, test } from 'vite-plus/test'
import { getLocalStoragePath } from './storage.server.ts'

test('maps object keys to files under the uploads folder', () => {
	const filePath = getLocalStoragePath('users/u1/profile-images/1-abc.png')
	expect(filePath).toBe(
		path.resolve('./data/uploads/users/u1/profile-images/1-abc.png'),
	)
})

test('rejects keys that escape the uploads folder', () => {
	expect(getLocalStoragePath('../secrets.db')).toBeNull()
	expect(getLocalStoragePath('users/../../escape.png')).toBeNull()
	expect(getLocalStoragePath('/etc/passwd')).toBeNull()
	expect(getLocalStoragePath('')).toBeNull()
})
