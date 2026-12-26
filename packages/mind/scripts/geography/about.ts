/**
 * Finds one thing worth knowing about each city, river, desert and range, and
 * freezes it in `data/geography/about.json`: the countries it is in, where a
 * river rises and what it flows into, the highest peak of a range. Two sources
 * must agree on each, or the pack says nothing. It reads the shapes that the
 * maps were drawn from.
 *
 *     pnpm geography:maps && pnpm geography:about
 */
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import {
	DATA,
	inside,
	kilometres,
	naturalEarth,
	pageText,
	parts,
	peakHeights,
	readJson,
	wikidataAbout,
	WORK,
	type Feature,
} from "./sources.ts"

type Spot = [number, number]
type Box = [number, number, number, number]
interface Area {
	name: string
	rings: Spot[][]
	box: Box
}

const places: any[] = readJson(join(DATA, "places.json"))
const settled = readJson(join(DATA, "settled.json")).about
const ofKind = (kind: string) => places.filter((place) => place.kind === kind)
const items = (kind: string) => ofKind(kind).map(({ qid }) => qid)
const drawn = (layer: string): Feature[] =>
	readJson(join(WORK, `${layer}.geojson`)).features
const pointOf = (at: string) => at.match(/-?[\d.]+/g)!.map(Number) as Spot

const boxOf = (ring: Spot[]): Box => [
	Math.min(...ring.map(([x]) => x)),
	Math.min(...ring.map(([, y]) => y)),
	Math.max(...ring.map(([x]) => x)),
	Math.max(...ring.map(([, y]) => y)),
]
const areasOf = (features: Feature[], name: (p: any) => string): Area[] =>
	features.flatMap(({ properties, geometry }) =>
		parts(geometry, "Polygon").map((rings) => ({
			name: name(properties),
			rings,
			box: boxOf(rings[0]),
		})),
	)
const holds = ({ box, rings }: Area, [x, y]: Spot) =>
	x >= box[0] &&
	x <= box[2] &&
	y >= box[1] &&
	y <= box[3] &&
	inside([x, y], rings)

const land = areasOf(drawn("world"), ({ id }) => id)
const countryAt = (at: Spot) => land.find((area) => holds(area, at))?.name

// Cities, deserts: their countries.
const homes = await wikidataAbout(
	"about-countries",
	[...items("city"), ...items("desert")],
	"?iso",
	"?item wdt:P17/wdt:P297 ?iso.",
)
const homesOf = (qid: string) =>
	new Set(
		homes.filter(({ item }) => item === qid).map((r) => r.iso!.toLowerCase()),
	)

/** The countries a shape is in, the largest share first. */
function sharesOf(id: string): [string, number][] {
	const shares = new Map<string, number>()
	let all = 0
	for (const area of areasOf(
		drawn("areas").filter(({ properties }) => properties.id === id),
		() => id,
	)) {
		const [west, south, east, north] = area.box
		const step = Math.max(east - west, north - south) / 60
		for (let x = west + step / 2; x < east; x += step)
			for (let y = south + step / 2; y < north; y += step) {
				if (!holds(area, [x, y])) continue
				const size = step ** 2 * Math.cos((y * Math.PI) / 180)
				const country = countryAt([x, y])
				all += size
				if (country) shares.set(country, (shares.get(country) ?? 0) + size)
			}
	}
	return [...shares]
		.map(([country, size]): [string, number] => [country, size / all])
		.toSorted((a, b) => b[1] - a[1])
}

/** An answer names this many countries at most: a longer list is cut short. */
const LISTED = 4

/** Nothing when a source misses a country that the list should have. */
async function countriesOf({ id, qid }: any): Promise<string[] | undefined> {
	const attested = homesOf(qid)
	for (const { country, page, says } of settled.countries[id] ?? [])
		if ((await pageText(page)).includes(says)) attested.add(country)
	const shares = sharesOf(id).filter(([country]) => country !== "neutral")
	const found = shares.map(([country]) => country)
	const agreed = found.filter((country) => attested.has(country))
	if (shares.some(([id, share]) => share > 0.05 && !attested.has(id))) return
	if (agreed.length <= LISTED && agreed.length < attested.size) return
	return agreed
}

