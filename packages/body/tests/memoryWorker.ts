import { createClient } from "@libsql/client"
import { handleRequest, type SyncBackend } from "@goulven-clech/sync-api"
import { backend } from "$src/server/backend"

/**
 * Body's own API on an in-memory database, with the `fetch` a client's test can
 * stub in.
 */
export function memoryWorker(overrides?: Partial<SyncBackend>) {
	const db = createClient({ url: ":memory:" })
	const memory: SyncBackend = { ...backend, connect: () => db, ...overrides }
	const requests: Promise<Response>[] = []
	return {
		db,
		backend: memory,
		/** Every request so far, for `settle` to wait on. */
		requests,
		/** The client names no origin: the site and its API share one. */
		fetch: (input: string, init?: RequestInit): Promise<Response> => {
			const response = handleRequest(
				new Request(new URL(input, "https://body.example"), init),
				memory,
			)
			requests.push(response)
			return response
		},
	}
}

export async function storeEntries(
	{ db }: ReturnType<typeof memoryWorker>,
	entries: readonly { id: string }[],
): Promise<void> {
	await db.batch([
		"CREATE TABLE IF NOT EXISTS body_log (id TEXT PRIMARY KEY, entry TEXT NOT NULL)",
		...entries.map((entry) => ({
			sql: "INSERT INTO body_log (id, entry) VALUES (?, ?)",
			args: [entry.id, JSON.stringify(entry)],
		})),
	])
}
