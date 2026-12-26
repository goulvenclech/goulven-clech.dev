import type { About, Tells, CompiledAtlas, Place, PlaceKind } from "./deck.ts"

/**
 * Turns the files of `data/geography/` into the pack, while the site is
 * built. What those files may hold is checked by the tests, against the
 * sources they were read from.
 */
export interface AtlasSources {
	countries: CountrySource[]
	places: PlaceSource[]
	former: FormerSource[]
	flags: Record<string, { width: number; height: number }>
	lookalikes: {
		flags: { cue?: string[]; tells: Tells }[]
		apart: string[][]
	}
	about: Record<string, About>
	attested: {
		countries: Record<string, { languages: number; population: number }>
		former: Record<string, { languages: number }>
	}
}

interface Named {
	id: string
	name: string
	the?: boolean
	accept?: string[]
}
interface Seat {
	name: string
	accept?: string[]
	note?: string
}
export interface CountrySource extends Named {
	continent: string
	frame: string
	capital: Seat | null
}
export interface PlaceSource extends Named {
	kind: string
	continent: string
	languages: number
	/** In the agglomeration, for a city. */
	people?: number
}
export interface FormerSource extends Named {
	from: number
	to: number
	frame: string
	capital: Seat
	end: string
	borders: number
}

const CONTINENTS: Record<string, string> = {
	africa: "Africa",
	asia: "Asia",
	europe: "Europe",
	"north-america": "North America",
	"south-america": "South America",
	oceania: "Oceania",
}

/**
 * Which card opens a country. They take turns, so that a lesson mixes maps,
 * capitals and flags from the first day.
 */
const OPENINGS: Place["types"][] = [
	["find", "name", "capital", "flag"],
	["capital", "flag", "find", "name"],
	["flag", "find", "name", "capital"],
]
/** The islands of the Pacific would shrink Australia to nothing. */
export const mapOf = ({ continent }: { continent: string }): string =>
	continent === "oceania" ? "australasia" : continent

/** Cities, rivers and the rest wait for enough countries to stand among. */
const COUNTRIES_FIRST = 40
const FORMER_AFTER = 90
/** Notes between two that are easy to mix up. */
const APART = 14

export function compileAtlas(
	id: string,
	{
		countries,
		places,
		former,
		flags,
		lookalikes,
		about,
		attested,
	}: AtlasSources,
): CompiledAtlas {
	const cued = new Set(lookalikes.flags.flatMap(({ cue }) => cue ?? []))
	const flagOf = (id: string): Pick<Place, "flag"> => {
		const flag = flags[id]
		if (!flag) return {}
		const ratio = Number((flag.width / flag.height).toFixed(3))
		return { flag: { ratio, ...(cued.has(id) && { cue: true }) } }
	}
	const has = (types: Place["types"], place: Partial<Place>) =>
		types.filter((type) =>
			type === "capital" ? place.capital : type === "flag" ? place.flag : true,
		)

	const known = byStanding(countries, ({ id }) => attested.countries[id]!).map(
		(country, index): Unranked => {
			const place = {
				...named(country),
				kind: "country" as const,
				map: country.frame,
				where: CONTINENTS[country.continent]!,
				...(country.capital && { capital: seatOf(country.capital) }),
				...flagOf(country.id),
			}
			return {
				...place,
				types: has(OPENINGS[index % OPENINGS.length]!, place),
			}
		},
	)
	const others = byRenown(places).map((place): Unranked => ({
		...named({ ...place, the: place.kind !== "city" }),
		kind: place.kind as PlaceKind,
		types: ["find", "name"],
		map: mapOf(place),
		where: CONTINENTS[place.continent]!,
		...(about[place.id] && { about: about[place.id] }),
	}))
	const gone = former
		.toSorted(
			(a, b) =>
				attested.former[b.id]!.languages - attested.former[a.id]!.languages,
		)
		.map((country): Unranked => {
			const place = {
				...named(country),
				kind: "former" as const,
				map: country.frame,
				where: "",
				capital: seatOf(country.capital),
				was: {
					years: `${country.from}–${country.to}`,
					end: country.end,
					borders: country.borders,
				},
				...flagOf(country.id),
			}
			return { ...place, types: has(["name", "flag", "capital"], place) }
		})

	const [first, rest] = [
		known.slice(0, COUNTRIES_FIRST),
		known.slice(COUNTRIES_FIRST),
	]
	const order = [...first, ...blend(rest, others)]
	const late = [
		...order.slice(0, FORMER_AFTER),
		...blend(order.slice(FORMER_AFTER), gone),
	]
	const groups = [
		...lookalikes.apart,
		...lookalikes.flags.map((f) => Object.keys(f.tells)),
	]
	const unknown = groups
		.flat()
		.filter((id) => !late.some((place) => place.id === id))
	if (unknown.length > 0)
		throw new Error(`lookalikes.json names no place: ${unknown.join(", ")}`)
	return {
		id,
		title: "Geography",
		places: spaced(late, groups).map((place, index) => ({
			...place,
			rank: index + 1,
		})),
		tells: lookalikes.flags.map(({ tells }) => tells),
	}
}

