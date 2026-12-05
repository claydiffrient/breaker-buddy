import { faker } from '@faker-js/faker'
import bcrypt from 'bcryptjs'
import { UniqueEnforcer } from 'enforce-unique'

const uniqueUsernameEnforcer = new UniqueEnforcer()

export function createUser() {
	const firstName = faker.person.firstName()
	const lastName = faker.person.lastName()

	const username = uniqueUsernameEnforcer
		.enforce(() => {
			return (
				faker.string.alphanumeric({ length: 2 }) +
				'_' +
				faker.internet.username({
					firstName: firstName.toLowerCase(),
					lastName: lastName.toLowerCase(),
				})
			)
		})
		.slice(0, 20)
		.toLowerCase()
		.replace(/[^a-z0-9_]/g, '_')
	return {
		username,
		name: `${firstName} ${lastName}`,
		email: `${username}@example.com`,
	}
}

export function createPassword(password: string = faker.internet.password()) {
	return {
		hash: bcrypt.hashSync(password, 10),
	}
}

let noteImages: Array<{ altText: string; objectKey: string }> | undefined
export async function getNoteImages() {
	if (noteImages) return noteImages

	noteImages = await Promise.all([
		{
			altText: 'a nice country house',
			objectKey: 'notes/0.png',
		},
		{
			altText: 'a city scape',
			objectKey: 'notes/1.png',
		},
		{
			altText: 'a sunrise',
			objectKey: 'notes/2.png',
		},
		{
			altText: 'a group of friends',
			objectKey: 'notes/3.png',
		},
		{
			altText: 'friends being inclusive of someone who looks lonely',
			objectKey: 'notes/4.png',
		},
		{
			altText: 'an illustration of a hot air balloon',
			objectKey: 'notes/5.png',
		},
		{
			altText:
				'an office full of laptops and other office equipment that look like it was abandoned in a rush out of the building in an emergency years ago.',
			objectKey: 'notes/6.png',
		},
		{
			altText: 'a rusty lock',
			objectKey: 'notes/7.png',
		},
		{
			altText: 'something very happy in nature',
			objectKey: 'notes/8.png',
		},
		{
			altText: `someone at the end of a cry session who's starting to feel a little better.`,
			objectKey: 'notes/9.png',
		},
	])

	return noteImages
}

let userImages: Array<{ objectKey: string }> | undefined
export async function getUserImages() {
	if (userImages) return userImages

	userImages = await Promise.all(
		Array.from({ length: 10 }, (_, index) => ({
			objectKey: `user/${index}.jpg`,
		})),
	)

	return userImages
}

export function createPanel() {
	return {
		label: faker.lorem.words(2),
		orientation: faker.helpers.arrayElement(['vertical', 'horizontal']),
		rows: faker.helpers.arrayElement([1, 2]),
		breakerCount: faker.helpers.arrayElement([
			2, 4, 6, 8, 10, 12, 16, 20, 24, 30, 40, 42,
		]),
		layout: 'Odd | Even', // Only option for now
		panelAmperage: faker.helpers.arrayElement([100, 125, 150, 200, 225, 400]),
		defaultBreakerSize: faker.helpers.arrayElement([
			15, 20, 25, 30, 40, 50, 60,
		]),
	}
}

export function createBreaker() {
	return {
		position: faker.number.int({ min: 1, max: 42 }),
		amperage: faker.helpers.arrayElement([15, 20, 25, 30, 40, 50, 60]),
		label: faker.helpers.maybe(() => faker.lorem.words(2), {
			probability: 0.7,
		}),
		isOccupied: faker.datatype.boolean(),
	}
}

export function createFixture() {
	return {
		name: faker.helpers.arrayElement([
			'Kitchen outlets',
			'Porch light',
			'Dishwasher',
			'Garage door opener',
			'Bathroom fan',
		]),
	}
}
