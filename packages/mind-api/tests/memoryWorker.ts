import { createClient } from "@libsql/client"
import { handleRequest } from "@goulven-clech/sync-api"
import { mindBackend, type Env } from "../src/backend"

/** A Worker's bindings that reach nothing outside the test. */
const testEnv: Env = {
	CATALOGUE_PASSWORD: "correct horse",
	MIND_SYNC_SECRET: "sync-secret",
	TURSO_URL: "unused",
	TURSO_TOKEN: "unused",
	AUTH_RATE_LIMIT: { limit: async () => ({ success: true }) },
}

/**
 * The Worker's own handler on an in-memory database, as a `fetch` a client's
 * tests can stub in.
 */
export function memoryWorker() {
	const db = createClient({ url: ":memory:" })
	// A copy, since a test may change the password of its own Worker.
	const env = { ...testEnv }
	return {
		db,
		env,
		/** The client names no origin: the site and its API share one. */
		fetch: (input: string, init?: RequestInit): Promise<Response> =>
			handleRequest(new Request(new URL(input, "https://mind.example"), init), {
				...mindBackend(env),
				connect: () => db,
			}),
	}
}
