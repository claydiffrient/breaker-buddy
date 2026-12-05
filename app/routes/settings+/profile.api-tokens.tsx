import { formatDistanceToNow } from 'date-fns'
import { data, Form, useActionData, useNavigation } from 'react-router'
import { z } from 'zod'
import { Field } from '#app/components/forms.tsx'
import { Button } from '#app/components/ui/button.tsx'
import { Icon } from '#app/components/ui/icon.tsx'
import { StatusButton } from '#app/components/ui/status-button.tsx'
import { createApiToken } from '#app/utils/api-token.server.ts'
import { requireUserId } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { getDomainUrl } from '#app/utils/misc.tsx'
import { type Route } from './+types/profile.api-tokens.ts'

export const handle = {
	breadcrumb: <Icon name="lightning-bolt">API tokens</Icon>,
}

const TOKEN_NAME_MAX = 100

const TokenNameSchema = z
	.string({ error: 'Name is required' })
	.trim()
	.min(1, 'Name is required')
	.max(TOKEN_NAME_MAX, `Name must be ${TOKEN_NAME_MAX} characters or less`)

export async function loader({ request }: Route.LoaderArgs) {
	const userId = await requireUserId(request)
	const tokens = await prisma.apiToken.findMany({
		where: { userId },
		orderBy: { createdAt: 'desc' },
		select: { id: true, name: true, createdAt: true, lastUsedAt: true },
	})
	return { tokens, mcpUrl: `${getDomainUrl(request)}/mcp` }
}

export async function action({ request }: Route.ActionArgs) {
	const userId = await requireUserId(request)
	const formData = await request.formData()
	const intent = formData.get('intent')

	if (intent === 'create') {
		const name = TokenNameSchema.safeParse(formData.get('name'))
		if (!name.success) {
			return data(
				{
					status: 'error',
					errors: name.error.issues.map((issue) => issue.message),
				} as const,
				{ status: 400 },
			)
		}
		const created = await createApiToken(userId, name.data)
		return {
			status: 'created',
			token: created.token,
			name: created.name,
		} as const
	}

	if (intent === 'revoke') {
		const tokenId = formData.get('tokenId')
		if (typeof tokenId === 'string') {
			// Scoped by user so another user's token can't be revoked
			await prisma.apiToken.deleteMany({ where: { id: tokenId, userId } })
		}
		return { status: 'revoked' } as const
	}

	throw new Response('Invalid intent', { status: 400 })
}

export default function ApiTokens({ loaderData }: Route.ComponentProps) {
	const actionData = useActionData<typeof action>()
	const navigation = useNavigation()
	const creating =
		navigation.state !== 'idle' &&
		navigation.formData?.get('intent') === 'create'

	return (
		<div className="flex flex-col gap-8">
			<div className="flex flex-col gap-2">
				<h1 className="text-h3">API tokens</h1>
				<p className="text-muted-foreground">
					A token lets an AI agent read and change your panels, breakers and
					fixtures through Breaker Buddy’s MCP server. Anyone with a token can
					do anything you can to that data, so keep it secret and revoke any you
					no longer use.
				</p>
			</div>

			{actionData?.status === 'created' ? (
				<NewToken
					name={actionData.name}
					token={actionData.token}
					mcpUrl={loaderData.mcpUrl}
				/>
			) : null}

			<Form method="POST" className="flex flex-col gap-2 sm:flex-row sm:gap-4">
				<Field
					className="flex-1"
					labelProps={{ children: 'Token name' }}
					inputProps={{
						name: 'name',
						placeholder: 'e.g. Claude Code on my laptop',
						maxLength: TOKEN_NAME_MAX,
						required: true,
						autoComplete: 'off',
					}}
					errors={actionData?.status === 'error' ? actionData.errors : []}
				/>
				<StatusButton
					type="submit"
					name="intent"
					value="create"
					status={creating ? 'pending' : 'idle'}
					className="sm:mt-6"
				>
					<Icon name="plus">Create token</Icon>
				</StatusButton>
			</Form>

			{loaderData.tokens.length ? (
				<ul className="flex flex-col gap-4" aria-label="API tokens">
					{loaderData.tokens.map((token) => (
						<li
							key={token.id}
							className="border-muted-foreground flex items-center justify-between gap-4 rounded-lg border p-4"
						>
							<div className="flex flex-col gap-1">
								<span className="font-semibold">{token.name}</span>
								<span className="text-muted-foreground text-sm">
									Created {formatDistanceToNow(new Date(token.createdAt))} ago
									{' · '}
									{token.lastUsedAt
										? `Last used ${formatDistanceToNow(new Date(token.lastUsedAt))} ago`
										: 'Never used'}
								</span>
							</div>
							<Form method="POST">
								<input type="hidden" name="tokenId" value={token.id} />
								<Button
									type="submit"
									name="intent"
									value="revoke"
									variant="destructive"
									size="sm"
									aria-label={`Revoke ${token.name}`}
								>
									<Icon name="trash">Revoke</Icon>
								</Button>
							</Form>
						</li>
					))}
				</ul>
			) : (
				<p className="text-muted-foreground text-center">No API tokens yet</p>
			)}
		</div>
	)
}

function NewToken({
	name,
	token,
	mcpUrl,
}: {
	name: string
	token: string
	mcpUrl: string
}) {
	const command = `claude mcp add --transport http breaker-buddy ${mcpUrl} --header "Authorization: Bearer ${token}"`
	return (
		<section
			className="flex flex-col gap-3 rounded-lg border border-green-600 p-4"
			aria-label="New token"
		>
			<p className="font-semibold">
				Copy your new token “{name}” now. You won’t be able to see it again.
			</p>
			<code
				className="bg-muted rounded p-2 text-sm break-all select-all"
				data-testid="new-api-token"
			>
				{token}
			</code>
			<p className="text-sm">
				The MCP server is at <code className="break-all">{mcpUrl}</code>. Send
				the token as <code>Authorization: Bearer &lt;token&gt;</code>. To add it
				to Claude Code, run:
			</p>
			<code className="bg-muted rounded p-2 text-sm break-all select-all">
				{command}
			</code>
		</section>
	)
}
