import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import config from "../astro.config.mjs"

let dist: string
beforeEach(async () => {
	dist = await mkdtemp(join(tmpdir(), "mind-dist-"))
})
afterEach(() => rm(dist, { recursive: true }))

const write = async (...files: string[]) => {
	for (const file of files) {
		await mkdir(dirname(join(dist, file)), { recursive: true })
		await writeFile(join(dist, file), "")
	}
}
const files = async () =>
	(await readdir(dist, { recursive: true, withFileTypes: true }))
		.filter((entry) => entry.isFile())
		.map(({ parentPath, name }) =>
			join(parentPath, name).slice(dist.length + 1),
		)
		.sort()

/** Through the config itself, so that unplugging the hook fails too. */
async function finishBuild() {
	for (const integration of [config.integrations].flat(3))
		if (integration)
			await integration.hooks["astro:build:done"]?.({
				dir: pathToFileURL(`${dist}/`),
			} as never)
}

describe("the built site", () => {
	it("serves the clips, and nothing else the submodule holds", async () => {
		await write(
			"index.html",
			"_astro/index.js",
			"audio/.git",
			"audio/.gitattributes",
			"audio/README.md",
			"audio/fi.screen.jsonl",
			"audio/fi/0123456789abcdef.m4a",
			"audio/fi/notes.txt",
		)
		await finishBuild()
		expect(await files()).toEqual([
			"_astro/index.js",
			"audio/fi/0123456789abcdef.m4a",
			"index.html",
		])
	})

	it("builds without the submodule, or with it empty", async () => {
		await write("index.html")
		await finishBuild()
		await mkdir(join(dist, "audio"))
		await finishBuild()
		expect(await files()).toEqual(["index.html"])
	})
})
