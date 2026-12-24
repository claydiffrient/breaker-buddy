import { readFile } from 'node:fs/promises'
import { invariant } from '@epic-web/invariant'
import { faker } from '@faker-js/faker'
import { verifyUserPassword } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { readEmail } from '#tests/mocks/utils.ts'
import {
	createPanel,
	createUser,
	expect,
	test,
	waitFor,
} from '#tests/playwright-utils.ts'

const CODE_REGEX = /Here's your verification code: (?<code>[\d\w]+)/

test('Users can update their basic info', async ({ page, login }) => {
	const user = await login()
	await page.goto('/settings/profile')

	const newUserData = createUser()

	await page.getByRole('textbox', { name: /^name/i }).fill(newUserData.name)
	await page
		.getByRole('textbox', { name: /^username/i })
		.fill(newUserData.username)

	await page.getByRole('button', { name: /^save/i }).click()

	await expect
		.poll(() =>
			prisma.user.findUnique({
				where: { id: user.id },
				select: { name: true, username: true },
			}),
		)
		.toEqual({ name: newUserData.name, username: newUserData.username })
	await expect(page.getByRole('link', { name: newUserData.name })).toBeVisible()
})

test('Profile updates are validated', async ({
	page,
	login,
	insertNewUser,
}) => {
	const user = await login()
	const otherUser = await insertNewUser()
	await page.goto('/settings/profile')

	const username = page.getByRole('textbox', { name: /^username/i })
	const save = page.getByRole('button', { name: /^save/i })

	await username.fill('ab')
	await save.click()
	await expect(page.getByText('Username is too short')).toBeVisible()

	await username.fill('no spaces!')
	await save.click()
	await expect(
		page.getByText(
			'Username can only include letters, numbers, and underscores',
		),
	).toBeVisible()

	await username.fill(otherUser.username)
	await save.click()
	await expect(
		page.getByText('A user already exists with this username'),
	).toBeVisible()

	expect(
		await prisma.user.findUnique({
			where: { id: user.id },
			select: { username: true },
		}),
	).toEqual({ username: user.username })
})

test('Users can update their password', async ({ page, login }) => {
	const oldPassword = faker.internet.password()
	const newPassword = faker.internet.password()
	const user = await login({ password: oldPassword })
	await page.goto('/settings/profile')

	await page.getByRole('link', { name: /change password/i }).click()

	await page
		.getByRole('textbox', { name: /^current password/i })
		.fill(oldPassword)
	await page.getByRole('textbox', { name: /^new password/i }).fill(newPassword)
	await page
		.getByRole('textbox', { name: /^confirm new password/i })
		.fill(newPassword)

	await page.getByRole('button', { name: /^change password/i }).click()

	await expect(page).toHaveURL(`/settings/profile`)

	const { username } = user
	expect(
		await verifyUserPassword({ username }, oldPassword),
		'Old password still works',
	).toBeNull()
	expect(
		await verifyUserPassword({ username }, newPassword),
		'New password does not work',
	).toEqual({ id: user.id })
})

test('Users can update their profile photo', async ({ page, login }) => {
	const user = await login()
	await page.goto('/settings/profile')

	const beforeSrc = await page
		.getByRole('main')
		.getByRole('img', { name: user.name ?? user.username })
		.getAttribute('src')

	await page.getByRole('link', { name: /change profile photo/i }).click()

	await expect(page).toHaveURL(`/settings/profile/photo`)

	await page
		.getByRole('button', { name: 'Change', exact: true })
		.setInputFiles('./tests/fixtures/images/user/kody.png')

	await page.getByRole('button', { name: /save/i }).click()

	await expect(
		page,
		'Was not redirected after saving the profile photo',
	).toHaveURL(`/settings/profile`)

	const afterSrc = await page
		.getByRole('main')
		.getByRole('img', { name: user.name ?? user.username })
		.getAttribute('src')

	// not sure how to get the before/after src with getAttribute inline
	// eslint-disable-next-line playwright/prefer-web-first-assertions
	expect(beforeSrc).not.toEqual(afterSrc)
})

test('Users can change their email address', async ({ page, login }) => {
	const preUpdateUser = await login()
	const newEmailAddress = faker.internet.email().toLowerCase()
	expect(preUpdateUser.email).not.toEqual(newEmailAddress)
	await page.goto('/settings/profile')
	await page.getByRole('link', { name: /change email/i }).click()
	await page.getByRole('textbox', { name: /new email/i }).fill(newEmailAddress)
	await page.getByRole('button', { name: /send confirmation/i }).click()
	await expect(page.getByText(/check your email/i)).toBeVisible()
	const email = await waitFor(() => readEmail(newEmailAddress), {
		errorMessage: 'Confirmation email was not sent',
	})
	invariant(email, 'Email was not sent')
	const codeMatch = email.text.match(CODE_REGEX)
	const code = codeMatch?.groups?.code
	invariant(code, 'Onboarding code not found')
	await page.getByRole('textbox', { name: /code/i }).fill(code)
	await page.getByRole('button', { name: /submit/i }).click()
	await expect(page.getByText(/email changed/i)).toBeVisible()

	const updatedUser = await prisma.user.findUnique({
		where: { id: preUpdateUser.id },
		select: { email: true },
	})
	invariant(updatedUser, 'Updated user not found')
	expect(updatedUser.email).toBe(newEmailAddress)
	const noticeEmail = await waitFor(() => readEmail(preUpdateUser.email), {
		errorMessage: 'Notice email was not sent',
	})
	expect(noticeEmail.subject).toBe('Your Breaker Buddy email has been changed')
})

test('Downloaded data includes panels, breakers and fixtures', async ({
	page,
	login,
}) => {
	const user = await login()
	await prisma.panel.create({
		data: {
			...createPanel(),
			label: 'Main Panel',
			ownerId: user.id,
			breakers: {
				create: {
					position: 1,
					amperage: 20,
					label: 'Kitchen',
					fixtures: { create: { name: 'Fridge' } },
				},
			},
		},
	})

	await page.goto('/settings/profile')
	const downloading = page.waitForEvent('download')
	await page.getByRole('link', { name: /download your data/i }).click()
	const download = await downloading
	expect(download.suggestedFilename()).toBe('breaker-buddy-data.json')

	const { user: exported }: any = JSON.parse(
		await readFile(await download.path(), 'utf8'),
	)
	expect(exported.panels).toMatchObject([
		{
			label: 'Main Panel',
			breakers: [{ label: 'Kitchen', fixtures: [{ name: 'Fridge' }] }],
		},
	])
	expect(exported.password).toBeUndefined()
})

test('The user list shows and searches users', async ({ page, login }) => {
	const user = await login()
	await page.goto('/users')
	await expect(
		page.getByRole('heading', { name: 'Breaker Buddy Users' }),
	).toBeVisible()

	await page.goto(`/users?search=${user.username}`)
	await expect(
		page.getByRole('main').getByRole('link', { name: user.username }),
	).toBeVisible()

	await page.goto('/users?search=no-such-user-here')
	await expect(page.getByText('No users found')).toBeVisible()
})
