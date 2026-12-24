import { faker } from '@faker-js/faker'
import { prisma } from '#app/utils/db.server.ts'
import { createUser, expect, test } from '#tests/playwright-utils.ts'

test('Login rejects a wrong password', async ({ page, insertNewUser }) => {
	const password = faker.internet.password()
	const user = await insertNewUser({ password })

	await page.goto('/login')
	await page.getByRole('textbox', { name: /username/i }).fill(user.username)
	await page.getByLabel(/^password$/i).fill(`${password}-wrong`)
	await page.getByRole('button', { name: /log in/i }).click()

	await expect(page.getByText('Invalid username or password')).toBeVisible()
	await expect(page).toHaveURL('/login')
	expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0)
})

test('Login rejects an unknown username', async ({ page }) => {
	await page.goto('/login')
	await page
		.getByRole('textbox', { name: /username/i })
		.fill(createUser().username)
	await page.getByLabel(/^password$/i).fill(faker.internet.password())
	await page.getByRole('button', { name: /log in/i }).click()

	await expect(page.getByText('Invalid username or password')).toBeVisible()
	await expect(page).toHaveURL('/login')
})

test('Signed-out users are sent to login and returned to the page they wanted', async ({
	page,
	insertNewUser,
}) => {
	const password = faker.internet.password()
	const user = await insertNewUser({ password })
	const panelsPath = `/users/${user.username}/panels`

	await page.goto(panelsPath)
	await expect(page).toHaveURL(
		`/login?${new URLSearchParams({ redirectTo: panelsPath })}`,
	)

	await page.getByRole('textbox', { name: /username/i }).fill(user.username)
	await page.getByLabel(/^password$/i).fill(password)
	await page.getByRole('button', { name: /log in/i }).click()

	await expect(page).toHaveURL(panelsPath)
	await expect(page.getByRole('heading', { name: 'Panels' })).toBeVisible()
})

test('The home page opens your panels once you are signed in', async ({
	page,
	login,
}) => {
	await page.goto('/')
	await expect(
		page.getByRole('link', { name: 'Create an account' }),
	).toBeVisible()

	const user = await login()
	await page.goto('/')
	await expect(page).toHaveURL(`/users/${user.username}/panels`)

	// The header reaches the other lists too
	await page
		.getByRole('navigation', { name: 'Main' })
		.getByRole('link', { name: 'Fixtures' })
		.click()
	await expect(page).toHaveURL(`/users/${user.username}/fixtures`)
})

test('Users can log out', async ({ page, login }) => {
	const user = await login()
	await page.goto('/')

	await page.getByRole('link', { name: user.name! }).click()
	await page.getByRole('menuitem', { name: /logout/i }).click()

	await expect(page).toHaveURL('/')
	await expect(page.getByRole('link', { name: /log in/i })).toBeVisible()
	await expect
		.poll(() => prisma.session.count({ where: { userId: user.id } }))
		.toBe(0)

	// The old session no longer grants access
	await page.goto(`/users/${user.username}/panels`)
	await expect(page).toHaveURL(/\/login\?redirectTo=/)
})

test('Signup rejects an invalid email', async ({ page }) => {
	await page.goto('/signup')
	await page.getByRole('textbox', { name: /email/i }).fill('not-an-email')
	await page.getByRole('button', { name: /submit/i }).click()

	await expect(page.getByText('Email is invalid')).toBeVisible()
	await expect(page).toHaveURL('/signup')
})

test('Signup rejects an email that is already registered', async ({
	page,
	insertNewUser,
}) => {
	const user = await insertNewUser()

	await page.goto('/signup')
	await page.getByRole('textbox', { name: /email/i }).fill(user.email)
	await page.getByRole('button', { name: /submit/i }).click()

	await expect(
		page.getByText('A user already exists with this email'),
	).toBeVisible()
	await expect(page).toHaveURL('/signup')
})
