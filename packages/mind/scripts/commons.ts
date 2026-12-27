import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { extname, join } from "node:path"
import { USER_AGENT } from "./geography/sources.ts"

const API = "https://commons.wikimedia.org/w/api.php"
/** Commons licences that let anyone reuse a file, with or without a credit. */
const FREE =
	/^(public domain|pd|cc0|cc[ -]by([ -]sa)?[ -]\d|gfdl|mit|fal|ogl|attribution)/i

export interface CommonsFile {
	url: string
	sha1: string
	date: string
	/** The page's own words, as plain text. */
	author: string
	licence: string
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function get(url: string): Promise<Response> {
	for (let attempt = 1; ; attempt++) {
		const answer = await fetch(url, { headers: { "user-agent": USER_AGENT } })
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

/** What Wikimedia Commons says of each file; one that is not free throws. */
export async function commonsFiles(
	names: readonly string[],
): Promise<Map<string, CommonsFile>> {
	const files = new Map<string, CommonsFile>()
	for (let from = 0; from < names.length; from += 40) {
		const some = names.slice(from, from + 40)
		const query = new URLSearchParams({
			action: "query",
			format: "json",
			formatversion: "2",
			redirects: "1",
			prop: "imageinfo",
			iiprop: "url|sha1|timestamp|extmetadata",
			iiextmetadatafilter: "LicenseShortName|Artist",
			titles: some.map((name) => `File:${name}`).join("|"),
		})
		const { query: found } = (await (
			await get(`${API}?${query}`)
		).json()) as any
		const redirects = new Map(
			(found.redirects ?? []).map((r: any) => [r.from, r.to]),
		)
		for (const name of some) {
			const title = redirects.get(`File:${name}`) ?? `File:${name}`
			const page = found.pages.find((p: any) => p.title === title)
			if (!page?.imageinfo) throw new Error(`Commons has no ${name}`)
			const [{ url, sha1, timestamp, extmetadata }] = page.imageinfo
			const licence = extmetadata.LicenseShortName?.value ?? "none"
			if (!FREE.test(licence)) throw new Error(`${name}: licence ${licence}`)
			files.set(name, {
				url: String(url).split("?")[0]!,
				sha1,
				date: timestamp.slice(0, 10),
				author: plain(extmetadata.Artist?.value),
				licence,
			})
		}
	}
	return files
}

/** The file as uploaded, downloaded once into `folder`. */
export async function commonsOriginal(
	{ url, sha1 }: CommonsFile,
	folder: string,
): Promise<Buffer> {
	mkdirSync(folder, { recursive: true })
	const path = join(folder, `${sha1}${extname(url).toLowerCase()}`)
	if (!existsSync(path)) {
		writeFileSync(path, Buffer.from(await (await get(url)).arrayBuffer()))
		await wait(250)
	}
	const file = readFileSync(path)
	if (createHash("sha1").update(file).digest("hex") !== sha1)
		throw new Error(`${url}: the download is not the revision asked for`)
	return file
}
