import type { Client } from "@libsql/client/web"
import { bearerToken, deriveSyncToken, safeEqual } from "./auth"
import { clientKey } from "./clientKey"
import { corsHeaders, preflight } from "./cors"
import {
	CREATE_LOG,
	LOG_PAGE,
	MAX_PUSH_BYTES,
	parseIncomingEntries,
	parseSince,
} from "./log"

export interface Env {
	/** Shared with Body and the catalogue. */
	CATALOGUE_PASSWORD: string
	MIND_SYNC_SECRET: string
	TURSO_URL: string
	TURSO_TOKEN: string
	AUTH_RATE_LIMIT: {
		limit(options: { key: string }): Promise<{ success: boolean }>
	}
}

type Connect = (env: Env) => Client
type Handler = (
	request: Request,
	env: Env,
	connect: Connect,
) => Promise<Response>

const MAX_AUTH_BYTES = 1024

const ROUTES = new Map<string, Map<string, Handler>>([
	["/auth", new Map([["POST", issueToken]])],
	[
		"/log",
		new Map([
			["GET", pullEntries],
			["POST", pushEntries],
		]),
	],
])

export async function handleRequest(
	request: Request,
	env: Env,
	connect: Connect,
): Promise<Response> {
	const response = await route(request, env, connect)
	response.headers.set("Cache-Control", "no-store")
	// On errors too: without these the browser hides the status from the client.
	for (const [name, value] of Object.entries(corsHeaders(request)))
		response.headers.set(name, value)
	return response
}

async function route(
	request: Request,
	env: Env,
	connect: Connect,
): Promise<Response> {
	const { pathname } = new URL(request.url)
	const methods = ROUTES.get(pathname)
	if (!methods) return failure(404, "Not Found")

	const allowedMethods = [...methods.keys(), "OPTIONS"].join(", ")
	if (request.method === "OPTIONS") return preflight(request, allowedMethods)

	const handler = methods.get(request.method)
	if (!handler) {
		const response = failure(405, "Method Not Allowed")
		response.headers.set("Allow", allowedMethods)
		return response
	}

	try {
		return await handler(request, env, connect)
	} catch (err) {
		// The message alone: the error object can carry the request it failed on.
		console.error(
			`${request.method} ${pathname} failed:`,
			err instanceof Error ? err.message : "unknown error",
		)
		return failure(500, "Server error")
	}
}

async function issueToken(request: Request, env: Env): Promise<Response> {
	const { success } = await env.AUTH_RATE_LIMIT.limit({
		key: clientKey(request),
	})
	if (!success) return failure(429, "Too Many Requests")

	const body = await readJson(request, MAX_AUTH_BYTES)
	const password = (body as { password?: unknown } | null)?.password
	if (typeof password !== "string") return failure(400, "Bad Request")

	if (!(await safeEqual(password, required(env, "CATALOGUE_PASSWORD"))))
		return failure(401, "Unauthorized")
	return Response.json({ token: await expectedToken(env) })
}

async function pullEntries(
	request: Request,
	env: Env,
	connect: Connect,
): Promise<Response> {
	if (!(await isAuthorized(request, env))) return failure(401, "Unauthorized")

	const since = parseSince(new URL(request.url).searchParams.get("since"))
	if (since === null) return failure(400, "Bad Request")

	const [, page, newest, atCursor] = await connect(env).batch([
		CREATE_LOG,
		{
			sql: "SELECT rowid, entry FROM mind_log WHERE rowid > ? ORDER BY rowid LIMIT ?",
			args: [since, LOG_PAGE],
		},
		"SELECT COALESCE(MAX(rowid), 0) AS max FROM mind_log",
		// Another entry at the client's cursor, or none, means that this log is
		// not the one it pulled: it was emptied or restored since.
		{ sql: "SELECT id FROM mind_log WHERE rowid = ?", args: [since] },
	])
	return Response.json({
		entries: page.rows.map((row) => JSON.parse(String(row.entry)) as unknown),
		cursor: Number(page.rows.at(-1)?.rowid ?? since),
		max: Number(newest.rows[0].max),
		anchor: atCursor.rows.at(0)?.id ?? null,
	})
}

async function pushEntries(
	request: Request,
	env: Env,
	connect: Connect,
): Promise<Response> {
	if (!(await isAuthorized(request, env))) return failure(401, "Unauthorized")

	const entries = parseIncomingEntries(await readJson(request, MAX_PUSH_BYTES))
	if (!entries) return failure(400, "Bad Request")

	const [, ...inserts] = await connect(env).batch(
		[
			CREATE_LOG,
			...entries.map(({ id, json }) => ({
				sql: "INSERT OR IGNORE INTO mind_log (id, entry) VALUES (?, ?)",
				args: [id, json],
			})),
		],
		"write",
	)
	const inserted = inserts.reduce((total, r) => total + r.rowsAffected, 0)
	return Response.json({ inserted }, { status: 201 })
}

async function isAuthorized(request: Request, env: Env): Promise<boolean> {
	const token = bearerToken(request)
	return token !== null && safeEqual(token, await expectedToken(env))
}

function expectedToken(env: Env): Promise<string> {
	return deriveSyncToken(
		required(env, "MIND_SYNC_SECRET"),
		required(env, "CATALOGUE_PASSWORD"),
	)
}

/** An unset secret must not match an empty password. */
function required(
	env: Env,
	name: "CATALOGUE_PASSWORD" | "MIND_SYNC_SECRET",
): string {
	if (!env[name]) throw new Error(`${name} is not configured`)
	return env[name]
}

/** The parse error is dropped: V8 quotes the body, password included, in it. */
async function readJson(request: Request, maxBytes: number): Promise<unknown> {
	if (!request.body) return null
	const decoder = new TextDecoder()
	let text = ""
	let size = 0
	for await (const chunk of request.body) {
		size += chunk.byteLength
		if (size > maxBytes) return null
		text += decoder.decode(chunk, { stream: true })
	}
	try {
		return JSON.parse(text + decoder.decode())
	} catch {
		return null
	}
}

function failure(status: number, error: string): Response {
	return Response.json({ error }, { status })
}
