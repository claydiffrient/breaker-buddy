import { data, Link } from 'react-router'
import {
	breakerPath,
	LinkList,
	LinkRow,
} from '#app/components/breaker-list.tsx'
import { MobileTabBar } from '#app/components/mobile-tab-bar.tsx'
import { requireUserId } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { type Route } from './+types/fixtures.ts'

export async function loader({ request, params }: Route.LoaderArgs) {
	const userId = await requireUserId(request)
	const user = await prisma.user.findFirst({
		where: { id: userId, username: params.username },
		select: { id: true },
	})
	if (!user) throw new Response('User not found', { status: 404 })

	const panels = await prisma.panel.findMany({
		where: { ownerId: userId },
		orderBy: { label: 'asc' },
		select: {
			id: true,
			label: true,
			breakers: {
				where: { fixtures: { some: {} } },
				orderBy: [{ position: 'asc' }, { subPosition: 'asc' }],
				select: {
					id: true,
					label: true,
					position: true,
					positionEnd: true,
					amperage: true,
					subPosition: true,
					fixtures: {
						orderBy: { name: 'asc' },
						select: {
							id: true,
							name: true,
							room: { select: { name: true } },
						},
					},
				},
			},
		},
	})
	const unmapped = await prisma.fixture.findMany({
		where: { ownerId: userId, breakerId: null },
		orderBy: { name: 'asc' },
		select: { id: true, name: true, room: { select: { name: true } } },
	})
	return data({ panels, unmapped, username: params.username })
}

export default function FixturesRoute({ loaderData }: Route.ComponentProps) {
	const { panels, unmapped, username } = loaderData
	const withFixtures = panels.filter((panel) => panel.breakers.length > 0)
	return (
		<div className="container max-w-4xl pt-8 pb-12">
			<h1 className="text-h2 sm:text-h1 mb-6">Fixtures</h1>
			{withFixtures.length === 0 && unmapped.length === 0 ? (
				<p className="text-muted-foreground py-12 text-center">
					No fixtures yet. Open a breaker from the{' '}
					<Link to={`/users/${username}/breakers`} className="underline">
						breakers list
					</Link>{' '}
					to add one.
				</p>
			) : (
				<div className="space-y-8">
					{withFixtures.map((panel) => (
						<section key={panel.id}>
							<h2 className="mb-2 text-lg font-semibold">{panel.label}</h2>
							<LinkList>
								{panel.breakers.flatMap((breaker) =>
									breaker.fixtures.map((fixture) => (
										<LinkRow
											key={fixture.id}
											to={breakerPath(username, panel.id, breaker)}
											title={fixture.name}
											breaker={breaker}
											details={[breaker.label, fixture.room?.name]
												.filter(Boolean)
												.join(' · ')}
										/>
									)),
								)}
							</LinkList>
						</section>
					))}
					{unmapped.length > 0 ? (
						<section aria-labelledby="unmapped-heading">
							<h2 id="unmapped-heading" className="text-lg font-semibold">
								Breaker not known yet
							</h2>
							<p className="text-muted-foreground mb-2 text-sm">
								To find their breakers, open{' '}
								<Link to={`/users/${username}/panels`} className="underline">
									a panel
								</Link>{' '}
								and choose Map circuits.
							</p>
							<LinkList>
								{unmapped.map((fixture) => (
									<li key={fixture.id} className="px-4 py-3">
										<span className="font-medium">{fixture.name}</span>
										{fixture.room ? (
											<span className="text-muted-foreground block text-sm">
												{fixture.room.name}
											</span>
										) : null}
									</li>
								))}
							</LinkList>
						</section>
					) : null}
				</div>
			)}
			<MobileTabBar username={username} />
		</div>
	)
}

export const meta: Route.MetaFunction = ({ params }) => {
	return [
		{ title: `${params.username}'s Fixtures | Breaker Buddy` },
		{
			name: 'description',
			content: `Manage electrical fixtures for ${params.username}`,
		},
	]
}
