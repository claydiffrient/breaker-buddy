import { useState } from 'react'
import { useFetcher } from 'react-router'
import { NOTES_MAX, type FormResult } from '#app/utils/panel-validation.ts'
import { ErrorList } from './forms.tsx'
import { StatusButton } from './ui/status-button.tsx'
import { Textarea } from './ui/textarea.tsx'

/** The panel's own notes, edited in place on its page. */
export function PanelNotes({
	action,
	notes,
}: {
	action: string
	notes: string
}) {
	const fetcher = useFetcher<FormResult>()
	const [dirty, setDirty] = useState(false)
	const idle = fetcher.state === 'idle'
	const errors =
		idle && fetcher.data?.status === 'error'
			? [...fetcher.data.formErrors, ...(fetcher.data.fieldErrors.notes ?? [])]
			: []

	return (
		<fetcher.Form
			method="post"
			action={action}
			onChange={() => setDirty(true)}
			onSubmit={() => setDirty(false)}
		>
			<input type="hidden" name="intent" value="update-panel-notes" />
			<label htmlFor="panel-notes" className="mb-2 block text-lg font-semibold">
				Panel notes
			</label>
			<Textarea
				id="panel-notes"
				name="notes"
				rows={4}
				defaultValue={notes}
				maxLength={NOTES_MAX}
				placeholder="e.g., Main shutoff is outside by the meter"
				aria-invalid={errors.length > 0 || undefined}
				aria-describedby={errors.length > 0 ? 'panel-notes-error' : undefined}
			/>
			<ErrorList id="panel-notes-error" errors={errors} />
			<div className="mt-2 flex items-center gap-3">
				<StatusButton
					type="submit"
					variant="outline"
					size="sm"
					status={idle ? 'idle' : 'pending'}
					disabled={!idle}
				>
					Save notes
				</StatusButton>
				<p role="status" className="text-muted-foreground text-sm">
					{idle && !dirty && fetcher.data?.status === 'success' ? 'Saved' : ''}
				</p>
			</div>
		</fetcher.Form>
	)
}
