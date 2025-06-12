import { data, redirect } from 'react-router'
import { requireUserId } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { AddPanelModal } from '#app/components/add-panel-modal.tsx'
import { type Route } from './+types/panels.ts'

export async function loader({ request, params }: Route.LoaderArgs) {
	try {
		const userId = await requireUserId(request)

		// Debug: Check if prisma is available
		if (!prisma) {
			console.error('Prisma client is undefined')
			throw new Response('Database connection error', { status: 500 })
		}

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
				orientation: true,
				rows: true,
				breakerCount: true,
				layout: true,
				panelAmperage: true,
				defaultBreakerSize: true,
				createdAt: true,
				updatedAt: true,
			},
		})

		return data({ panels, username: params.username })
	} catch (error) {
		console.error('Error in panels loader:', error)
		throw error
	}
}

export async function action({ request, params }: Route.ActionArgs) {
	const userId = await requireUserId(request)
	const formData = await request.formData()

	const label = formData.get('label')
	const orientation = formData.get('orientation')
	const rows = formData.get('rows')
	const breakerCount = formData.get('breakerCount')
	const layout = formData.get('layout')
	const panelAmperage = formData.get('panelAmperage')
	const defaultBreakerSize = formData.get('defaultBreakerSize')

	// Basic validation
	if (
		typeof label !== 'string' ||
		typeof orientation !== 'string' ||
		typeof rows !== 'string' ||
		typeof breakerCount !== 'string' ||
		typeof layout !== 'string' ||
		typeof panelAmperage !== 'string' ||
		typeof defaultBreakerSize !== 'string'
	) {
		throw new Response('Invalid form data', { status: 400 })
	}

	const panel = await prisma.panel.create({
		data: {
			label,
			orientation,
			rows: parseInt(rows, 10),
			breakerCount: parseInt(breakerCount, 10),
			layout,
			panelAmperage: parseInt(panelAmperage, 10),
			defaultBreakerSize: parseInt(defaultBreakerSize, 10),
			ownerId: userId,
		},
	})

	return redirect(`/users/${params.username}/panels/${panel.id}`)
}

export default function PanelsRoute({ loaderData }: Route.ComponentProps) {
	return (
		<div className="container pt-12">
			<div className="mb-8 flex items-center justify-between">
				<h1 className="text-h1">Panels</h1>
				<AddPanelModal />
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
						<div
							key={panel.id}
							className="rounded-lg border p-6 transition-shadow hover:shadow-md"
						>
							<h3 className="mb-2 text-lg font-semibold">{panel.label}</h3>
							<div className="text-muted-foreground space-y-1 text-sm">
								<p>
									{panel.orientation} • {panel.rows} row
									{panel.rows > 1 ? 's' : ''}
								</p>
								<p>{panel.breakerCount} breakers</p>
								<p>{panel.panelAmperage} amps</p>
							</div>
							{/* TODO: Add visual representation of panel layout */}
						</div>
					))}
				</div>
			)}
		</div>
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
