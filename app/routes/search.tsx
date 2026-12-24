import { data } from 'react-router'
import {
	breakerPath,
	LinkList,
	LinkRow,
} from '#app/components/breaker-list.tsx'
import { MobileTabBar } from '#app/components/mobile-tab-bar.tsx'
import { SearchBar } from '#app/components/search-bar.tsx'
import { requireUserId } from '#app/utils/auth.server.ts'
import { breakerProtection } from '#app/utils/breaker-rules.ts'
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
						<LinkRow
							key={id}
							to={breakerPath(username, breaker.panel.id, breaker)}
							title={name}
							details={joinDetails([
								breaker.label,
								panelName(breaker.panel),
								room && `Room: ${room.name}`,
							])}
							breaker={breaker}
						/>
					))}
				</Results>
				<Results title="Fixtures without a known breaker">
					{unmapped.map(({ id, name, room }) => (
						<LinkRow
							key={id}
							to={`/users/${username}/fixtures`}
							title={name}
							details={joinDetails([
								'Breaker not known yet',
								room && `Room: ${room.name}`,
							])}
						/>
					))}
				</Results>
				<Results title="Breakers">
					{breakers.map((breaker) => (
						<LinkRow
							key={breaker.id}
							to={breakerPath(username, breaker.panel.id, breaker)}
							title={
								breaker.label ||
								(breaker.subpanel
									? `${breaker.subpanel.label} feeder`
									: 'Unlabeled')
							}
							details={joinDetails([
								panelName(breaker.panel),
								breakerProtection(breaker)?.long,
								breaker.subpanel
									? `Feeds ${breaker.subpanel.label}`
									: breaker.fixtures.map((fixture) => fixture.name).join(', '),
								breaker.notes,
							])}
							breaker={breaker}
						/>
					))}
				</Results>
				<Results title="Panels">
					{panels.map((panel) => (
						<LinkRow
							key={panel.id}
							to={`/users/${username}/panels/${panel.id}`}
							title={panel.label}
							details={joinDetails([panel.location, panel.notes])}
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

function joinDetails(details: Array<string | null | undefined>) {
	const text = details.filter(Boolean).join(' · ')
	// Notes can be long
	return text ? <span className="line-clamp-3">{text}</span> : null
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
			<LinkList>{children}</LinkList>
		</section>
	)
}

export const meta: Route.MetaFunction = () => [
	{ title: 'Search | Breaker Buddy' },
]
