import { defineConfig } from "vitest/config"

export default defineConfig({
	test: {
		environment: "node",
		include: ["e2e/**/*.test.ts"],
		reporters: ["verbose"],
		// Each step builds on the previous one.
		bail: 1,
		hookTimeout: 60_000,
	},
})
