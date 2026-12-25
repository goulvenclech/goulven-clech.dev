import { createClient, type Client } from "@libsql/client/web"

export function connectToTurso(env: {
	TURSO_URL: string
	TURSO_TOKEN: string
}): Client {
	try {
		return createClient({ url: env.TURSO_URL, authToken: env.TURSO_TOKEN })
	} catch {
		// libSQL quotes the URL in its own error, and this one gets logged.
		throw new Error("TURSO_URL is missing or invalid")
	}
}
