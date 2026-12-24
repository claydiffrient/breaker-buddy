import { data, Link, redirect } from 'react-router'
import { MiniPanel } from '#app/components/mini-panel.tsx'
import { PanelFormModal } from '#app/components/panel-form-modal.tsx'
import { Button } from '#app/components/ui/button.tsx'
import { Icon } from '#app/components/ui/icon.tsx'
import { requireUserId } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { createPanel, failureData } from '#app/utils/panels.server.ts'
import { type Route } from './+types/panels.index.ts'

export async function loader({ request, params }: Route.LoaderArgs) {
	const userId = await requireUserId(request)

	// Verify the user exists and matches the username in the URL
	const user = await prisma.user.findFirst({
		where: {
			id: userId,
			username: params.username,
		},
		select: { id: true, username: true },
	})

	if (!user) {
		throw new Response('User not found', { status: 404 })
	}

	const panels = await prisma.panel.findMany({
		where: { ownerId: userId },
		orderBy: { updatedAt: 'desc' },
		select: {
			id: true,
			label: true,
			location: true,
			orientation: true,
			rows: true,
			breakerCount: true,
			layout: true,
			panelAmperage: true,
			defaultBreakerSize: true,
			createdAt: true,
			updatedAt: true,
			breakers: {
				select: {
					position: true,
					positionEnd: true,
					subPosition: true,
					type: true,
					gfci: true,
					afci: true,
				},
			},
			fedBy: { select: { panel: { select: { label: true } } } },
		},
	})

	return data({ panels, username: params.username })
}

export async function action({ request, params }: Route.ActionArgs) {
	const userId = await requireUserId(request)
	const formData = await request.formData()
	const result = await createPanel(userId, Object.fromEntries(formData))
	if (!result.ok) return failureData(result)
	return redirect(`/users/${params.username}/panels/${result.value.id}`)
}

export default function PanelsIndexRoute({ loaderData }: Route.ComponentProps) {
	return (
		<main className="container pt-8 pb-12">
			<div className="mb-6 flex items-center justify-between">
				<h1 className="text-h1">Panels</h1>
				<PanelFormModal
					trigger={
						<Button>
							<Icon name="plus" className="mr-2">
								Add Panel
							</Icon>
						</Button>
					}
				/>
			</div>

			{loaderData.panels.length === 0 ? (
				<div className="py-12 text-center">
					<p className="text-muted-foreground mb-4 text-lg">
						No panels created yet
					</p>
					<p className="text-muted-foreground">
						Create your first panel to get started
					</p>
				</div>
			) : (
				<div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
					{loaderData.panels.map((panel) => (
						<Link
							key={panel.id}
							to={`/users/${loaderData.username}/panels/${panel.id}`}
							className="bg-card hover:border-primary focus-visible:ring-ring flex gap-4 rounded-xl border p-4 transition-colors focus-visible:ring-2 focus-visible:outline-none"
						>
							<MiniPanel panel={panel} className="h-28 w-20 shrink-0" />
							<div className="min-w-0">
								<h2 className="text-lg font-bold wrap-anywhere">
									{panel.label}
								</h2>
								<p className="text-muted-foreground text-sm">
									{[panel.location, `${panel.panelAmperage}A`]
										.filter(Boolean)
										.join(' · ')}
								</p>
								<p className="text-muted-foreground mt-2 text-sm">
									{panel.breakers.length} breaker
									{panel.breakers.length === 1 ? '' : 's'} in{' '}
									{panel.breakerCount} slots
								</p>
								{panel.fedBy ? (
									<p className="text-muted-foreground text-sm">
										Fed from {panel.fedBy.panel.label}
									</p>
								) : null}
							</div>
						</Link>
					))}
				</div>
			)}
		</main>
	)
}

export const meta: Route.MetaFunction = ({ params }) => {
	return [
		{ title: `${params.username}'s Panels | Breaker Buddy` },
		{
			name: 'description',
			content: `Manage electrical panels for ${params.username}`,
		},
	]
}
