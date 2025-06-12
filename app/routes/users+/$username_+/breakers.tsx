import { type Route } from './+types/breakers.ts'

export default function BreakersRoute() {
	return (
		<div className="container pt-12">
			<h1 className="text-h1">Breakers</h1>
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
