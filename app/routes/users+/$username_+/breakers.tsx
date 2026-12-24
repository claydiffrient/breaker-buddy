import { data, Link } from 'react-router'
import {
	breakerPath,
	LinkList,
	LinkRow,
} from '#app/components/breaker-list.tsx'
import { MobileTabBar } from '#app/components/mobile-tab-bar.tsx'
import { requireUserId } from '#app/utils/auth.server.ts'
import {
	BREAKER_TYPE_LABELS,
	breakerProtection,
	isBreakerType,
} from '#app/utils/breaker-rules.ts'
import { prisma } from '#app/utils/db.server.ts'
import { type Route } from './+types/breakers.ts'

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
				orderBy: [{ position: 'asc' }, { subPosition: 'asc' }],
				select: {
					id: true,
					label: true,
					type: true,
					amperage: true,
					gfci: true,
					afci: true,
					position: true,
					positionEnd: true,
					subPosition: true,
					subpanel: { select: { label: true } },
					_count: { select: { fixtures: true } },
				},
			},
		},
	})
	return data({ panels, username: params.username })
}

export default function BreakersRoute({ loaderData }: Route.ComponentProps) {
	const { panels, username } = loaderData
	const total = panels.reduce((sum, panel) => sum + panel.breakers.length, 0)
	return (
		<div className="container max-w-4xl pt-8 pb-12">
			<h1 className="text-h2 sm:text-h1 mb-6">Breakers</h1>
			{total === 0 ? (
				<p className="text-muted-foreground py-12 text-center">
					No breakers yet. Open a{' '}
					<Link to={`/users/${username}/panels`} className="underline">
						panel
					</Link>{' '}
					and click a slot to add one.
				</p>
			) : (
				<div className="space-y-8">
					{panels
						.filter((panel) => panel.breakers.length > 0)
						.map((panel) => (
							<section key={panel.id}>
								<h2 className="mb-2 text-lg font-semibold">
									<Link
										to={`/users/${username}/panels/${panel.id}`}
										className="hover:underline"
									>
										{panel.label}
									</Link>
								</h2>
								<LinkList>
									{panel.breakers.map((breaker) => (
										<LinkRow
											key={breaker.id}
											to={breakerPath(username, panel.id, breaker)}
											title={
												breaker.label ?? breaker.subpanel?.label ?? 'Unlabeled'
											}
											breaker={breaker}
											details={
												<>
													{isBreakerType(breaker.type)
														? BREAKER_TYPE_LABELS[breaker.type]
														: breaker.type}
													{withProtection(breaker)}
													{breaker.subpanel
														? ` · Feeds ${breaker.subpanel.label}`
														: ` · ${breaker._count.fixtures} fixture${breaker._count.fixtures === 1 ? '' : 's'}`}
												</>
											}
										/>
									))}
								</LinkList>
							</section>
						))}
				</div>
			)}
			<MobileTabBar username={username} />
		</div>
	)
}

export const meta: Route.MetaFunction = ({ params }) => {
	return [
		{ title: `${params.username}'s Breakers | Breaker Buddy` },
		{
			name: 'description',
			content: `Manage electrical breakers for ${params.username}`,
		},
	]
}

function withProtection(breaker: { gfci: boolean; afci: boolean }) {
	const protection = breakerProtection(breaker)
	return protection ? ` · ${protection.long}` : ''
}
