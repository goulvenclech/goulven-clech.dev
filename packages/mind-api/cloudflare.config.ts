import { bindings, defineConfig } from "cf/config"

// `cf previews deploy` builds with `isPreview`. A preview runs code that nobody
// has merged, so it gets a Worker of its own.
export default defineConfig(({ isPreview }) => ({
	worker: {
		name: isPreview ? "mind-preview" : "mind",
		entrypoint: "src/index.ts",
		compatibilityDate: "2026-12-17",
		domains: isPreview ? [] : ["mind.goulven-clech.dev"],
		// The first address. A browser keeps its log per address, so answers it
		// has not synced there can only leave through it.
		workersDev: !isPreview,
		previewUrls: isPreview,
		// The built site, served without running the Worker. So is the 404 page
		// for an unknown address, as long as the build writes a 404.html.
		assets: { runWorkerFirst: ["/api/*"], notFoundHandling: "404-page" },
		env: {
			// Each Cloudflare location keeps its own count.
			AUTH_RATE_LIMIT: bindings.rateLimit({
				namespace: isPreview ? "4325" : "4324",
				simple: { limit: 10, period: 60 },
			}),
			// A deploy keeps the values and fails if one is missing.
			...(!isPreview && {
				CATALOGUE_PASSWORD: bindings.secret(),
				MIND_SYNC_SECRET: bindings.secret(),
				TURSO_URL: bindings.secret(),
				TURSO_TOKEN: bindings.secret(),
			}),
		},
		// Errors only: invocation logs would keep client IPs for days.
		observability: { enabled: true, logs: { invocationLogs: false } },
	},
}))
