/// <reference types="vitest/config" />
import { getViteConfig } from "astro/config"

export default getViteConfig({
	test: {
		include: ["tests/**/*.{test,spec}.ts"],
		exclude: ["node_modules", "dist", ".astro"],
		setupFiles: ["./tests/setup.ts"],
		environment: "happy-dom",
		coverage: {
			provider: "v8",
			reporter: ["text", "html"],
			include: ["src/**/*.ts"],
			exclude: ["src/**/*.astro", "src/content/**", "src/assets/**"],
		},
		globals: true,
		// astro-embed imports this package's CSS, which Node cannot load unbundled.
		server: { deps: { inline: ["lite-youtube-embed"] } },
		alias: {
			"$components/": new URL("./src/components/", import.meta.url).pathname,
			"$layouts/": new URL("./src/layouts/", import.meta.url).pathname,
			"$assets/": new URL("./src/assets/", import.meta.url).pathname,
			"astro:content": new URL(
				"./tests/__mocks__/astro-content.ts",
				import.meta.url,
			).pathname,
		},
	},
})
