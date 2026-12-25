import type { Client } from "@libsql/client/web"
import { bearerToken, deriveSyncToken, safeEqual } from "./auth"
import { clientKey } from "./clientKey"
import {
	LOG_PAGE,
	MAX_PUSH_BYTES,
	createLog,
	parseIncomingEntries,
	parseSince,
} from "./log"

/** What each app sets for itself. */
export interface SyncBackend {
	/** Keeps the token of one app from opening another. */
	tokenPurpose: string
	table: string
	/** Pushes always need the token. */
	publicReads: boolean
	password: string
	/** Rotating it signs every device out of this app alone. */
	secret: string
	passwordRateLimit: {
		limit(options: { key: string }): Promise<{ success: boolean }>
	}
	connect: () => Client
}

type Handler = (request: Request, backend: SyncBackend) => Promise<Response>

const MAX_AUTH_BYTES = 1024

const ROUTES = new Map<string, Map<string, Handler>>([
	["/api/auth", new Map([["POST", issueToken]])],
	[
		"/api/log",
		new Map([
			["GET", pullEntries],
			["POST", pushEntries],
		]),
	],
])

export async function handleRequest(
	request: Request,
	backend: SyncBackend,
): Promise<Response> {
	const response = await route(request, backend)
	response.headers.set("Cache-Control", "no-store")
	return response
}

async function route(
	request: Request,
	backend: SyncBackend,
): Promise<Response> {
	const { pathname } = new URL(request.url)
	const methods = ROUTES.get(pathname)
	if (!methods) return failure(404, "Not Found")

	const handler = methods.get(request.method)
	if (!handler) {
		const response = failure(405, "Method Not Allowed")
		response.headers.set("Allow", [...methods.keys()].join(", "))
		return response
	}

	try {
		return await handler(request, backend)
	} catch (err) {
		// The message alone: the error object can carry the request it failed on.
		console.error(
			`${request.method} ${pathname} failed:`,
			err instanceof Error ? err.message : "unknown error",
		)
		return failure(500, "Server error")
	}
}

async function issueToken(
	request: Request,
	backend: SyncBackend,
): Promise<Response> {
	const { success } = await backend.passwordRateLimit.limit({
		key: clientKey(request),
	})
	if (!success) return failure(429, "Too Many Requests")

	const body = await readJson(request, MAX_AUTH_BYTES)
	const password = (body as { password?: unknown } | null)?.password
	if (typeof password !== "string") return failure(400, "Bad Request")

	if (!(await safeEqual(password, required(backend, "password"))))
		return failure(401, "Unauthorized")
	return Response.json({ token: await expectedToken(backend) })
}

async function pullEntries(
	request: Request,
	backend: SyncBackend,
): Promise<Response> {
	if (!backend.publicReads && !(await isAuthorized(request, backend)))
		return failure(401, "Unauthorized")

	const since = parseSince(new URL(request.url).searchParams.get("since"))
	if (since === null) return failure(400, "Bad Request")

	const { connect, table } = backend
	const [, page, newest, atCursor] = await connect().batch([
		createLog(table),
		{
			sql: `SELECT rowid, entry FROM ${table} WHERE rowid > ? ORDER BY rowid LIMIT ?`,
			args: [since, LOG_PAGE],
		},
		`SELECT COALESCE(MAX(rowid), 0) AS max FROM ${table}`,
		// Another entry at the client's cursor, or none, means that this log is
		// not the one it pulled: it was emptied or restored since.
		{ sql: `SELECT id FROM ${table} WHERE rowid = ?`, args: [since] },
	])
	return Response.json({
		entries: page.rows.map((row) => JSON.parse(String(row.entry)) as unknown),
		cursor: Number(page.rows.at(-1)?.rowid ?? since),
		max: Number(newest.rows[0].max),
		anchor: atCursor.rows.at(0)?.id ?? null,
	})
}

/** The whole log, for a page that the server renders. */
export async function readEntries({
	connect,
	table,
}: SyncBackend): Promise<unknown[]> {
	const [, log] = await connect().batch([
		createLog(table),
		`SELECT entry FROM ${table} ORDER BY rowid`,
	])
	return log.rows.map((row) => JSON.parse(String(row.entry)) as unknown)
}

async function pushEntries(
	request: Request,
	backend: SyncBackend,
): Promise<Response> {
	if (!(await isAuthorized(request, backend)))
		return failure(401, "Unauthorized")

	const entries = parseIncomingEntries(await readJson(request, MAX_PUSH_BYTES))
	if (!entries) return failure(400, "Bad Request")

	const { connect, table } = backend
	const [, ...inserts] = await connect().batch(
		[
			createLog(table),
			...entries.map(({ id, json }) => ({
				sql: `INSERT OR IGNORE INTO ${table} (id, entry) VALUES (?, ?)`,
				args: [id, json],
			})),
		],
		"write",
	)
	const inserted = inserts.reduce((total, r) => total + r.rowsAffected, 0)
	return Response.json({ inserted }, { status: 201 })
}

async function isAuthorized(
	request: Request,
	backend: SyncBackend,
): Promise<boolean> {
	const token = bearerToken(request)
	return token !== null && safeEqual(token, await expectedToken(backend))
}

function expectedToken(backend: SyncBackend): Promise<string> {
	return deriveSyncToken(
		backend.tokenPurpose,
		required(backend, "secret"),
		required(backend, "password"),
	)
}

/** An unset secret must not match an empty password. */
function required(backend: SyncBackend, name: "password" | "secret"): string {
	if (!backend[name]) throw new Error(`The ${name} is not configured`)
	return backend[name]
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
