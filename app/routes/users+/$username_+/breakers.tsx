import { data, Link } from 'react-router'
import { MobileTabBar } from '#app/components/mobile-tab-bar.tsx'
import { requireUserId } from '#app/utils/auth.server.ts'
import {
	BREAKER_TYPE_LABELS,
	breakerProtection,
	breakerSlotName,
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
		<div className="container pt-8 sm:pt-12">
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
								<ul className="divide-y rounded-lg border">
									{panel.breakers.map((breaker) => (
										<li key={breaker.id}>
											<Link
												to={`/users/${username}/panels/${panel.id}/breakers/${breaker.id}`}
												className="hover:bg-muted/50 flex items-center justify-between gap-4 px-4 py-3"
											>
												<span>
													<span className="font-medium">
														{breakerSlotName(breaker)}
														{breaker.label ? ` · ${breaker.label}` : ''}
													</span>
													<span className="text-muted-foreground block text-sm">
														{isBreakerType(breaker.type)
															? BREAKER_TYPE_LABELS[breaker.type]
															: breaker.type}{' '}
														· {breaker.amperage}A{withProtection(breaker)}
														{breaker.subpanel
															? ` · feeds ${breaker.subpanel.label}`
															: ` · ${breaker._count.fixtures} fixture${breaker._count.fixtures === 1 ? '' : 's'}`}
													</span>
												</span>
												<span aria-hidden className="text-muted-foreground">
													→
												</span>
											</Link>
										</li>
									))}
								</ul>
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
