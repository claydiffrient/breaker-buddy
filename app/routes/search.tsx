import { data, Link } from 'react-router'
import { MobileTabBar } from '#app/components/mobile-tab-bar.tsx'
import { SearchBar } from '#app/components/search-bar.tsx'
import { requireUserId } from '#app/utils/auth.server.ts'
import { breakerProtection, breakerSlotName } from '#app/utils/breaker-rules.ts'
import { cn, useDelayedIsPending } from '#app/utils/misc.tsx'
import { searchPanels } from '#app/utils/search.server.ts'
import { useUser } from '#app/utils/user.ts'
import { type Route } from './+types/search.ts'

export async function loader({ request }: Route.LoaderArgs) {
	const userId = await requireUserId(request)
	const query = new URL(request.url).searchParams.get('search')?.trim() ?? ''
	return data({ query, ...(await searchPanels(userId, query)) })
}

export default function SearchRoute({ loaderData }: Route.ComponentProps) {
	const { query, panels, breakers, fixtures, unmapped } = loaderData
	const { username } = useUser()
	const isPending = useDelayedIsPending({
		formMethod: 'GET',
		formAction: '/search',
	})
	const total =
		panels.length + breakers.length + fixtures.length + unmapped.length
	const panelPath = (panelId: string) => `/users/${username}/panels/${panelId}`

	return (
		<div className="container max-w-3xl pt-8 pb-12 sm:pt-12">
			<h1 className="text-h2 sm:text-h1 mb-6">Search</h1>
			<SearchBar
				action="/search"
				label="Search your panels"
				status="idle"
				autoFocus
				autoSubmit
			/>
			<p role="status" className="text-muted-foreground mt-4 text-sm">
				{!query
					? 'Type a light, outlet, appliance, room, breaker or panel to find where it is.'
					: total === 0
						? `Nothing matches “${query}”.`
						: `${total} ${total === 1 ? 'match' : 'matches'} for “${query}”`}
			</p>
			<div className={cn('mt-6 space-y-8', isPending && 'opacity-50')}>
				<Results title="Fixtures">
					{fixtures.map(({ id, name, room, breaker }) => (
						<Result
							key={id}
							to={`${panelPath(breaker.panel.id)}/breakers/${breaker.id}`}
							title={name}
							details={[
								breaker.label,
								panelName(breaker.panel),
								room && `Room: ${room.name}`,
							]}
							breaker={breaker}
						/>
					))}
				</Results>
				<Results title="Fixtures without a known breaker">
					{unmapped.map(({ id, name, room }) => (
						<Result
							key={id}
							to={`/users/${username}/fixtures`}
							title={name}
							details={['Breaker not known yet', room && `Room: ${room.name}`]}
						/>
					))}
				</Results>
				<Results title="Breakers">
					{breakers.map((breaker) => (
						<Result
							key={breaker.id}
							to={`${panelPath(breaker.panel.id)}/breakers/${breaker.id}`}
							title={
								breaker.label ||
								(breaker.subpanel
									? `${breaker.subpanel.label} feeder`
									: 'Unlabeled')
							}
							details={[
								panelName(breaker.panel),
								breakerProtection(breaker)?.long,
								breaker.subpanel
									? `Feeds ${breaker.subpanel.label}`
									: breaker.fixtures.map((fixture) => fixture.name).join(', '),
							]}
							breaker={breaker}
						/>
					))}
				</Results>
				<Results title="Panels">
					{panels.map((panel) => (
						<Result
							key={panel.id}
							to={panelPath(panel.id)}
							title={panel.label}
							details={[panel.location]}
						/>
					))}
				</Results>
			</div>
			<MobileTabBar username={username} />
		</div>
	)
}

function panelName(panel: { label: string; location: string }) {
	return panel.location ? `${panel.label} (${panel.location})` : panel.label
}

function Results({
	title,
	children,
}: {
	title: string
	children: React.ReactNode[]
}) {
	if (children.length === 0) return null
	return (
		<section>
			<h2 className="mb-2 text-lg font-semibold">{title}</h2>
			<ul className="divide-y rounded-lg border">{children}</ul>
		</section>
	)
}

/** One match, with the breaker to turn off (if there is one) at the end. */
function Result({
	to,
	title,
	details,
	breaker,
}: {
	to: string
	title: string
	details: Array<string | null | undefined>
	breaker?: {
		position: number
		positionEnd: number | null
		subPosition: string
		amperage: number
	}
}) {
	return (
		<li>
			<Link
				to={to}
				className="hover:bg-muted/50 flex items-center justify-between gap-4 px-4 py-3"
			>
				<span className="min-w-0 wrap-anywhere">
					<span className="font-medium">{title}</span>
					<span className="text-muted-foreground block text-sm">
						{details.filter(Boolean).join(' · ')}
					</span>
				</span>
				{breaker ? (
					<span className="flex shrink-0 items-center gap-2 rounded bg-slate-800 px-3 py-2 text-sm font-semibold text-white">
						{breakerSlotName(breaker)}
						<span className="rounded-sm bg-white px-1.5 text-xs leading-5 text-slate-900">
							{breaker.amperage}A
						</span>
					</span>
				) : (
					<span aria-hidden className="text-muted-foreground">
						→
					</span>
				)}
			</Link>
		</li>
	)
}

export const meta: Route.MetaFunction = () => [
	{ title: 'Search | Breaker Buddy' },
]
