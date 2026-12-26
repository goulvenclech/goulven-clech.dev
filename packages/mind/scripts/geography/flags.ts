/**
 * Fetches the flags of `data/geography/flags.json` from Wikimedia Commons,
 * writes them small in `public/flags/`, and records in `flags.attested.json`
 * the revision, the licence, the author, and how far each is from the same
 * flag in a second set, country-flags by hampusborgos, read for that alone.
 *
 *     pnpm geography:flags
 */
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { CACHE, DATA, PUBLIC, readJson, USER_AGENT } from "./sources.ts"

const tool = createRequire(join(CACHE, "tool/package.json"))
const sharp = tool("sharp")
const API = "https://commons.wikimedia.org/w/api.php"
const headers = { "user-agent": USER_AGENT }
const WIDTH = 560
/** Commons licences that let anyone reuse a file, with or without a credit. */
const FREE =
	/^(public domain|pd|cc0|cc[ -]by([ -]sa)?[ -]\d|gfdl|mit|fal|ogl|attribution)/i

const files: Record<string, string> = readJson(join(DATA, "flags.json"))
const names = [...new Set(Object.values(files))]
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function get(url: string): Promise<Response> {
	for (let attempt = 1; ; attempt++) {
		const answer = await fetch(url, { headers })
		if (answer.ok) return answer
		if (attempt === 5) throw new Error(`${url} answered ${answer.status}`)
		await wait((Number(answer.headers.get("retry-after")) || 5) * 1000)
	}
}

const plain = (html = "") =>
	html
		.replace(/<style[\s\S]*?<\/style>/g, "")
		.replace(/<[^>]+>/g, " ")
		.replace(/&amp;/g, "&")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 120)

const pages = new Map<string, any>()
for (let from = 0; from < names.length; from += 40) {
	const query = new URLSearchParams({
		action: "query",
		format: "json",
		formatversion: "2",
		redirects: "1",
		prop: "imageinfo",
		iiprop: "url|sha1|timestamp|extmetadata",
		iiextmetadatafilter: "LicenseShortName|Artist",
		titles: names
			.slice(from, from + 40)
			.map((name) => `File:${name}`)
			.join("|"),
	})
	const { query: found } = (await (await get(`${API}?${query}`)).json()) as any
	const redirects = new Map(
		(found.redirects ?? []).map((r: any) => [r.from, r.to]),
	)
	for (const name of names.slice(from, from + 40)) {
		const title = redirects.get(`File:${name}`) ?? `File:${name}`
		const page = found.pages.find((p: any) => p.title === title)
		if (!page?.imageinfo) throw new Error(`Commons has no ${name}`)
		pages.set(name, page.imageinfo[0])
	}
}

mkdirSync(join(CACHE, "flags"), { recursive: true })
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
	const info = pages.get(file)
	const licence = info.extmetadata.LicenseShortName?.value ?? "none"
	if (!FREE.test(licence)) throw new Error(`${file}: licence ${licence}`)
	const path = join(CACHE, "flags", `${info.sha1}.svg`)
	if (!existsSync(path)) {
		const url = String(info.url).split("?")[0]!
		writeFileSync(path, Buffer.from(await (await get(url)).arrayBuffer()))
		await wait(250)
	}
	const svg = readFileSync(path)
	if (createHash("sha1").update(svg).digest("hex") !== info.sha1)
		throw new Error(`${file}: the download is not the revision asked for`)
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
		revision: info.sha1,
		date: info.timestamp.slice(0, 10),
		licence,
		author: plain(info.extmetadata.Artist?.value),
		width: out.width,
		height: out.height,
		apart: apart === null ? null : Math.round(apart),
	}
}
writeFileSync(
	join(DATA, "flags.attested.json"),
	`${JSON.stringify(attested, null, "\t")}\n`,
)
