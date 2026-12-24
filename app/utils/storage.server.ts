import { createHash, createHmac } from 'crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { type FileUpload } from '@mjackson/form-data-parser'
import { createId } from '@paralleldrive/cuid2'

const STORAGE_ENDPOINT = process.env.AWS_ENDPOINT_URL_S3
const STORAGE_BUCKET = process.env.BUCKET_NAME ?? ''
const STORAGE_ACCESS_KEY = process.env.AWS_ACCESS_KEY_ID ?? ''
const STORAGE_SECRET_KEY = process.env.AWS_SECRET_ACCESS_KEY ?? ''
const STORAGE_REGION = process.env.AWS_REGION ?? ''

/**
 * Without S3 settings, uploads are kept on local disk under UPLOADS_DIR
 * (the Docker image points this at the /data volume).
 */
export const isLocalStorage = !STORAGE_ENDPOINT
const UPLOADS_DIR = path.resolve(process.env.UPLOADS_DIR ?? './data/uploads')

/**
 * Maps an object key to its file under UPLOADS_DIR, or returns null if the
 * key would point outside it.
 */
export function getLocalStoragePath(key: string) {
	const filePath = path.resolve(UPLOADS_DIR, key)
	if (!filePath.startsWith(UPLOADS_DIR + path.sep)) return null
	return filePath
}

function getFileExtension(file: File | FileUpload) {
	const extension = file.name.includes('.') ? file.name.split('.').pop() : ''
	return (extension ?? '').replace(/[^a-z0-9]/gi, '').slice(0, 10)
}

async function uploadToStorage(file: File | FileUpload, key: string) {
	if (isLocalStorage) {
		const filePath = getLocalStoragePath(key)
		if (!filePath) throw new Error(`Invalid object key: ${key}`)
		await fs.mkdir(path.dirname(filePath), { recursive: true })
		await fs.writeFile(filePath, Buffer.from(await file.arrayBuffer()))
		return key
	}

	const { url, headers } = getSignedPutRequestInfo(file, key)

	const uploadResponse = await fetch(url, {
		method: 'PUT',
		headers,
		body: file,
	})

	if (!uploadResponse.ok) {
		const errorMessage = `Failed to upload file to storage. Server responded with ${uploadResponse.status}: ${uploadResponse.statusText}`
		console.error(errorMessage)
		throw new Error(`Failed to upload object: ${key}`)
	}

	return key
}

export async function uploadProfileImage(
	userId: string,
	file: File | FileUpload,
) {
	const fileId = createId()
	const fileExtension = getFileExtension(file)
	const timestamp = Date.now()
	const key = `users/${userId}/profile-images/${timestamp}-${fileId}.${fileExtension}`
	return uploadToStorage(file, key)
}

export async function uploadNoteImage(
	userId: string,
	noteId: string,
	file: File | FileUpload,
) {
	const fileId = createId()
	const fileExtension = getFileExtension(file)
	const timestamp = Date.now()
	const key = `users/${userId}/notes/${noteId}/images/${timestamp}-${fileId}.${fileExtension}`
	return uploadToStorage(file, key)
}

/** Stores a file that isn't a direct upload, such as a resized photo. */
export async function saveToStorage(key: string, file: File) {
	return uploadToStorage(file, key)
}

/** The stored file's bytes, or null if there is no such file. */
export async function readFromStorage(key: string) {
	if (isLocalStorage) {
		const filePath = getLocalStoragePath(key)
		if (!filePath) return null
		try {
			return new Uint8Array(await fs.readFile(filePath))
		} catch (error) {
			if (isFileNotFound(error)) return null
			throw error
		}
	}

	const { url, headers } = getSignedGetRequestInfo(key)
	const response = await fetch(url, { headers })
	if (response.status === 404) return null
	if (!response.ok) throw new Error(`Failed to read object: ${key}`)
	return new Uint8Array(await response.arrayBuffer())
}