type Unranked = Omit<Place, "rank">

const named = ({ id, name, the, accept }: Named) => ({
	id,
	name,
	...(the && { the: true as const }),
	...(accept && { accept }),
})

const seatOf = ({ name, accept, note }: Seat): Seat => ({
	name,
	...(accept && { accept }),
	...(note && { note }),
})

/** The best known and most peopled first: the mean of the two ranks. */
function byStanding<T extends Named>(
	places: readonly T[],
	factsOf: (place: T) => { languages: number; population: number },
): T[] {
	const rankBy = (fact: "languages" | "population") => {
		const sorted = places.toSorted(
			(a, b) => factsOf(b)[fact] - factsOf(a)[fact],
		)
		return new Map(sorted.map(({ id }, index) => [id, index]))
	}
	const [languages, population] = [rankBy("languages"), rankBy("population")]
	const standing = ({ id }: T) => languages.get(id)! + population.get(id)!
	return places.toSorted((a, b) => standing(a) - standing(b))
}

/**
 * The best known first. Only cities have people to count: they share the turns
 * their languages give them by standing.
 */
function byRenown(places: readonly PlaceSource[]): PlaceSource[] {
	const isCity = ({ people }: PlaceSource) => people !== undefined
	const cities = byStanding(places.filter(isCity), ({ languages, people }) => ({
		languages,
		population: people!,
	}))
	return places
		.toSorted((a, b) => b.languages - a.languages)
		.map((place) => (isCity(place) ? cities.shift()! : place))
}

/** Spreads the second list evenly over the first. */
function blend<T>(base: readonly T[], added: readonly T[]): T[] {
	const at = (index: number, length: number) => (index + 0.5) / length
	return [
		...base.map((item, i) => ({ item, at: at(i, base.length) })),
		...added.map((item, i) => ({ item, at: at(i, added.length) })),
	]
		.toSorted((a, b) => a.at - b.at)
		.map(({ item }) => item)
}

/** Holds a place back while one it is easy to mix up with is too recent. */
function spaced(
	places: readonly Unranked[],
	groups: readonly string[][],
): Unranked[] {
	const rivals = new Map<string, Set<string>>()
	for (const group of groups)
		for (const id of group)
			rivals.set(id, new Set([...(rivals.get(id) ?? []), ...group]))
	const left = [...places]
	const order: Unranked[] = []
	while (left.length > 0) {
		const recent = order.slice(-APART)
		const index = left.findIndex(
			({ id }) => !recent.some((other) => rivals.get(id)?.has(other.id)),
		)
		order.push(...left.splice(Math.max(index, 0), 1))
	}
	return order
}
