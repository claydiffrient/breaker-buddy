import { useState } from 'react'
import { flushSync } from 'react-dom'
import { data, Link } from 'react-router'
import { BreakerTag } from '#app/components/breaker-list.tsx'
import { GeneralErrorBoundary } from '#app/components/error-boundary.tsx'
import { PanelLayout, PanelLegend } from '#app/components/panel-layout.tsx'
import { Icon } from '#app/components/ui/icon.tsx'
import { Input } from '#app/components/ui/input.tsx'
import {
	BREAKER_TYPE_LABELS,
	breakerProtection,
	isBreakerType,
	isInUse,
} from '#app/utils/breaker-rules.ts'
import { prisma } from '#app/utils/db.server.ts'
import { pipeHeaders } from '#app/utils/headers.server.ts'
import { type Photo, sharedPhotoSrc } from '#app/utils/panel-photos.ts'
import { isShareToken, sharePath } from '#app/utils/share.ts'
import { type Route } from './+types/$token.ts'

const SHARE_PAGE_HEADERS = {
	'Cache-Control': 'private, no-cache',
	// Keep share pages out of search results, and keep the token out of the
	// Referer header when someone follows a link away from the page
	'X-Robots-Tag': 'noindex, nofollow',
	'Referrer-Policy': 'no-referrer',
}

const photoList = {
	orderBy: { createdAt: 'asc' },
	select: { id: true, caption: true },
} as const

/**
 * The public, read-only view of a shared panel: what someone sees after
 * scanning the QR code on the panel door. No sign-in needed; it shows only
 * the panel's own details and never who owns it.
 */
export async function loader({ params }: Route.LoaderArgs) {
	const panel = isShareToken(params.token)
		? await prisma.panel.findUnique({
				where: { shareToken: params.token },
				select: {
					label: true,
					location: true,
					breakerCount: true,
					layout: true,
					orientation: true,
					defaultBreakerSize: true,
					panelAmperage: true,
					shareDetails: true,
					breakers: {
						orderBy: [{ position: 'asc' }, { subPosition: 'asc' }],
						select: {
							id: true,
							position: true,
							positionEnd: true,
							subPosition: true,
							amperage: true,
							label: true,
							isOccupied: true,
							gfci: true,
							afci: true,
							type: true,
							fixtures: {
								orderBy: { name: 'asc' },
								select: { id: true, name: true },
							},
							subpanel: {
								select: { id: true, label: true, shareToken: true },
							},
						},
					},
					fedBy: {
						select: {
							position: true,
							positionEnd: true,
							panel: { select: { label: true, shareToken: true } },
						},
					},
				},
			})
		: null

	if (!panel) {
		throw new Response('This share link is not valid or has been turned off', {
			status: 404,
		})
	}

	// Photos and notes are only read, let alone sent, when the owner shows them
	const details = panel.shareDetails
		? await prisma.panel.findUnique({
				where: { shareToken: params.token },
				select: {
					notes: true,
					photos: photoList,
					breakers: { select: { id: true, notes: true, photos: photoList } },
				},
			})
		: null
	const breakerDetails = new Map(details?.breakers.map((b) => [b.id, b]))

	// Link only to related panels that are themselves shared; an unshared
	// panel's token never leaves the server
	const breakers = panel.breakers.map(({ subpanel, ...breaker }) => ({
		...breaker,
		notes: breakerDetails.get(breaker.id)?.notes ?? '',
		photos: breakerDetails.get(breaker.id)?.photos ?? [],
		subpanel: subpanel
			? {
					id: subpanel.id,
					label: subpanel.label,
					href: subpanel.shareToken ? sharePath(subpanel.shareToken) : null,
				}
			: null,
	}))
	const fedBy = panel.fedBy
		? {
				label: panel.fedBy.panel.label,
				slots:
					panel.fedBy.positionEnd != null
						? `${panel.fedBy.position}–${panel.fedBy.positionEnd}`
						: `${panel.fedBy.position}`,
				href: panel.fedBy.panel.shareToken
					? sharePath(panel.fedBy.panel.shareToken)
					: null,
			}
		: null

	return data(
		{
			panel: {
				...panel,
				id: 'shared',
				breakers,
				fedBy,
				notes: details?.notes ?? '',
				photos: details?.photos ?? [],
			},
			shareToken: params.token,
		},
		{ headers: { 'Cache-Control': SHARE_PAGE_HEADERS['Cache-Control'] } },
	)
}

