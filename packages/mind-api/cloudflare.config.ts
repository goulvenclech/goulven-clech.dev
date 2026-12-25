import { bindings, defineConfig } from "cf/config"

export default defineConfig({
	worker: {
		name: "mind",
		entrypoint: "src/index.ts",
		compatibilityDate: "2026-12-17",
		domains: ["mind.goulven-clech.dev"],
		// The first address. A browser keeps its log per address, so answers it
		// has not synced there can only leave through it.
		workersDev: true,
		// On by default with `workersDev`: each version would get a public address.
		previewUrls: false,
		// The built site, served without running the Worker. So is the 404 page
		// for an unknown address, as long as the build writes a 404.html.
		assets: { runWorkerFirst: ["/api/*"], notFoundHandling: "404-page" },
		env: {
			// Each Cloudflare location keeps its own count.
			AUTH_RATE_LIMIT: bindings.rateLimit({
				namespace: "4324",
				simple: { limit: 10, period: 60 },
			}),
			// A deploy keeps the values and fails if one is missing.
			CATALOGUE_PASSWORD: bindings.secret(),
			MIND_SYNC_SECRET: bindings.secret(),
			TURSO_URL: bindings.secret(),
			TURSO_TOKEN: bindings.secret(),
		},
		// Errors only: invocation logs would keep client IPs for days.
		observability: { enabled: true, logs: { invocationLogs: false } },
	},
})
