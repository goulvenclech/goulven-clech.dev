/**
 * Fetches the flags of `data/geography/flags.json` from Wikimedia Commons,
 * writes them small in `public/flags/`, and records in `flags.attested.json`
 * the revision, the licence, the author, and how far each is from the same
 * flag in a second set, country-flags by hampusborgos, read for that alone.
 *
 *     pnpm geography:flags
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { commonsFiles, commonsOriginal } from "../commons.ts"
import { CACHE, DATA, PUBLIC, readJson } from "./sources.ts"

const tool = createRequire(join(CACHE, "tool/package.json"))
const sharp = tool("sharp")
const WIDTH = 560

const files: Record<string, string> = readJson(join(DATA, "flags.json"))
const names = [...new Set(Object.values(files))]
const pages = await commonsFiles(names)

mkdirSync(join(PUBLIC, "flags"), { recursive: true })

const raster = (path: string) =>
	sharp(path, { limitInputPixels: false })
		.flatten({ background: "#fff" })
		.resize(60, 40, { fit: "fill" })
		.blur(1)
		.raw()
		.toBuffer() as Promise<Buffer>

const attested: Record<string, object> = {}
for (const [id, file] of Object.entries(files)) {
	const page = pages.get(file)!
	const svg = await commonsOriginal(page, join(CACHE, "flags"))
	const { width } = await sharp(svg, { unlimited: true }).metadata()
	const target = join(PUBLIC, "flags", `${id}.webp`)
	const out = await sharp(svg, {
		density: Math.min(2400, Math.max(1, (72 * WIDTH * 2) / width)),
		unlimited: true,
	})
		.resize({ width: WIDTH })
		.webp({ quality: 88, alphaQuality: 90, effort: 6, smartSubsample: true })
		.toFile(target)

	// github.com/hampusborgos/country-flags, unpacked there; compared when present.
	const other = join(CACHE, `src/flags-main/svg/${id}.svg`)
	const second = existsSync(other)
		? await Promise.all([raster(target), raster(other)])
		: null
	const apart = second
		? second[0].reduce((sum, v, i) => sum + Math.abs(v - second[1][i]!), 0) /
			second[0].length
		: null
	attested[id] = {
		file,
		revision: page.sha1,
		date: page.date,
		licence: page.licence,
		author: page.author.slice(0, 120),
		width: out.width,
		height: out.height,
		apart: apart === null ? null : Math.round(apart),
	}
}
writeFileSync(
	join(DATA, "flags.attested.json"),
	`${JSON.stringify(attested, null, "\t")}\n`,
)
