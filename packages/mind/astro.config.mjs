import { defineConfig } from "astro/config"
import tailwindcss from "@tailwindcss/vite"

export default defineConfig({
	site: "https://mind.goulven-clech.dev",

	vite: {
		plugins: [tailwindcss()],
		resolve: {
			alias: {
				$src: new URL("./src", import.meta.url).pathname,
				$assets: new URL("./src/assets", import.meta.url).pathname,
			},
		},
	},
})
