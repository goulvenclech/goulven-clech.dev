/**
 * Where the geography pack's facts and shapes come from. The files are too
 * big for the repo: a script that needs one downloads it once into the cache,
 * and what it draws from it is frozen under `data/geography/` and `public/`.
 */
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

export const CACHE = join(homedir(), ".cache/mind-tools/geo")
const SOURCE = join(CACHE, "src")
export const WORK = join(CACHE, "work")
export const DATA = join(import.meta.dirname, "../../data/geography")
export const PUBLIC = join(import.meta.dirname, "../../public")

export const USER_AGENT = "MindFlashcards/1.0 (geography data build)"

/** Natural Earth, public domain: shapes, cities, rivers. */
const NATURAL_EARTH =
	"https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson"
/** GeoNames, CC BY 4.0: the README credits it. */
const GEONAMES = "https://download.geonames.org/export/dump"

async function download(url: string, path: string) {
	const answer = await fetch(url, { headers: { "user-agent": USER_AGENT } })
	if (!answer.ok) throw new Error(`${url} answered ${answer.status}`)
	mkdirSync(dirname(path), { recursive: true })
	writeFileSync(path, Buffer.from(await answer.arrayBuffer()))
}

async function source(url: string, name: string): Promise<string> {
	const path = join(SOURCE, name)
	if (!existsSync(path)) await download(url, path)
	return path
}

export const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"))

export interface Feature<P = Record<string, any>> {
	properties: P
	geometry: { type: string; coordinates: any } | null
}

export async function naturalEarth(layer: string): Promise<Feature[]> {
	const file = `${layer}.geojson`
	return readJson(await source(`${NATURAL_EARTH}/${file}`, file)).features
}

