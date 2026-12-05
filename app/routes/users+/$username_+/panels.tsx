import { data, Outlet } from 'react-router'
import { MobileTabBar } from '#app/components/mobile-tab-bar.tsx'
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

export default function PanelsRoute({ loaderData }: Route.ComponentProps) {
	return (
		<>
			<Outlet />
			<MobileTabBar username={loaderData.username} />
		</>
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
