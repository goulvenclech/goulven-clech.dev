import { defineWranglerConfig } from "wrangler/experimental-config"

// `cf` bundles the Worker with Wrangler, which reads its own settings here.
export default defineWranglerConfig({
	assetsDirectory: "../mind/dist",
	dev: { port: 8787 },
	sendMetrics: false,
	types: { generate: false },
})