/** A web page as plain text, on one line. */
export async function pageText(url: string): Promise<string> {
	const key = createHash("sha1").update(url).digest("hex").slice(0, 12)
	const page = readFileSync(await source(url, `page-${key}`), "utf8")
	return page
		.replace(/<(script|style)[\s\S]*?<\/\1>/g, "")
		.replace(/<[^>]+>/g, "")
		.replace(/&nbsp;|&#160;/g, " ")
		.replace(/&rsquo;|&#8217;/g, "’")
		.replace(/\s+/g, " ")
}

/**
 * Heights of peaks in OpenStreetMap, by Wikidata item. Its licence is not the
 * pack's: they are read to check a height, never copied into it.
 */
export async function peakHeights(
	peaks: string[],
): Promise<Map<string, number>> {
	const query = `[out:json];(${peaks.map((peak) => `node["natural"~"peak|volcano"]["wikidata"="${peak}"]["ele"];`).join("")});out tags;`
	const key = createHash("sha1").update(query).digest("hex").slice(0, 8)
	const path = await source(
		`https://overpass-api.de/api/interpreter?${new URLSearchParams({ data: query })}`,
		`openstreetmap-peaks-${key}.json`,
	)
	const heights = new Map<string, number>()
	for (const { tags } of readJson(path).elements)
		heights.set(
			tags.wikidata,
			Math.max(heights.get(tags.wikidata) ?? 0, Number.parseFloat(tags.ele)),
		)
	return heights
}

/**
 * An ecoregion of the United States from the map of its Environmental
 * Protection Agency, public domain.
 */
export async function ecoregion(code: string): Promise<Feature["geometry"]> {
	const query = new URLSearchParams({
		where: `US_L3CODE='${code}'`,
		outSR: "4326",
		maxAllowableOffset: "0.005",
		geometryPrecision: "4",
		f: "geojson",
	})
	const path = await source(
		`https://geodata.epa.gov/arcgis/rest/services/ORD/USEPA_Ecoregions_Level_III_and_IV/MapServer/11/query?${query}`,
		`ecoregion-${code}.geojson`,
	)
	return readJson(path).features[0].geometry
}

/** The countries of GeoNames, by two-letter code. */
export async function geoNamesCountries(): Promise<Map<string, string[]>> {
	const path = await source(`${GEONAMES}/countryInfo.txt`, "countryInfo.txt")
	return new Map(
		readFileSync(path, "utf8")
			.split("\n")
			.filter((line) => line !== "" && !line.startsWith("#"))
			.map((line) => line.split("\t"))
			.map((row) => [row[0]!.toLowerCase(), row]),
	)
}

/** An answer of Wikidata (CC0), kept so a second run asks nothing. */
export async function wikidata(
	name: string,
	query: string,
): Promise<Record<string, string>[]> {
	const key = createHash("sha1").update(query).digest("hex").slice(0, 8)
	const path = join(SOURCE, `wikidata-${name}-${key}.json`)
	if (existsSync(path)) return readJson(path)
	for (let attempt = 1; ; attempt++) {
		const answer = await fetch("https://query.wikidata.org/sparql", {
			method: "POST",
			headers: {
				accept: "application/sparql-results+json",
				"content-type": "application/x-www-form-urlencoded",
				"user-agent": USER_AGENT,
			},
			body: `query=${encodeURIComponent(query)}`,
		})
		if (answer.ok) {
			const { results } = (await answer.json()) as {
				results: { bindings: Record<string, { value: string }>[] }
			}
			const rows = results.bindings.map((row) =>
				Object.fromEntries(
					Object.entries(row).map(([key, { value }]) => [
						key,
						value.replace("http://www.wikidata.org/entity/", ""),
					]),
				),
			)
			writeFileSync(path, JSON.stringify(rows))
			return rows
		}
		if (attempt === 4) throw new Error(`Wikidata: ${name}, ${answer.status}`)
		const wait = Number(answer.headers.get("retry-after")) || 10
		await new Promise((resolve) => setTimeout(resolve, wait * 1000))
	}
}

/** One row per item asked, in pieces small enough for the public service. */
export async function wikidataAbout(
	name: string,
	items: string[],
	select: string,
	where: string,
) {
	const rows: Record<string, string>[] = []
	for (let from = 0; from < items.length; from += 250) {
		const values = items.slice(from, from + 250).map((item) => `wd:${item}`)
		rows.push(
			...(await wikidata(
				`${name}-${from / 250}`,
				`SELECT ?item ${select} WHERE { VALUES ?item { ${values.join(" ")} } ${where} }`,
			)),
		)
	}
	return rows
}

/** The members and observers of the United Nations, from its own pages. */
export async function unMembers(): Promise<string[]> {
	const members = readFileSync(
		await source(
			"https://www.un.org/en/about-us/member-states",
			"members.html",
		),
		"utf8",
	)
	const observers = readFileSync(
		await source(
			"https://www.un.org/en/about-us/non-member-states",
			"observers.html",
		),
		"utf8",
	)
	const text = (html: string) =>
		html
			.replace(/<[^>]*>/g, "")
			.replace(/&rsquo;|&#8217;|’/g, "'")
			.replace(/&ocirc;/g, "ô")
			.replace(/&uuml;/g, "ü")
			.replace(/&amp;/g, "&")
			.replace(/\(.*?\)|\bThe\b/g, "")
			.trim()
	return [
		...[...members.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map((m) =>
			text(m[1]!),
		),
		...["Holy See", "State of Palestine"].filter((name) =>
			observers.includes(name),
		),
	]
}

/** The coordinates of a shape, one entry per piece. */
export const parts = (geometry: Feature["geometry"], type: string): any[] =>
	geometry === null
		? []
		: geometry.type === type
			? [geometry.coordinates]
			: geometry.type === `Multi${type}`
				? geometry.coordinates
				: []

/** Whether a point is in a shape, holes left out. */
export const inside = (
	[x, y]: readonly [number, number],
	rings: (readonly [number, number])[][],
) =>
	rings.reduce((odd, ring) => {
		for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
			const [[xi, yi], [xj, yj]] = [ring[i]!, ring[j]!]
			if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
				odd = !odd
		}
		return odd
	}, false)

/** Between two longitudes and latitudes. */
export const kilometres = ([a, b]: number[], [c, d]: number[]): number => {
	const across =
		(((c! - a! + 540) % 360) - 180) *
		Math.cos((((b! + d!) / 2) * Math.PI) / 180)
	return Math.hypot(across, d! - b!) * 111.2
}
