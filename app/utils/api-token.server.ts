import { createHash, randomBytes } from 'node:crypto'
import { prisma } from './db.server.ts'

/** Every token starts with this, so it's easy to spot in config files and logs. */
export const API_TOKEN_PREFIX = 'bb_'

export function hashApiToken(token: string) {
	return createHash('sha256').update(token).digest('hex')
}

/**
 * Creates a token for the user. The returned `token` is the only time the
 * secret is available: the database keeps its hash.
 */
export async function createApiToken(userId: string, name: string) {
	const token = `${API_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`
	const record = await prisma.apiToken.create({
		data: { name, tokenHash: hashApiToken(token), userId },
		select: { id: true, name: true, createdAt: true },
	})
	return { token, ...record }
}

/** Reads `Authorization: Bearer <token>` from the request. */
export function getBearerToken(request: Request) {
	const header = request.headers.get('Authorization')
	const match = header?.match(/^Bearer\s+(\S+)\s*$/i)
	return match?.[1] ?? null
}

/** Only record use once a minute, so busy agents don't write on every call. */
const LAST_USED_RESOLUTION_MS = 60 * 1000

/** The id of the user who owns the request's bearer token, or null. */
export async function getUserIdFromApiToken(request: Request) {
	const token = getBearerToken(request)
	if (!token?.startsWith(API_TOKEN_PREFIX)) return null

	const record = await prisma.apiToken.findUnique({
		where: { tokenHash: hashApiToken(token) },
		select: { id: true, userId: true, lastUsedAt: true },
	})
	if (!record) return null

	const now = Date.now()
	if (
		!record.lastUsedAt ||
		now - record.lastUsedAt.getTime() > LAST_USED_RESOLUTION_MS
	) {
		await prisma.apiToken.update({
			where: { id: record.id },
			data: { lastUsedAt: new Date(now) },
		})
	}
	return record.userId
}
