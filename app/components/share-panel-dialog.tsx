import { useState } from 'react'
import { Link, useFetcher } from 'react-router'
import { useDoubleCheck } from '#app/utils/misc.tsx'
import { type FormResult } from '#app/utils/panel-validation.ts'
import { QrCode } from './qr-code.tsx'
import { Button } from './ui/button.tsx'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from './ui/dialog.tsx'
import { Icon } from './ui/icon.tsx'
import { Input } from './ui/input.tsx'
import { StatusButton } from './ui/status-button.tsx'

/**
 * Turns a panel's public, read-only share link on or off, and shows the link
 * with its QR code for printing.
 */
export function SharePanelDialog({
	panel,
	shareUrl,
	printHref,
	trigger,
}: {
	panel: { id: string; label: string; shareDetails: boolean }
	shareUrl: string | null
	printHref: string
	trigger: React.ReactNode
}) {
	const fetcher = useFetcher<FormResult>()
	const regenerateCheck = useDoubleCheck()
	const disableCheck = useDoubleCheck()
	const [copied, setCopied] = useState(false)
	const pendingIntent =
		fetcher.state === 'idle' ? null : fetcher.formData?.get('intent')
	const detailsShown =
		pendingIntent === 'show-shared-details' ||
		(panel.shareDetails && pendingIntent !== 'hide-shared-details')
	const status = (intent: string) =>
		pendingIntent === intent ? 'pending' : 'idle'

	async function copy() {
		if (!shareUrl) return
		await navigator.clipboard.writeText(shareUrl)
		setCopied(true)
		setTimeout(() => setCopied(false), 2000)
	}

	return (
		<Dialog>
			<DialogTrigger asChild>{trigger}</DialogTrigger>
			<DialogContent className="sm:max-w-[440px]">
				<DialogHeader>
					<DialogTitle>Share {panel.label}</DialogTitle>
					<DialogDescription>
						Anyone with the link can see this panel’s layout, breaker labels and
						fixtures without signing in, plus photos and notes if you turn them
						on. They can’t change anything or see your other panels.
					</DialogDescription>
				</DialogHeader>

				{shareUrl ? (
					<div className="space-y-4">
						<div className="flex justify-center">
							<QrCode
								value={shareUrl}
								title={`QR code for ${panel.label}`}
								className="size-48 rounded"
							/>
						</div>
						<div className="flex gap-2">
							<label className="min-w-0 flex-1">
								<span className="sr-only">Share link</span>
								<Input
									readOnly
									value={shareUrl}
									onFocus={(event) => event.currentTarget.select()}
								/>
							</label>
							<Button type="button" variant="outline" onClick={copy}>
								<Icon name={copied ? 'check' : 'link-2'}>
									{copied ? 'Copied' : 'Copy'}
								</Icon>
							</Button>
						</div>
						<span role="status" className="sr-only">
							{copied ? 'Link copied' : ''}
						</span>
						<div className="flex flex-wrap gap-2">
							<Button asChild size="sm">
								<Link to={printHref}>
									<Icon name="download">Print QR label</Icon>
								</Link>
							</Button>
							<Button asChild size="sm" variant="outline">
								<a href={shareUrl} target="_blank" rel="noreferrer">
									Open shared page
								</a>
							</Button>
						</div>
						<div>
							<label className="flex items-center gap-2 text-sm font-medium">
								<input
									type="checkbox"
									className="accent-primary size-4"
									checked={detailsShown}
									disabled={fetcher.state !== 'idle'}
									onChange={(event) =>
										fetcher.submit(
											{
												intent: event.currentTarget.checked
													? 'show-shared-details'
													: 'hide-shared-details',
											},
											{ method: 'post' },
										)
									}
								/>
								Show photos and notes
							</label>
							<p className="text-muted-foreground mt-1 text-sm">
								Everyone with the link sees this panel’s photos and notes, and
								its breakers’.
							</p>
						</div>
						<fetcher.Form
							method="post"
							className="flex flex-wrap gap-2 border-t pt-4"
						>
							<StatusButton
								{...regenerateCheck.getButtonProps({
									type: 'submit',
									name: 'intent',
									value: 'regenerate-share',
								})}
								size="sm"
								variant="outline"
								status={status('regenerate-share')}
								disabled={fetcher.state !== 'idle'}
							>
								<Icon name="update">
									{regenerateCheck.doubleCheck
										? 'Old links and printed codes will stop working. Sure?'
										: 'New link'}
								</Icon>
							</StatusButton>
							<StatusButton
								{...disableCheck.getButtonProps({
									type: 'submit',
									name: 'intent',
									value: 'disable-share',
								})}
								size="sm"
								variant={disableCheck.doubleCheck ? 'destructive' : 'outline'}
								status={status('disable-share')}
								disabled={fetcher.state !== 'idle'}
							>
								<Icon name="lock-closed">
									{disableCheck.doubleCheck ? 'Sure?' : 'Stop sharing'}
								</Icon>
							</StatusButton>
						</fetcher.Form>
					</div>
				) : (
					<fetcher.Form method="post">
						<StatusButton
							type="submit"
							name="intent"
							value="enable-share"
							status={status('enable-share')}
							disabled={fetcher.state !== 'idle'}
						>
							<Icon name="link-2">Create share link</Icon>
						</StatusButton>
					</fetcher.Form>
				)}
			</DialogContent>
		</Dialog>
	)
}
