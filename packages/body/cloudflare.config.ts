import { bindings, defineConfig } from "cf/config"

export default defineConfig({
	worker: {
		name: "body",
		compatibilityDate: "2026-12-17",
		// body.goulven-clech.dev comes through a Route set by hand: declared here,
		// every deploy would send it again, which the token of the CI may not do.
		workersDev: true,
		// On by default with `workersDev`: each version would get a public address.
		previewUrls: false,
		env: {
			// Each Cloudflare location keeps its own count.
			AUTH_RATE_LIMIT: bindings.rateLimit({
				namespace: "4322",
				simple: { limit: 10, period: 60 },
			}),
			// A deploy keeps the values and fails if one is missing.
			CATALOGUE_PASSWORD: bindings.secret(),
			BODY_SYNC_SECRET: bindings.secret(),
			TURSO_URL: bindings.secret(),
			TURSO_TOKEN: bindings.secret(),
		},
		// Errors only: invocation logs would keep client IPs for days.
		observability: { enabled: true, logs: { invocationLogs: false } },
	},
})
