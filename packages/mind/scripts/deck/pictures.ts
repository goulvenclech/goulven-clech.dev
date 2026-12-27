/**
 * Fetches the photos of `data/fi/pictures.json` from Wikimedia Commons and
 * writes them, cropped and small, in `public/pictures/fi/`, with their credits
 * in `LICENSE.txt` and what the pack needs in `pictures.generated.json`. A file
 * that has a new revision, licence or author on Commons stops the script.
 *
 *     pnpm deck:pictures
 */
import { createHash } from "node:crypto"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import type { PictureSource } from "../../src/deck/schema.ts"
import { commonsFiles, commonsOriginal } from "../commons.ts"
import { CACHE, PUBLIC } from "../geography/sources.ts"
import { readData } from "./files.ts"

interface Photo {
	note: string
	/** Its name on Commons, and the revision that was looked at. */
	commons: string
	sha1: string
	author: string
	/** The words its page asks for, when they are not the author's name alone. */
	credit?: string
	licence: string
	/** In the pixels of the original: left, top, width, height. */
	crop?: [number, number, number, number]
	/** What someone else changed before it was uploaded. */
	before?: string
	/** What it shows, without its name. */
	alt: string
}

const sharp = createRequire(join(CACHE, "tool/package.json"))("sharp")
/** Three pixels for one on a phone. */
const SIZE = 800
const FOLDER = join(PUBLIC, "pictures/fi")

const LICENCES: Record<string, { credit: string; url?: string }> = {
	"Public domain": { credit: "public domain" },
	CC0: { credit: "CC0", url: "publicdomain/zero/1.0" },
	"CC BY 3.0": { credit: "CC BY 3.0", url: "licenses/by/3.0" },
	"CC BY 4.0": { credit: "CC BY 4.0", url: "licenses/by/4.0" },
	"CC BY-SA 2.0": { credit: "CC BY-SA 2.0", url: "licenses/by-sa/2.0" },
	"CC BY-SA 2.5 ca": {
		credit: "CC BY-SA 2.5 CA",
		url: "licenses/by-sa/2.5/ca",
	},
	"CC BY-SA 3.0": { credit: "CC BY-SA 3.0", url: "licenses/by-sa/3.0" },
	"CC BY-SA 4.0": { credit: "CC BY-SA 4.0", url: "licenses/by-sa/4.0" },
}

const photos = readData<Photo[]>("pictures.json")
const pages = await commonsFiles(photos.map(({ commons }) => commons))

const files = new Map<string, Buffer>()
const pictures: PictureSource[] = []
const credits: string[] = []
for (const photo of photos) {
	const { note, commons, author, licence, crop, before, alt } = photo
	const { credit: name = author } = photo
	const page = pages.get(commons)!
	for (const [was, is] of [
		[photo.sha1, page.sha1],
		[licence, page.licence],
	])
		if (was !== is) throw new Error(`${commons}: ${was} is now ${is}`)
	if (!page.author.includes(author))
		throw new Error(`${commons}: ${author} is now ${page.author}`)
	const known = LICENCES[licence]
	if (!known) throw new Error(`${commons}: no credit line for ${licence}`)

	// Turned as its camera says, before it is cropped.
	const upright = sharp(
		await commonsOriginal(page, join(CACHE, "photos")),
	).rotate()
	const [left, top, width, height] = crop ?? []
	const { data, info } = await (
		crop ? upright.extract({ left, top, width, height }) : upright
	)
		.resize({ width: SIZE, height: SIZE, fit: "inside" })
		.webp({ quality: 78, effort: 6, smartSubsample: true })
		.toBuffer({ resolveWithObject: true })
	const hash = createHash("sha256").update(data).digest("hex")
	const file = `${hash.slice(0, 8)}.webp`
	files.set(file, data)

	const { credit, url } = known
	pictures.push({
		note,
		file,
		ratio: Number((info.width / info.height).toFixed(3)),
		alt,
		credit: `${name}, ${credit}`,
	})
	credits.push(
		[
			file,
			`  "${commons}" by ${name}, ${credit}`,
			`  https://commons.wikimedia.org/wiki/File:${encodeURIComponent(commons.replaceAll(" ", "_"))}`,
			...(url ? [`  https://creativecommons.org/${url}/`] : []),
			`  Changes: ${[before, crop && "cropped", "made smaller"].filter(Boolean).join(", ")}`,
		].join("\n"),
	)
}

rmSync(FOLDER, { recursive: true, force: true })
mkdirSync(FOLDER, { recursive: true })
for (const [file, data] of files) writeFileSync(join(FOLDER, file), data)
writeFileSync(
	new URL("../../data/fi/pictures.generated.json", import.meta.url),
	`${JSON.stringify(pictures, null, "\t")}\n`,
)
writeFileSync(
	join(FOLDER, "LICENSE.txt"),
	`Photos from Wikimedia Commons (https://commons.wikimedia.org), as WebP files of
${SIZE} pixels at most. Each keeps the licence of its original.

${credits.join("\n\n")}
`,
)
