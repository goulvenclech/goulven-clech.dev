import type { APIContext } from "astro"
import type { Client } from "@libsql/client"
import { getClient } from "$src/db"
import { json } from "$src/apiResponse"
import {
	BODY_LOG_PAGE,
	CREATE_BODY_LOG,
	corsHeaders,
	preflight,
} from "$src/bodyLog"

export const prerender = false // API routes should not be pre-rendered

/**
 * Pages the log from a rowid cursor. Public by design: the tracker's data is
 * as public as the catalogue's, only writes are gated.
 */
export async function GET(
	{ url, request }: APIContext,
	client: Client = getClient(),
): Promise<Response> {
	const cors = corsHeaders(request)
	try {
		// Digits only: `Number` reads an empty cursor as 0, the whole log.
		const requested = url.searchParams.get("since") ?? "0"
		if (!/^\d+$/.test(requested))
			return json({ error: "Bad Request" }, 400, 0, cors)
		const since = Number(requested)

		// The CREATE rides along so the table self-provisions: this repo has
		// no migration infrastructure to declare it in.
		const [, result, maxResult] = await client.batch([
			CREATE_BODY_LOG,
			{
				sql: "SELECT rowid, entry FROM body_log WHERE rowid > ? ORDER BY rowid LIMIT ?",
				args: [since, BODY_LOG_PAGE],
			},
			// `max` lets a client detect a rebuilt table (rowids restarted
			// below its cursor) and re-pull from scratch.
			"SELECT COALESCE(MAX(rowid), 0) AS max FROM body_log",
		])

		const rows = result.rows as unknown as { rowid: number; entry: string }[]
		const entries = rows.map((row) => JSON.parse(row.entry) as unknown)
		const cursor = rows.length ? Number(rows[rows.length - 1].rowid) : since
		const max = Number((maxResult.rows[0] as unknown as { max: number }).max)
		return json({ entries, cursor, max }, 200, "no-store", cors)
	} catch (err) {
		console.error("GET /api/body/log failed:", err)
		return json({ error: "Failed to fetch log" }, 500, 0, cors)
	}
}

/**
 * Body writes to its own Worker, and this log stays as it was copied there. A
 * page of Body from before the move keeps an entry that gets a 503.
 */
export function POST({ request }: APIContext): Response {
	return json({ error: "Body has moved" }, 503, 0, corsHeaders(request))
}

export function OPTIONS({ request }: APIContext): Response {
	return preflight(request)
}
