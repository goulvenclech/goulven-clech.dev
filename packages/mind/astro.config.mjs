import { defineConfig } from "astro/config"
import tailwindcss from "@tailwindcss/vite"

export default defineConfig({
	vite: {
		plugins: [tailwindcss()],
		// In production one Worker serves the site and its API.
		server: { proxy: { "/api": "http://localhost:8787" } },
		resolve: {
			alias: {
				$src: new URL("./src", import.meta.url).pathname,
				$assets: new URL("./src/assets", import.meta.url).pathname,
			},
		},
	},
})
