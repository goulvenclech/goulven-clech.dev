/**
 * Checks every fact of the geography pack against two independent sources and
 * freezes what they say in `data/geography/attested.json`. A test refuses a
 * fact with fewer than two sources behind it, unless `settled.json` says why.
 * It reads the shapes that the maps were drawn from.
 *
 *     pnpm geography:maps && pnpm geography:attest
 */
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import {
	DATA,
	geoNamesCountries,
	naturalEarth,
	pageText,
	readJson,
	unMembers,
	wikidataAbout,
	inside,
	kilometres,
	parts,
	WORK,
	type Feature,
} from "./sources.ts"

const countries: any[] = readJson(join(DATA, "countries.json"))
const places: any[] = readJson(join(DATA, "places.json"))
const former: any[] = readJson(join(DATA, "former.json")).countries

const plain = (name: string) =>
	name
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.replace(/\bSt\.? /g, "Saint ")
		.replace(/[^\p{L}]/gu, "")
		.toLowerCase()
const same = (names: string[], source: string[]) =>
	names.some((name) => source.some((other) => plain(name) === plain(other)))
const pointOf = (at: string) => at.match(/-?[\d.]+/g)!.map(Number)
const year = (date?: string) => (date ? Number(date.slice(0, 4)) : undefined)

const geoNames = await geoNamesCountries()
const cities = (await naturalEarth("ne_10m_populated_places")).map(
	({ properties }) => properties,
)
const items = countries.map(({ qid }) => qid)
const [facts, seats, dates, spots] = await Promise.all([
	wikidataAbout(
		"countries",
		items,
		"?links ?label ?iso",
		`?item wikibase:sitelinks ?links; rdfs:label ?label. FILTER(LANG(?label)="en") OPTIONAL { ?item wdt:P297 ?iso }`,
	),
	wikidataAbout(
		"capitals",
		items,
		"?label ?rank",
		`?item p:P36 ?seat. ?seat ps:P36 ?capital; wikibase:rank ?rank. FILTER NOT EXISTS { ?seat pq:P582 ?end } ?capital rdfs:label ?label. FILTER(LANG(?label)="en")`,
	),
	wikidataAbout(
		"former",
		former.map(({ qid }) => qid),
		"?links ?from ?to ?capital",
		`?item wikibase:sitelinks ?links. OPTIONAL { ?item wdt:P571 ?from } OPTIONAL { ?item wdt:P576 ?to } OPTIONAL { ?item wdt:P36/rdfs:label ?capital. FILTER(LANG(?capital)="en") }`,
	),
	wikidataAbout(
		"spots",
		places.map(({ qid }) => qid),
		"?at",
		"?item wdt:P625 ?at.",
	),
])

const drawn: Feature[] = ["rivers", "areas"].flatMap(
	(name) => readJson(join(WORK, `${name}.geojson`)).features,
)
/**
 * From what Natural Earth draws to where Wikidata has it, 0 inside a shape,
 * and how long or wide it is drawn: a river's point is often its very mouth.
 */
function placed(id: string, spot: number[]) {
	const shapes = drawn.filter(({ properties }) => properties.id === id)
	const areas = shapes.flatMap(({ geometry }) => parts(geometry, "Polygon"))
	const lines = shapes.flatMap(({ geometry }) => parts(geometry, "LineString"))
	const points: number[][] = [...areas.flat(), ...lines].flat()
	if (points.length === 0)
		throw new Error(`No shape for ${id}: run geography:maps first`)
	const apart = areas.some((rings) => inside([spot[0]!, spot[1]!], rings))
		? 0
		: Math.min(...points.map((point) => kilometres(point, spot)))
	const [across, up] = [0, 1].map((axis) => points.map((at) => at[axis]!))
	const span =
		areas.length > 0
			? kilometres(
					[Math.min(...across!), Math.min(...up!)],
					[Math.max(...across!), Math.max(...up!)],
				)
			: lines
					.flatMap((line: number[][]) =>
						line.slice(1).map((at, i) => kilometres(line[i]!, at)),
					)
					.reduce((sum: number, step: number) => sum + step, 0)
	return { apart: Math.round(apart), span: Math.round(span) }
}

