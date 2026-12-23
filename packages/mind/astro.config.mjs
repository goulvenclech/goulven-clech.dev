import { existsSync } from "node:fs"
import { readdir, rm } from "node:fs/promises"
import { extname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { defineConfig } from "astro/config"
import tailwindcss from "@tailwindcss/vite"

/**
 * `public/audio` is a git submodule: the build copies its `.git` file, notes
 * and screening log along with the clips. Only the clips are for the site.
 */
const onlyClips = {
	name: "only-clips",
	hooks: {
		/** @param {{ dir: URL }} build */
		"astro:build:done": async ({ dir }) => {
			const audio = fileURLToPath(new URL("audio/", dir))
			// Not there without the submodule: cards then say the sound is missing.
			if (!existsSync(audio)) return
			const entries = await readdir(audio, {
				recursive: true,
				withFileTypes: true,
			})
			const extras = entries.filter(
				(entry) => !entry.isDirectory() && extname(entry.name) !== ".m4a",
			)
			await Promise.all(
				extras.map(({ parentPath, name }) => rm(join(parentPath, name))),
			)
		},
	},
}

export default defineConfig({
	site: "https://mind.goulven-clech.dev",
	integrations: [onlyClips],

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
