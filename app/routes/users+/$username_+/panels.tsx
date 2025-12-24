import { data, redirect, Outlet } from 'react-router'
import { requireUserId } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { type Route } from './+types/panels.ts'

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

	return data({ username: params.username })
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

export default function PanelsRoute() {
	return <Outlet />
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
