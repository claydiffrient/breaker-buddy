import { useFetcher } from 'react-router'
import { checkPanelDelete } from '#app/utils/breaker-rules.ts'
import { type FormResult } from '#app/utils/panel-validation.ts'
import { ErrorList } from './forms.tsx'
import { Button } from './ui/button.tsx'
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from './ui/dialog.tsx'
import { StatusButton } from './ui/status-button.tsx'

/**
 * Confirms deleting a panel. A panel can only be deleted once it has no
 * breakers and no feeder supplies it; the dialog says why when it can't.
 */
export function DeletePanelDialog({
	panel,
	trigger,
}: {
	panel: {
		label: string
		location: string
		breakerCount: number
		fixtureCount: number
		photoCount: number
		fedBy: { panelLabel: string } | null
	}
	trigger: React.ReactNode
}) {
	const fetcher = useFetcher<FormResult>()
	const blocked = checkPanelDelete({
		breakerCount: panel.breakerCount,
		fedByFeeder: !!panel.fedBy,
	})
	const serverErrors =
		fetcher.data?.status === 'error' ? fetcher.data.formErrors : []

	return (
		<Dialog>
			<DialogTrigger asChild>{trigger}</DialogTrigger>
			<DialogContent className="sm:max-w-[420px]">
				<DialogHeader>
					<DialogTitle>Delete Panel</DialogTitle>
					<DialogDescription>
						{blocked
							? 'This panel can’t be deleted yet.'
							: 'This can’t be undone.'}
					</DialogDescription>
				</DialogHeader>
				<div className="bg-muted rounded p-3 text-sm">
					<p className="font-medium">{panel.label}</p>
					{panel.location ? (
						<p className="text-muted-foreground">{panel.location}</p>
					) : null}
					<p className="text-muted-foreground">
						{panel.breakerCount} breaker{panel.breakerCount === 1 ? '' : 's'},{' '}
						{panel.fixtureCount} fixture{panel.fixtureCount === 1 ? '' : 's'}
						{panel.photoCount > 0
							? `, ${panel.photoCount} panel photo${panel.photoCount === 1 ? '' : 's'}`
							: ''}
						{panel.fedBy ? ` · fed from ${panel.fedBy.panelLabel}` : ''}
					</p>
				</div>
				<ErrorList errors={[...(blocked ? [blocked] : []), ...serverErrors]} />
				<fetcher.Form method="post">
					<DialogFooter className="gap-2">
						<DialogClose asChild>
							<Button type="button" variant="outline">
								Cancel
							</Button>
						</DialogClose>
						<StatusButton
							type="submit"
							name="intent"
							value="delete-panel"
							variant="destructive"
							status={fetcher.state === 'idle' ? 'idle' : 'pending'}
							disabled={!!blocked || fetcher.state !== 'idle'}
						>
							Delete Panel
						</StatusButton>
					</DialogFooter>
				</fetcher.Form>
			</DialogContent>
		</Dialog>
	)
}