/** Deletes a stored file. A file that is already gone is not an error. */
export async function deleteFromStorage(key: string) {
	if (isLocalStorage) {
		const filePath = getLocalStoragePath(key)
		if (!filePath) throw new Error(`Invalid object key: ${key}`)
		await fs.rm(filePath, { force: true })
		return
	}

	const { url, baseHeaders } = getBaseSignedRequestInfo({
		method: 'DELETE',
		key,
	})
	const response = await fetch(url, { method: 'DELETE', headers: baseHeaders })
	if (!response.ok && response.status !== 404) {
		throw new Error(`Failed to delete object: ${key}`)
	}
}

function isFileNotFound(error: unknown) {
	return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

function hmacSha256(key: string | Buffer, message: string) {
	const hmac = createHmac('sha256', key)
	hmac.update(message)
	return hmac.digest()
}

function sha256(message: string) {
	const hash = createHash('sha256')
	hash.update(message)
	return hash.digest('hex')
}

function getSignatureKey(
	key: string,
	dateStamp: string,
	regionName: string,
	serviceName: string,
) {
	const kDate = hmacSha256(`AWS4${key}`, dateStamp)
	const kRegion = hmacSha256(kDate, regionName)
	const kService = hmacSha256(kRegion, serviceName)
	const kSigning = hmacSha256(kService, 'aws4_request')
	return kSigning
}

function getBaseSignedRequestInfo({
	method,
	key,
	contentType,
	uploadDate,
}: {
	method: 'GET' | 'PUT' | 'DELETE'
	key: string
	contentType?: string
	uploadDate?: string
}) {
	const url = `${STORAGE_ENDPOINT}/${STORAGE_BUCKET}/${key}`
	const endpoint = new URL(url)

	// Prepare date strings
	const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '')
	const dateStamp = amzDate.slice(0, 8)

	// Build headers array conditionally
	const headers = [
		...(contentType ? [`content-type:${contentType}`] : []),
		`host:${endpoint.host}`,
		`x-amz-content-sha256:UNSIGNED-PAYLOAD`,
		`x-amz-date:${amzDate}`,
		...(uploadDate ? [`x-amz-meta-upload-date:${uploadDate}`] : []),
	]

	const canonicalHeaders = headers.join('\n') + '\n'
	const signedHeaders = headers.map((h) => h.split(':')[0]).join(';')

	const canonicalRequest = [
		method,
		`/${STORAGE_BUCKET}/${key}`,
		'', // canonicalQueryString
		canonicalHeaders,
		signedHeaders,
		'UNSIGNED-PAYLOAD',
	].join('\n')

	// Prepare string to sign
	const algorithm = 'AWS4-HMAC-SHA256'
	const credentialScope = `${dateStamp}/${STORAGE_REGION}/s3/aws4_request`
	const stringToSign = [
		algorithm,
		amzDate,
		credentialScope,
		sha256(canonicalRequest),
	].join('\n')

	// Calculate signature
	const signingKey = getSignatureKey(
		STORAGE_SECRET_KEY,
		dateStamp,
		STORAGE_REGION,
		's3',
	)
	const signature = createHmac('sha256', signingKey)
		.update(stringToSign)
		.digest('hex')

	const baseHeaders = {
		'X-Amz-Date': amzDate,
		'X-Amz-Content-SHA256': 'UNSIGNED-PAYLOAD',
		Authorization: [
			`${algorithm} Credential=${STORAGE_ACCESS_KEY}/${credentialScope}`,
			`SignedHeaders=${signedHeaders}`,
			`Signature=${signature}`,
		].join(', '),
	}

	return { url, baseHeaders }
}

function getSignedPutRequestInfo(file: File | FileUpload, key: string) {
	const uploadDate = new Date().toISOString()
	const { url, baseHeaders } = getBaseSignedRequestInfo({
		method: 'PUT',
		key,
		contentType: file.type,
		uploadDate,
	})

	return {
		url,
		headers: {
			...baseHeaders,
			'Content-Type': file.type,
			'X-Amz-Meta-Upload-Date': uploadDate,
		},
	}
}

export function getSignedGetRequestInfo(key: string) {
	const { url, baseHeaders } = getBaseSignedRequestInfo({
		method: 'GET',
		key,
	})

	return {
		url,
		headers: baseHeaders,
	}
}
