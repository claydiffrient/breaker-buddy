import { data, redirect } from 'react-router'
import { z } from 'zod'
import { breakerPath } from '#app/components/breaker-list.tsx'
import { requireUserId } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import {
	FixtureActionSchema,
	type FormResult,
} from '#app/utils/panel-validation.ts'
import {
	createFixture,
	deleteFixture,
	failureData,
	updateFixture,
} from '#app/utils/panels.server.ts'
import { type Route } from './+types/panels.$panelId_.breakers.$breakerId.ts'

async function requireBreaker(
	request: Request,
	params: Route.LoaderArgs['params'],
) {
	const userId = await requireUserId(request)
	const breaker = await prisma.breaker.findFirst({
		where: {
			id: params.breakerId,
			panelId: params.panelId,
			panel: { ownerId: userId },
		},
		select: { id: true, position: true, subPosition: true },
	})
	if (!breaker) throw new Response('Breaker not found', { status: 404 })
	return { userId, breaker }
}

/** A breaker's page is its slot in the panel; old links here still work. */
export async function loader({ request, params }: Route.LoaderArgs) {
	const { breaker } = await requireBreaker(request, params)
	return redirect(breakerPath(params.username, params.panelId, breaker))
}

export async function action({ request, params }: Route.ActionArgs) {
	const { userId, breaker } = await requireBreaker(request, params)
	const formData = await request.formData()

	const submission = FixtureActionSchema.safeParse(Object.fromEntries(formData))
	if (!submission.success) {
		const { fieldErrors, formErrors } = z.flattenError(submission.error)
		return data(
			{ status: 'error', fieldErrors, formErrors } satisfies FormResult,
			{ status: 400 },
		)
	}
	const input = submission.data

	const result =
		input.intent === 'create-fixture'
			? await createFixture(userId, {
					breakerId: breaker.id,
					name: input.name,
					room: input.room,
					watts: input.watts,
				})
			: input.intent === 'update-fixture'
				? await updateFixture(userId, {
						fixtureId: input.fixtureId,
						name: input.name,
						room: input.room,
						watts: input.watts,
						breakerId: input.breakerId,
						// Only fixtures on this page's breaker
						onBreakerId: breaker.id,
					})
				: await deleteFixture(userId, {
						fixtureId: input.fixtureId,
						onBreakerId: breaker.id,
					})
	return result.ok
		? data({ status: 'success' } satisfies FormResult)
		: failureData(result)
}