// Rivers: where they rise, what they flow into.
const [origins, springs, mouths] = await Promise.all([
	wikidataAbout(
		"about-origins",
		items("river"),
		"?iso",
		"?item wdt:P885/wdt:P17/wdt:P297 ?iso.",
	),
	wikidataAbout(
		"about-springs",
		items("river"),
		"?at",
		"?item p:P625 ?spot. ?spot ps:P625 ?at; pq:P518 wd:Q7376362.",
	),
	wikidataAbout(
		"about-mouths",
		items("river"),
		"?water ?label ?within ?wide",
		`?item p:P403/ps:P403 ?water. ?water rdfs:label ?label. FILTER(LANG(?label)="en") OPTIONAL { ?water wdt:P361 ?within. ?within rdfs:label ?wide. FILTER(LANG(?wide)="en") }`,
	),
])
const seas = await naturalEarth("ne_10m_geography_marine_polys")
const lakes = await naturalEarth("ne_10m_lakes")
const waters = areasOf([...seas, ...lakes], (p) => p.wikidataid)
const streams = drawn("rivers").map(({ properties, geometry }) => ({
	id: properties.id as string,
	line: geometry!.coordinates as Spot[],
}))

/** The two ends of a river that are furthest apart. */
function endsOf(id: string): [Spot, Spot] {
	const ends = streams
		.filter((stream) => stream.id === id)
		.flatMap(({ line }) => [line[0]!, line.at(-1)!])
	return ends
		.flatMap((a) => ends.map((b): [Spot, Spot] => [a, b]))
		.reduce((far, pair) =>
			kilometres(...pair) > kilometres(...far) ? pair : far,
		)
}
/** Kilometres from the end of a river, over its delta, to a sea. */
const REACH = 300

/** To the nearest point of a line or an edge, when that is under `most`. */
const distance = (line: Spot[], at: Spot, most: number) =>
	Math.min(
		...line
			.filter(([, y]) => Math.abs(y - at[1]) * 111 < most)
			.map((other) => kilometres(other, at)),
	)

/** Seas and lakes near both ends of every river, nearest first. */
const shores = new Map(
	ofKind("river").flatMap(({ id }) =>
		endsOf(id).map((at): [string, { item: string; apart: number }[]] => [
			at.join(),
			waters
				.map(({ name, rings }) => ({
					item: name,
					apart: distance(rings[0]!, at, REACH),
				}))
				.filter(({ apart }) => apart < REACH)
				.toSorted((one, other) => one.apart - other.apart),
		]),
	),
)
const wider = await wikidataAbout(
	"about-waters",
	[...new Set([...shores.values()].flat().map(({ item }) => item))].filter(
		(item) => /^Q\d+$/.test(item),
	),
	"?water",
	`{ ?item wdt:P361 ?water } UNION { ?item wdt:P361/wdt:P361 ?water }`,
)

const nearSpring = (qid: string, end: Spot) =>
	Math.min(
		...springs
			.filter(({ item }) => item === qid)
			.map(({ at }) => kilometres(pointOf(at!), end)),
	)

function flowOf({ id, qid }: any): { from?: string; to?: string } {
	const [a, b] = endsOf(id)
	const said = mouths.filter(({ item }) => item === qid)
	const into = (at: Spot) => {
		const river = places.find(
			(other) =>
				other.kind === "river" &&
				said.some(({ water }) => water === other.qid) &&
				streams.some((s) => s.id === other.id && distance(s.line, at, 40) < 40),
		)
		if (river) return { apart: 0, name: `the ${river.name}` }
		return shores.get(at.join())!.flatMap(({ item, apart }) => {
			const names = [
				item,
				...wider.filter((row) => row.item === item).map((row) => row.water),
			]
			const water = said.find(({ water }) => names.includes(water))
			const wide = said.find(({ within }) => within && within === item)
			const name = water?.label ?? wide?.wide
			return name ? [{ apart, name }] : []
		})[0]
	}
	const [atA, atB] = [into(a), into(b)]
	const isAFirst =
		atA || atB
			? (atA?.apart ?? REACH) >= (atB?.apart ?? REACH)
			: nearSpring(qid, a) <= nearSpring(qid, b)
	const [spring, mouth] = isAFirst ? [a, atB] : [b, atA]

	const country = countryAt(spring)
	const isIts = ({ item }: { item?: string }) => item === qid
	const homes = new Set(origins.filter(isIts).map(({ iso }) => iso))
	// The hills it comes from can be in several countries: a spring is in one.
	const isKnown =
		springs
			.filter(isIts)
			.some(({ at }) => countryAt(pointOf(at!)) === country) ||
		(homes.size === 1 && homes.has(country?.toUpperCase() ?? ""))
	const from = isKnown ? country : undefined
	if (!mouth) return { from }
	const { name } = mouth
	return { from, to: /^the |^Lake |Bay$/.test(name) ? name : `the ${name}` }
}