const { former: witnesses } = readJson(join(DATA, "witnesses.json"))
const unheard = (
	await Promise.all(
		Object.entries<any[]>(witnesses).flatMap(([id, all]) =>
			all.map(async ({ page, says }) =>
				(await pageText(page)).includes(says) ? [] : [`${id}: ${says}`],
			),
		),
	)
).flat()

const members = await unMembers()
const attested: {
	countries: Record<string, any>
	places: Record<string, { at: number[] | null; apart?: number; span?: number }>
	former: Record<string, unknown>
} = {
	countries: Object.fromEntries(
		countries.map((country) => {
			const { id, qid, name, accept = [], capital } = country
			const fact = facts.find((row) => row.item === qid)!
			const row = geoNames.get(id)!
			const known = [name, ...accept]
			const all = seats.filter((seat) => seat.item === qid)
			const best = all.filter(({ rank }) => rank!.endsWith("PreferredRank"))
			const wikidata = [
				...new Set((best.length > 0 ? best : all).map(({ label }) => label!)),
			]
			const drawn = cities
				.filter(
					(p) =>
						p.ISO_A2.toLowerCase() === id && p.FEATURECLA === "Admin-0 capital",
				)
				.map((p) => p.NAME as string)
			const answer = capital ? [capital.name, ...(capital.accept ?? [])] : []
			return [
				id,
				{
					languages: Number(fact.links),
					population: Number(row[7]),
					un: members.find((member) => same(known, [member])) ?? null,
					names: [fact.label, row[4]],
					...(capital && {
						capital: {
							wikidata,
							geoNames: row[5],
							naturalEarth: drawn,
							agree: [wikidata, [row[5]!], drawn].filter((source) =>
								same([answer[0]!], source),
							).length,
						},
					}),
				},
			]
		}),
	),
	places: Object.fromEntries(
		places.map(({ id, qid, at }) => {
			const spot = spots.find((row) => row.item === qid)?.at
			return [
				id,
				{
					at: spot ? pointOf(spot).map((v) => Number(v.toFixed(2))) : null,
					...(spot &&
						(at
							? { apart: Math.round(kilometres(at, pointOf(spot))) }
							: placed(id, pointOf(spot)))),
				},
			]
		}),
	),
	former: Object.fromEntries(
		former.map(({ id, qid }) => {
			const rows = dates.filter((row) => row.item === qid)
			const seen = <T>(values: (T | undefined)[]) => [
				...new Set(values.filter((value) => value !== undefined)),
			]
			return [
				id,
				{
					languages: Number(rows[0]!.links),
					from: seen(rows.map(({ from }) => year(from))),
					to: seen(rows.map(({ to }) => year(to))),
					capitals: seen(rows.map(({ capital }) => capital)),
				},
			]
		}),
	),
}
writeFileSync(
	join(DATA, "attested.json"),
	`${JSON.stringify(attested, null, "\t")}\n`,
)

const report = (title: string, lines: string[]) =>
	console.log(`${title}: ${lines.length}\n  ${lines.join("\n  ")}`)
report(
	"Not in the UN's lists under a name the pack knows",
	countries.flatMap(({ id, name }) =>
		attested.countries[id]!.un ? [] : [`${id} ${name}`],
	),
)
report(
	"Capitals fewer than two of three sources give",
	countries.flatMap(({ id, capital }) => {
		const seen = attested.countries[id]!.capital
		return capital && seen!.agree < 2
			? [`${id} ${capital.name}: ${JSON.stringify(seen)}`]
			: []
	}),
)
report(
	"Places away from where Wikidata has them",
	Object.entries(attested.places).flatMap(([id, { apart, span = 0 }]) =>
		apart === undefined || apart > Math.max(20, span / 4)
			? [`${id}: ${apart} km`]
			: [],
	),
)
report("What a page no longer says of a former country", unheard)
report(
	"Former countries",
	former.map(
		({ id, from, to, capital }) =>
			`${id} ${from}–${to} ${capital.name}: ${JSON.stringify(attested.former[id])}`,
	),
)
