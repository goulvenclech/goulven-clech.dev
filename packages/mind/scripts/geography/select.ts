/**
 * Picks the cities, rivers, deserts and ranges of the pack by the rule written
 * in `data/geography/selection.json`, and freezes them in `places.json`.
 *
 *     pnpm geography:select
 */
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import {
	DATA,
	geoNamesCountries,
	naturalEarth,
	readJson,
	wikidataAbout,
	kilometres,
} from "./sources.ts"

type Kind = "city" | "river" | "desert" | "range"
interface Candidate {
	qid: string
	kind: Kind
	name: string
	continent: string
	/** Rank of Natural Earth, 1 for what a world map shows first. */
	rank: number
	country?: string
	/** In the agglomeration, for a city. */
	people?: number
	shape: object
	at?: [number, number]
}

const selection = readJson(join(DATA, "selection.json"))
const countries: any[] = readJson(join(DATA, "countries.json"))
const country = new Map(countries.map((c) => [c.id, c]))

const places = await naturalEarth("ne_10m_populated_places")
const capitals = places
	.filter(({ properties: p }) =>
		countries.some((c) => c.capital?.qid === p.WIKIDATAID),
	)
	.map(({ properties: p }) => [p.LONGITUDE, p.LATITUDE])

const cities: Candidate[] = places.flatMap(({ properties: p }) => {
	const home = country.get(selection.homes[p.ISO_A2] ?? p.ISO_A2.toLowerCase())
	if (!home || p.NAME === null) return []
	const floor =
		selection.cityPopulation[home.continent] ?? selection.cityPopulation.default
	const at: [number, number] = [p.LONGITUDE, p.LATITUDE]
	if (p.POP_MAX < floor || capitals.some((c) => kilometres(c, at) < 40))
		return []
	return {
		qid: p.WIKIDATAID,
		kind: "city",
		name: p.NAME_EN,
		continent: home.continent,
		country: home.id,
		rank: p.SCALERANK,
		people: p.POP_MAX,
		shape: { at: at.map((v) => Number(v.toFixed(3))) },
		at,
	}
})

const CONTINENTS: Record<string, string> = {
	Africa: "africa",
	Asia: "asia",
	Europe: "europe",
	"North America": "north-america",
	"South America": "south-america",
	Oceania: "oceania",
}
const kinds: Record<string, Kind> = { Desert: "desert", "Range/mtn": "range" }
const landforms = (await naturalEarth("ne_10m_geography_regions_polys"))
	.map(({ properties }) => properties)
	.flatMap((p): Candidate[] => {
		const qid = selection.fixedItems[p.NE_ID] ?? p.WIKIDATAID
		const kind = selection.kinds[qid] ?? kinds[p.FEATURECLA]
		const continent =
			selection.continents[qid] ?? CONTINENTS[p.REGION as string]
		return kind && continent && qid
			? [
					{
						qid,
						kind,
						name: p.NAME_EN ?? p.NAME,
						continent,
						rank: p.SCALERANK,
						shape: { region: p.NE_ID },
					},
				]
			: []
	})

const rivers: Candidate[] = selection.rivers.map((river: any) => {
	const { qid, name, continent, ...shape } = river
	return { qid, name, continent, kind: "river", rank: 9, shape }
})

const others: Candidate[] = selection.drawnElsewhere.map((place: any) => {
	const { qid, name, kind, continent, ...shape } = place
	return { qid, name, kind, continent, rank: 9, shape }
})

const candidates = [...cities, ...landforms, ...rivers, ...others]
const items = [...new Set(candidates.map(({ qid }) => qid))]
const languages = new Map(
	(
		await wikidataAbout(
			"languages",
			items.filter((qid) => /^Q\d+$/.test(qid)),
			"?links ?label",
			`?item wikibase:sitelinks ?links; rdfs:label ?label. FILTER(LANG(?label)="en")`,
		)
	).map((row) => [row.item!, row]),
)

const MOST = 15
/** Whether a continent that already has `taken` of a kind takes one more. */
function wanted(
	kind: Kind,
	taken: number,
	{ links, rank }: { links: number; rank: number },
): boolean {
	if (kind === "city") return taken < MOST && links >= 60
	if (taken < 5) return links >= 40
	if (taken < 10) return links >= 55 || (rank <= 3 && links >= 40)
	return taken < MOST && links >= 100
}

/** Best first by the mean of two ranks: languages, and people or map rank. */
function byStanding<T extends Candidate & { links: number }>(all: T[]): T[] {
	const rankBy = (weight: (place: T) => number) => (place: T) =>
		all.filter((other) => weight(other) > weight(place)).length
	const known = rankBy(({ links }) => links)
	const great = rankBy(({ people, rank }) => people ?? -rank)
	const standing = (place: T) => known(place) + great(place)
	return all.toSorted((a, b) => standing(a) - standing(b) || b.links - a.links)
}

const populations = new Map(
	[...(await geoNamesCountries())].map(([id, row]) => [id, Number(row[7])]),
)
/** Cities a country may give: its share of its continent's people. */
function mostOf(id: string): number {
	const { continent } = country.get(id)
	const all = countries
		.filter((other) => other.continent === continent)
		.reduce((sum, other) => sum + populations.get(other.id)!, 0)
	return Math.max(4, Math.round((MOST * populations.get(id)!) / all))
}

const slug = (name: string) =>
	name
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")

const chosen: object[] = []
for (const kind of ["city", "river", "desert", "range"] as const) {
	for (const continent of Object.values(CONTINENTS)) {
		const passed: string[] = []
		const known = candidates
			.filter((c) => c.kind === kind && c.continent === continent)
			.filter(({ qid }) => !selection.leftOut[qid])
			.map((c) => ({ ...c, links: Number(languages.get(c.qid)?.links ?? 0) }))
			.filter(({ links }) => links >= (kind === "city" ? 60 : 40))
		const taken: typeof known = []
		for (const place of byStanding(known)) {
			if (taken.some(({ qid }) => qid === place.qid)) continue
			const crowded =
				kind === "city" &&
				(taken.some((other) => kilometres(other.at!, place.at!) < 40) ||
					taken.filter((c) => c.country === place.country).length >=
						mostOf(place.country!))
			if (crowded || !wanted(kind, taken.length, place)) {
				passed.push(`${place.name} ${place.links}`)
				continue
			}
			taken.push(place)
		}
		const swapped = taken.map((place) => {
			const swap = selection.swaps.find((s: any) => s.out === place.qid)
			if (!swap) return place
			const other = known.find(({ qid }) => qid === swap.in)
			if (!other) throw new Error(`No city to swap in: ${swap.in}`)
			return other
		})
		for (const place of swapped) {
			const name =
				selection.names[place.qid] ??
				(kind === "river" ? place.name : languages.get(place.qid)!.label!)
			const accept = selection.accept[place.qid]
			chosen.push({
				id: selection.ids[place.qid] ?? slug(name),
				kind,
				name,
				...(accept && { accept }),
				qid: place.qid,
				continent,
				...(place.country && { country: place.country }),
				languages: place.links,
				...(place.people && { people: place.people }),
				...place.shape,
			})
		}
		console.log(
			`${kind} ${continent} (${taken.length}): ${swapped.map((p) => p.name).join(", ")}\n   next: ${passed.slice(0, 6).join(", ")}`,
		)
	}
}
writeFileSync(
	join(DATA, "places.json"),
	`${JSON.stringify(chosen, null, "\t")}\n`,
)
