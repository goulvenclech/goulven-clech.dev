import { createClient, type Client } from "@libsql/client/web"
import { handleRequest, type Env } from "./handler"

function connectToTurso(env: Env): Client {
	try {
		return createClient({ url: env.TURSO_URL, authToken: env.TURSO_TOKEN })
	} catch {
		// libSQL quotes the URL in its own error, and this one gets logged.
		throw new Error("TURSO_URL is missing or invalid")
	}
}

export default {
	fetch: (request, env) => handleRequest(request, env, connectToTurso),
} satisfies ExportedHandler<Env>
