import { Link, redirect } from 'react-router'
import { PanelLayout } from '#app/components/panel-layout.tsx'
import { Button } from '#app/components/ui/button.tsx'
import { getUserId } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { type Route } from './+types/index.ts'

export const meta: Route.MetaFunction = () => [{ title: 'Breaker Buddy' }]

/** Signed-in users go straight to their panels. */
export async function loader({ request }: Route.LoaderArgs) {
	const userId = await getUserId(request)
	const user = userId
		? await prisma.user.findUnique({
				where: { id: userId },
				select: { username: true },
			})
		: null
	if (user) throw redirect(`/users/${user.username}/panels`)
	return null
}

const sampleBreaker = {
	positionEnd: null,
	amperage: 20,
	isOccupied: true,
	gfci: false,
	afci: false,
	type: 'SINGLE_POLE',
	subPosition: '',
	subpanel: null,
}

const samplePanel = {
	id: 'sample',
	label: 'Main panel',
	breakerCount: 10,
	layout: 'Odd | Even',
	orientation: 'vertical',
	breakers: [
		{ position: 1, label: 'Kitchen outlets', gfci: true },
		{ position: 2, label: 'Living room', amperage: 15 },
		{
			position: 3,
			positionEnd: 5,
			type: 'DOUBLE_POLE',
			label: 'Dryer',
			amperage: 30,
		},
		{ position: 4, label: 'Bedrooms', amperage: 15 },
		{
			position: 6,
			positionEnd: 8,
			type: 'SUBPANEL_FEEDER',
			label: null,
			amperage: 100,
			subpanel: { id: 'garage', label: 'Garage' },
		},
		{ position: 7, label: 'Dishwasher' },
		{ position: 9, label: 'Bathroom', gfci: true },
		{ position: 10, label: 'Hallway', amperage: 15 },
	].map((breaker) => ({
		...sampleBreaker,
		...breaker,
		id: String(breaker.position),
	})),
}

export default function Index() {
	return (
		<main className="container grid flex-1 content-center items-center gap-10 py-10 lg:grid-cols-2 lg:gap-16">
			<div className="max-w-xl">
				<h1 className="text-4xl font-bold tracking-tight text-balance sm:text-5xl">
					Know what every breaker controls
				</h1>
				<p className="text-muted-foreground mt-4 text-lg text-pretty">
					Draw your electrical panel, label each breaker, and list the lights,
					outlets and appliances it powers.
				</p>
				<div className="mt-8 flex flex-wrap gap-3">
					<Button asChild size="lg">
						<Link to="/signup">Create an account</Link>
					</Button>
				</div>
			</div>
			<div aria-hidden>
				<PanelLayout panel={samplePanel} />
			</div>
		</main>
	)
}