export const headers: Route.HeadersFunction = (args) => {
	const headers = pipeHeaders(args)
	for (const [name, value] of Object.entries(SHARE_PAGE_HEADERS)) {
		headers.set(name, value)
	}
	return headers
}

function SharedDetails({
	notes,
	photos,
	shareToken,
}: {
	notes: string
	photos: Photo[]
	shareToken: string
}) {
	return (
		<>
			{notes ? (
				<p className="mt-2 text-sm wrap-anywhere whitespace-pre-line">
					{notes}
				</p>
			) : null}
			{photos.length > 0 ? (
				<ul className="mt-3 flex flex-wrap gap-2">
					{photos.map((photo) => (
						<li key={photo.id}>
							<a
								href={sharedPhotoSrc(shareToken, photo.id)}
								target="_blank"
								rel="noreferrer"
								className="focus-visible:ring-ring block rounded-md focus-visible:ring-4 focus-visible:outline-none"
							>
								<img
									src={sharedPhotoSrc(shareToken, photo.id, 'thumb')}
									alt={photo.caption || 'Photo without a caption'}
									loading="lazy"
									className="bg-muted size-28 rounded-md object-cover"
								/>
							</a>
						</li>
					))}
				</ul>
			) : null}
		</>
	)
}

function slotName(breaker: {
	position: number
	positionEnd: number | null
	subPosition: string
}) {
	return breaker.positionEnd != null
		? `Slots ${breaker.position}–${breaker.positionEnd}`
		: `Slot ${breaker.position}${breaker.subPosition}`
}

