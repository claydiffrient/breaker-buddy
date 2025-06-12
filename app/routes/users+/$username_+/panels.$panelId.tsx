import { data } from 'react-router'
import { requireUserId } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { type Route } from './+types/panels.$panelId.ts'

export async function loader({ request, params }: Route.LoaderArgs) {
	const userId = await requireUserId(request)
	
	const panel = await prisma.panel.findFirst({
		where: { 
			id: params.panelId,
			ownerId: userId, // Ensure user owns this panel
		},
		include: {
			breakers: {
				include: {
					fixtures: true,
				},
			},
		},
	})

	if (!panel) {
		throw new Response('Panel not found', { status: 404 })
	}

	return data({ panel, username: params.username })
}

export default function PanelDetailRoute({ loaderData }: Route.ComponentProps) {
	const { panel } = loaderData

	return (
		<div className="container pt-12">
			<div className="mb-8">
				<h1 className="text-h1 mb-2">{panel.label}</h1>
				<p className="text-muted-foreground">
					Panel details and breaker management
				</p>
			</div>

			<div className="grid gap-8 lg:grid-cols-3">
				{/* Panel Information */}
				<div className="lg:col-span-1">
					<div className="rounded-lg border p-6">
						<h2 className="text-lg font-semibold mb-4">Panel Information</h2>
						<div className="space-y-3">
							<div>
								<span className="text-sm font-medium">Orientation:</span>
								<p className="text-muted-foreground capitalize">{panel.orientation}</p>
							</div>
							<div>
								<span className="text-sm font-medium">Rows:</span>
								<p className="text-muted-foreground">{panel.rows}</p>
							</div>
							<div>
								<span className="text-sm font-medium">Breaker Count:</span>
								<p className="text-muted-foreground">{panel.breakerCount}</p>
							</div>
							<div>
								<span className="text-sm font-medium">Layout:</span>
								<p className="text-muted-foreground">{panel.layout}</p>
							</div>
							<div>
								<span className="text-sm font-medium">Panel Amperage:</span>
								<p className="text-muted-foreground">{panel.panelAmperage} amps</p>
							</div>
							<div>
								<span className="text-sm font-medium">Default Breaker Size:</span>
								<p className="text-muted-foreground">{panel.defaultBreakerSize} amps</p>
							</div>
						</div>
					</div>
				</div>

				{/* Panel Layout Visualization */}
				<div className="lg:col-span-2">
					<div className="rounded-lg border p-6">
						<h2 className="text-lg font-semibold mb-4">Panel Layout</h2>
						<div className="text-center py-12 text-muted-foreground">
							<p className="mb-2">Panel layout visualization coming soon</p>
							<p className="text-sm">
								This will show a visual representation of the {panel.orientation} panel
								with {panel.breakerCount} breaker slots arranged in {panel.rows} row{panel.rows > 1 ? 's' : ''}
							</p>
						</div>
					</div>
				</div>
			</div>

			{/* Breakers Section */}
			<div className="mt-8">
				<div className="rounded-lg border p-6">
					<h2 className="text-lg font-semibold mb-4">Breakers</h2>
					{panel.breakers.length === 0 ? (
						<div className="text-center py-8 text-muted-foreground">
							<p className="mb-2">No breakers added yet</p>
							<p className="text-sm">
								Breaker management will be available in a future update
							</p>
						</div>
					) : (
						<div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
							{panel.breakers.map((breaker) => (
								<div
									key={breaker.id}
									className="rounded border p-4"
								>
									<p className="font-medium">Breaker {breaker.id}</p>
									<p className="text-sm text-muted-foreground">
										{breaker.fixtures.length} fixture{breaker.fixtures.length !== 1 ? 's' : ''}
									</p>
								</div>
							))}
						</div>
					)}
				</div>
			</div>
		</div>
	)
}

export const meta: Route.MetaFunction = ({ data, params }) => {
	const panel = data?.panel
	return [
		{ title: panel ? `${panel.label} | ${params.username}'s Panels | Breaker Buddy` : 'Panel | Breaker Buddy' },
		{
			name: 'description',
			content: panel ? `Details for ${panel.label} electrical panel` : 'Panel details',
		},
	]
}
