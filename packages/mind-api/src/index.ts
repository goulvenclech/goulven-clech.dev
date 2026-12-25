import { handleRequest } from "@goulven-clech/sync-api"
import { mindBackend, type Env } from "./backend"

export default {
	fetch: (request, env) => handleRequest(request, mindBackend(env)),
} satisfies ExportedHandler<Env>