// Ranges: their highest peak.
const ranges = areasOf(drawn("areas"), ({ id }) => id)
const peaks = await wikidataAbout(
	"about-peaks",
	items("range"),
	"?peak ?label ?height",
	`?item wdt:P610 ?peak. ?peak rdfs:label ?label; wdt:P2044 ?height. FILTER(LANG(?label)="en")`,
)
const summits = (
	await naturalEarth("ne_10m_geography_regions_elevation_points")
).map(({ properties, geometry }) => ({
	peak: properties.wikidataid,
	height: properties.elevation,
	at: geometry!.coordinates as Spot,
}))
const inRange = await wikidataAbout(
	"about-in-range",
	items("range"),
	"?peak ?height",
	"?peak wdt:P4552 ?item; p:P2044/psn:P2044/wikibase:quantityAmount ?height.",
)
const surveyed = await peakHeights([...new Set(peaks.map(({ peak }) => peak!))])

/** Whether a source has a place in the range that is higher than its peak. */
function isOutdone({ id, qid }: any, peak: string, metres: number): boolean {
	const shape = ranges.filter(({ name }) => name === id)
	return [
		...inRange
			.filter(({ item }) => item === qid)
			.map((row) => ({ peak: row.peak, height: Number(row.height) })),
		...summits.filter(({ at }) => shape.some((area) => holds(area, at))),
	].some((other) => other.peak !== peak && other.height > metres * 1.01)
}

/** The height two of three sources give, within one part in a hundred. */
function peakOf(place: any) {
	const { id, qid } = place
	const rows = peaks.filter(({ item }) => item === qid)
	if (rows.length === 0) return
	const { peak, label } = rows[0]!
	const drawn = summits.find((summit) => summit.peak === peak)?.height
	const heights = rows.map(({ height }) => Number(height))
	const near = (a: number, b?: number) =>
		b !== undefined && Math.abs(a - b) <= a / 100
	const seen = surveyed.get(peak!)
	const metres =
		heights.find((height) => near(height, drawn) || near(height, seen)) ??
		(near(drawn, seen) ? drawn : undefined)
	if (!metres) return
	if (!(id in settled.highest) && isOutdone(place, peak!, metres)) return
	return { name: settled.names[label!] ?? label!, metres: Math.round(metres) }
}

const about: Record<string, unknown> = {}
for (const place of places) {
	const { id, kind, qid, country } = place
	const found =
		kind === "city"
			? { in: homesOf(qid).has(country) ? [country] : undefined }
			: kind === "desert"
				? { in: await countriesOf(place) }
				: kind === "river"
					? flowOf(place)
					: { peak: peakOf(place) }
	const kept = Object.fromEntries(
		Object.entries(found).filter(
			([fact, value]) => value && !(fact in (settled.leftOut[id] ?? {})),
		),
	)
	if (Object.keys(kept).length > 0) about[id] = kept
	console.log(id, JSON.stringify(kept))
}
writeFileSync(
	join(DATA, "about.json"),
	`${JSON.stringify(about, null, "\t")}\n`,
)
const silent = places.filter(({ id }) => !about[id]).map(({ name }) => name)
console.log(`Nothing two sources agree on: ${silent.join(", ") || "none"}`)
