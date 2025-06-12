import { type Route } from './+types/index.ts'

export const meta: Route.MetaFunction = () => [{ title: 'Breaker Buddy' }]

export default function Index() {
	return (
		<main className="font-poppins grid h-full place-items-center">
			<div className="grid place-items-center px-4 py-16">
				<div className="flex max-w-2xl flex-col items-center text-center">
					<h1
						data-heading
						className="text-foreground mt-8 text-4xl font-medium md:text-5xl xl:text-6xl"
					>
						Breaker Buddy
					</h1>
					<p
						data-paragraph
						className="text-muted-foreground mt-6 text-xl/7 xl:mt-8 xl:text-xl/6 xl:leading-10"
					>
						Breaker Buddy is a system for tracking breakers and panels
					</p>
				</div>
			</div>
		</main>
	)
}
