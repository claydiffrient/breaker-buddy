/** Share tokens are 16 random bytes, base64url-encoded (22 characters). */
export const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/

export function isShareToken(value: unknown): value is string {
	return typeof value === 'string' && SHARE_TOKEN_PATTERN.test(value)
}

/** The public, read-only page for a shared panel. */
export function sharePath(token: string) {
	return `/s/${token}`
}
