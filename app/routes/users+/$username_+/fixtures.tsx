import { type Route } from './+types/fixtures.ts'

export default function FixturesRoute() {
	return (
		<div className="container pt-12">
			<h1 className="text-h1">Fixtures</h1>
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
