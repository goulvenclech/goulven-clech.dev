import type { APIContext } from "astro"
import type { Client } from "@libsql/client"
import { getClient } from "$src/db"
import { json } from "$src/apiResponse"
import { cacheAtEdge, CATALOGUE_CACHE_TAG } from "$src/cdnCache"
import {
	buildSelectQuery,
	parseReviewQuery,
	REVIEW_QUERY_PARAMS,
} from "$src/catalogue/reviewQueries"
import { isSignedIn } from "$src/catalogue/signIn"
import { sourceResolvers } from "$src/catalogue/sources/resolvers"
import type { Review } from "$src/catalogue/apiTypes"

/**
 * Raw row as stored in the database. The query selects every column, so a row
 * can carry more than this declares.
 */
interface DbReviewRow extends Omit<Review, "emotions"> {
	emotions: string // JSON‑encoded array of emotion IDs
}

/**
 * Projected field by field rather than spread, so widening the table can't
 * silently widen the API response.
 */
const mapRow = (row: DbReviewRow): Review => ({
	id: row.id,
	source: row.source,
	source_id: row.source_id,
	source_name: row.source_name,
	source_link: row.source_link,
	source_img: row.source_img,
	rating: row.rating,
	emotions: JSON.parse(row.emotions ?? "[]") as number[],
	comment: row.comment,
	inserted_at: row.inserted_at,
	meta: row.meta,
})

export const prerender = false // API routes should not be pre-rendered

/**
 * Retrieves reviews with optional filters.
 */
export async function GET(
	context: APIContext,
	client: Client = getClient(),
): Promise<Response> {
	try {
		const { filters, limit, offset } = parseReviewQuery(context.url, 5)

		const { sql, args } = buildSelectQuery({
			...filters,
			limit: limit + 1, // Get one extra row to check for "hasMore"
			offset,
		})

		const res = await client.execute({ sql, args })
		const rows = res.rows as unknown as DbReviewRow[]

		const hasMore = rows.length > limit
		const reviews = rows.slice(0, limit).map(mapRow)

		return json(
			{ reviews, hasMore },
			200,
			60,
			cacheAtEdge(context, {
				tags: [CATALOGUE_CACHE_TAG],
				params: REVIEW_QUERY_PARAMS,
			}),
		)
	} catch (err) {
		console.error("GET /reviews failed:", err)
		return json({ error: "Failed to fetch reviews" }, 500)
	}
}

/**
 * Inserts a new review.
 */
export async function POST(
	context: APIContext,
	client: Client = getClient(),
): Promise<Response> {
	// Subdomains can send the sign-in cookie, but JSON takes a CORS preflight,
	// which this route never grants.
	const contentType = context.request.headers.get("Content-Type")
	if (!contentType?.startsWith("application/json"))
		return json({ error: "Unsupported Media Type" }, 415)

	// Parsed outside the main try so a malformed body is a 400, not a 500.
	let body
	try {
		body = await context.request.json()
	} catch (err) {
		// Warn, not error: any anonymous caller can trigger this before auth.
		console.warn("POST /reviews could not read the body:", err)
		return json({ error: "Bad Request" }, 400)
	}

	try {
		if (!isSignedIn(context.cookies))
			return json({ error: "Unauthorized" }, 401)

		// `null` is valid JSON and has no field to read, hence the fallback.
		const {
			date,
			source,
			source_id: rawSourceId,
			rating,
			emotions,
			comment = "",
		}: {
			date?: string
			source: string
			source_id: string
			rating: number
			emotions: number[]
			comment?: string
		} = body ?? {}

		// Trim so a stray space can't reach the DB; the to-do page matches on this id.
		const source_id = typeof rawSourceId === "string" ? rawSourceId.trim() : ""

		const isValid =
			typeof source === "string" &&
			source_id &&
			Number.isInteger(rating) &&
			rating >= 1 &&
			rating <= 6 &&
			Array.isArray(emotions) &&
			emotions.length > 0 &&
			emotions.length <= 3 &&
			emotions.every(Number.isInteger) &&
			typeof comment === "string" &&
			(!date || !Number.isNaN(Date.parse(date)))

		if (!isValid) return json({ error: "Bad Request" }, 400)

		// Own keys only: `constructor` is a function on every object.
		const resolver = Object.hasOwn(sourceResolvers, source)
			? sourceResolvers[source]
			: undefined
		if (!resolver) return json({ error: "Unsupported source" }, 400)

		const resolved = await resolver(source_id)
		if (!resolved) return json({ error: "Not found" }, 404)

		await client.execute({
			sql: `INSERT INTO reviews
            (source, source_id, source_name, source_link, source_img,
             rating, emotions, comment, meta, inserted_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			args: [
				source,
				source_id,
				resolved.source_name,
				resolved.source_link,
				resolved.source_img,
				rating,
				JSON.stringify(emotions),
				comment,
				resolved.meta,
				date ? new Date(date).toISOString() : new Date().toISOString(),
			],
		})

		// The row is in: a failed purge only delays the cache by its max-age.
		try {
			await context.cache.invalidate({ tags: [CATALOGUE_CACHE_TAG] })
		} catch (err) {
			console.error("POST /reviews could not purge the CDN cache:", err)
		}

		return json({ ok: true }, 201)
	} catch (err) {
		console.error("POST /reviews failed:", err)
		return json({ error: "Server error" }, 500)
	}
}
