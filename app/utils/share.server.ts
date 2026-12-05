import { randomBytes } from 'node:crypto'
import { getDomainUrl } from './misc.tsx'
import { sharePath } from './share.ts'

export function generateShareToken() {
	return randomBytes(16).toString('base64url')
}

/**
 * The full URL of a panel's share page. SHARE_BASE_URL sets the origin when
 * share pages are served somewhere other than where the owner is browsing,
 * such as a Tailscale Funnel port; otherwise the current origin is used.
 */
export function getShareUrl(request: Request, token: string) {
	const base = process.env.SHARE_BASE_URL || getDomainUrl(request)
	return new URL(sharePath(token), base).href
}