export default function SharedPanelRoute({ loaderData }: Route.ComponentProps) {
	const { panel, shareToken } = loaderData
	const [query, setQuery] = useState('')
	const needle = query.trim().toLowerCase()
	const breakers = needle
		? panel.breakers.filter((breaker) =>
				[
					breaker.label,
					slotName(breaker),
					String(breaker.position),
					`${breaker.amperage}a`,
					breakerProtection(breaker)?.long,
					breaker.subpanel?.label,
					breaker.notes,
					...breaker.photos.map((photo) => photo.caption),
					...breaker.fixtures.map((f) => f.name),
				].some((text) => text?.toLowerCase().includes(needle)),
			)
		: panel.breakers

	// A slot links to its breaker in the list below. When a search has hidden
	// that breaker, clear the search before the browser follows the link.
	const showLinkedBreaker = (event: React.MouseEvent) => {
		const link = (event.target as Element).closest('a[href^="#breaker-"]')
		const id = link?.getAttribute('href')?.slice('#breaker-'.length)
		if (id && !breakers.some((breaker) => breaker.id === id)) {
			flushSync(() => setQuery(''))
		}
	}

	return (
		<div className="container max-w-3xl pt-4 pb-12 sm:pt-8">
			<header className="mb-6">
				<p className="text-muted-foreground mb-1 text-sm">
					<Icon name="lightning-bolt" className="mr-1 size-4" />
					Shared breaker panel
				</p>
				<h1 className="text-h2 sm:text-h1 mb-1">{panel.label}</h1>
				{panel.location ? (
					<p className="text-muted-foreground">{panel.location}</p>
				) : null}
				<p className="text-muted-foreground text-sm">
					{panel.panelAmperage}A panel · {panel.breakers.length} breaker
					{panel.breakers.length === 1 ? '' : 's'}
				</p>
				{panel.fedBy ? (
					<p className="text-muted-foreground text-sm">
						Fed from{' '}
						{panel.fedBy.href ? (
							<Link to={panel.fedBy.href} className="underline">
								{panel.fedBy.label}
							</Link>
						) : (
							panel.fedBy.label
						)}
						, {panel.fedBy.slots.includes('–') ? 'slots' : 'slot'}{' '}
						{panel.fedBy.slots}
					</p>
				) : null}
			</header>

			<section
				aria-labelledby="layout-heading"
				className="mb-8"
				onClick={showLinkedBreaker}
			>
				<h2 id="layout-heading" className="sr-only">
					Panel layout
				</h2>
				<PanelLayout
					panel={panel}
					getBreakerHref={(breaker) => `#breaker-${breaker.id}`}
				/>
				<PanelLegend className="mt-3" />
			</section>

			{panel.notes || panel.photos.length > 0 ? (
				<section aria-labelledby="details-heading" className="mb-8">
					<h2 id="details-heading" className="mb-2 text-lg font-semibold">
						About this panel
					</h2>
					<SharedDetails
						notes={panel.notes}
						photos={panel.photos}
						shareToken={shareToken}
					/>
				</section>
			) : null}

			<section aria-labelledby="breakers-heading">
				<div className="mb-4 flex flex-wrap items-end justify-between gap-3">
					<h2 id="breakers-heading" className="text-lg font-semibold">
						Breakers
					</h2>
					{panel.breakers.length > 0 ? (
						<label className="w-full sm:w-64">
							<span className="sr-only">Find a breaker</span>
							<Input
								type="search"
								placeholder="Find a breaker or fixture"
								value={query}
								onChange={(event) => setQuery(event.currentTarget.value)}
							/>
						</label>
					) : null}
				</div>
				{panel.breakers.length === 0 ? (
					<p className="text-muted-foreground py-8 text-center">
						No breakers have been recorded for this panel yet.
					</p>
				) : breakers.length === 0 ? (
					<p className="text-muted-foreground py-8 text-center">
						No breakers match “{query.trim()}”.
					</p>
				) : (
					<ul className="grid gap-3 sm:grid-cols-2">
						{breakers.map((breaker) => (
							<li
								key={breaker.id}
								id={`breaker-${breaker.id}`}
								className="target:ring-primary bg-card scroll-mt-4 rounded-lg border p-4 target:ring-2"
							>
								<BreakerTag breaker={breaker} />
								<p className="mt-2 text-lg font-semibold">
									{breaker.label ||
										(breaker.subpanel
											? `${breaker.subpanel.label} feeder`
											: 'Unlabeled')}
								</p>
								<p className="text-muted-foreground text-sm">
									{breaker.amperage}A ·{' '}
									{isBreakerType(breaker.type)
										? BREAKER_TYPE_LABELS[breaker.type]
										: breaker.type}
									{withProtection(breaker)}
									{isInUse(breaker) ? '' : ' · Not in use'}
								</p>
								{breaker.subpanel ? (
									<p className="mt-2 text-sm">
										Feeds{' '}
										{breaker.subpanel.href ? (
											<Link
												to={breaker.subpanel.href}
												className="text-primary font-medium underline"
											>
												{breaker.subpanel.label}
											</Link>
										) : (
											<span className="font-medium">
												{breaker.subpanel.label}
											</span>
										)}
									</p>
								) : breaker.fixtures.length > 0 ? (
									<ul className="mt-2 list-inside list-disc text-sm">
										{breaker.fixtures.map((fixture) => (
											<li key={fixture.id}>{fixture.name || 'Unnamed'}</li>
										))}
									</ul>
								) : null}
								<SharedDetails
									notes={breaker.notes}
									photos={breaker.photos}
									shareToken={shareToken}
								/>
							</li>
						))}
					</ul>
				)}
			</section>
		</div>
	)
}

export const meta: Route.MetaFunction = ({ loaderData }) => [
	{
		title: loaderData
			? `${loaderData.panel.label} | Breaker Buddy`
			: 'Shared panel | Breaker Buddy',
	},
	{ name: 'robots', content: 'noindex, nofollow' },
]

export function ErrorBoundary() {
	return (
		<GeneralErrorBoundary
			statusHandlers={{
				404: () => (
					<div className="flex flex-col items-center gap-4 py-16 text-center">
						<h1 className="text-h3">Panel not found</h1>
						<p className="text-muted-foreground max-w-md">
							This share link isn’t valid or has been turned off. Ask the
							panel’s owner for a new link.
						</p>
					</div>
				),
			}}
		/>
	)
}

function withProtection(breaker: { gfci: boolean; afci: boolean }) {
	const protection = breakerProtection(breaker)
	return protection ? ` · ${protection.long}` : ''
}
