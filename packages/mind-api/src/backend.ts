import { connectToTurso, type SyncBackend } from "@goulven-clech/sync-api"

export interface Env {
	/** Shared with Body and the catalogue. */
	CATALOGUE_PASSWORD: string
	MIND_SYNC_SECRET: string
	TURSO_URL: string
	TURSO_TOKEN: string
	AUTH_RATE_LIMIT: SyncBackend["passwordRateLimit"]
}

export const mindBackend = (env: Env): SyncBackend => ({
	tokenPurpose: "mind-sync-v1",
	table: "mind_log",
	publicReads: false,
	password: env.CATALOGUE_PASSWORD,
	secret: env.MIND_SYNC_SECRET,
	passwordRateLimit: env.AUTH_RATE_LIMIT,
	connect: () => connectToTurso(env),
})
