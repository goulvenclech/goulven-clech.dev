/** Stands for `cloudflare:workers`, which only exists in a Worker. */
export const env = {
	CATALOGUE_PASSWORD: "correct horse",
	BODY_SYNC_SECRET: "sync-secret",
	TURSO_URL: "unused",
	TURSO_TOKEN: "unused",
	AUTH_RATE_LIMIT: { limit: async () => ({ success: true }) },
}
