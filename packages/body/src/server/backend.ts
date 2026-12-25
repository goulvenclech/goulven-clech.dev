import { env } from "cloudflare:workers"
import { connectToTurso, type SyncBackend } from "@goulven-clech/sync-api"

/** Reads are public by design, as the catalogue is: only writes are gated. */
export const backend: SyncBackend = {
	tokenPurpose: "body-sync-v1",
	table: "body_log",
	publicReads: true,
	password: env.CATALOGUE_PASSWORD,
	secret: env.BODY_SYNC_SECRET,
	passwordRateLimit: env.AUTH_RATE_LIMIT,
	connect: () => connectToTurso(env),
}
