import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"

// Netlify restores node_modules between builds but not a root .cache, so a
// cache stored here is what the next build falls back on.
const DEFAULT_CACHE_DIRECTORY = "node_modules/.cache/build-fetch"
const DAY_MS = 24 * 60 * 60 * 1000
const FRESH_FOR_MS = DAY_MS
// Past this, a lasting break fails the build instead of freezing the block on
// old data behind a warning.
const STALE_UP_TO_DAYS = 7
const STALE_UP_TO_MS = STALE_UP_TO_DAYS * DAY_MS
const TIMEOUT_MS = 60_000
const SECRET_PARAM = /([?&])key=[^&#]*(&?)/g

export interface BuildFetchRequest {
	url: string
	service: string
	block: string
	cacheDirectory?: string
}

export interface JsonBuildFetchRequest<T> extends BuildFetchRequest {
	/** Rejects a successful response that lacks what the block renders, so it never replaces a good cached one. */
	isUsable: (data: T) => boolean
}

interface CacheEntry<T> {
	cachedAt: number
	data: T
}

/**
 * Drops secrets from a URL so it can be logged and used as a cache key.
 * Edits the string because `URL.searchParams` would re-encode the whole query.
 */
export function redactUrl(url: string): string {
	return url.replace(SECRET_PARAM, (_match, separator, next) =>
		next ? separator : "",
	)
}

export function fetchJsonWithBuildCache<T>({
	isUsable,
	...request
}: JsonBuildFetchRequest<T>): Promise<T> {
	return fetchWithBuildCache(request, async (response) => {
		const data = (await response.json()) as T
		if (!isUsable(data))
			throw new Error("the response lacks the data the block renders")
		return data
	})
}

/**
 * Throws when the service fails and no recent cached response exists, so the
 * build fails rather than render an empty block. `read` returns what to cache,
 * as JSON, and throws on a response the block can't use.
 */
export async function fetchWithBuildCache<T>(
	{
		url,
		service,
		block,
		cacheDirectory = DEFAULT_CACHE_DIRECTORY,
	}: BuildFetchRequest,
	read: (response: Response) => Promise<T>,
): Promise<T> {
	const displayUrl = redactUrl(url)
	const cacheFile = path.join(
		cacheDirectory,
		`${createHash("sha256").update(displayUrl).digest("hex").slice(0, 32)}.json`,
	)
	// The query can carry request details, so info lines stop at the path.
	const loggedUrl = displayUrl.split("?")[0]
	const cached = await readCacheEntry<T>(cacheFile)
	if (cached && Date.now() - cached.cachedAt < FRESH_FOR_MS) {
		const ageMinutes = Math.round((Date.now() - cached.cachedAt) / 60_000)
		console.info(
			`${service} request from ${block} for ${loggedUrl} served from the build cache, cached ${ageMinutes} min ago.`,
		)
		return cached.data
	}

	try {
		const response = await fetch(url, {
			signal: AbortSignal.timeout(TIMEOUT_MS),
		})
		if (!response.ok)
			throw new Error(
				`HTTP ${response.status} ${response.statusText}`.trimEnd(),
			)
		const data = await read(response)
		await mkdir(cacheDirectory, { recursive: true })
		await writeFile(
			cacheFile,
			JSON.stringify({ cachedAt: Date.now(), data } satisfies CacheEntry<T>),
		)
		console.info(
			`${service} request from ${block} for ${loggedUrl} fetched and cached.`,
		)
		return data
	} catch (error) {
		const failure = `${service} request from ${block} failed for ${displayUrl}: ${describeError(error)}`
		if (!cached)
			throw new Error(`${failure}. No cached response to fall back on.`, {
				cause: error,
			})
		const cachedOn = new Date(cached.cachedAt).toISOString()
		if (Date.now() - cached.cachedAt > STALE_UP_TO_MS)
			throw new Error(
				`${failure}. The response cached on ${cachedOn} is more than ${STALE_UP_TO_DAYS} days old.`,
				{ cause: error },
			)
		console.warn(`${failure}. Using the response cached on ${cachedOn}.`)
		return cached.data
	}
}

async function readCacheEntry<T>(file: string): Promise<CacheEntry<T> | null> {
	try {
		return JSON.parse(await readFile(file, "utf8")) as CacheEntry<T>
	} catch {
		return null
	}
}

// Node's fetch rejects with a bare "fetch failed" and keeps the reason in `cause`.
function describeError(error: unknown): string {
	if (!(error instanceof Error)) return String(error)
	return error.cause instanceof Error
		? `${error.message} (${error.cause.message})`
		: error.message
}
